"""Phase 2 Platform Subscriptions and Mark-Paid views.

Covers:
- GET /api/v1/platform/subscriptions (list + summary cards)
- GET /api/v1/platform/subscriptions/<id> (detail + payment history)
- POST /api/v1/platform/subscriptions/<id>/mark-paid (TOTP-gated write, audit)
- POST /api/v1/platform/subscriptions/<id>/change-plan (TOTP-gated write, audit)
"""

import contextlib
import uuid
from datetime import date
from decimal import Decimal
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ip import client_ip_or_blank
from apps.core.models import (
    Plan,
    PlatformUser,
    Subscription,
    SubscriptionPayment,
    Tenant,
)
from apps.platform.access import invalidate_access_mode_cache
from apps.platform.billing import (
    CycleError,
    first_due,
    maintenance_due_after_payment,
    maintenance_fee,
    monthly_income,
    next_due_after_payment,
    price_for,
    resolve_cycle,
)
from apps.platform.step_up import require_step_up
from apps.platform.usage import lower_seat_cap, plan_too_small
from apps.platform.views import (
    IsAuthenticatedPlatformUser,
    PlatformJWTAuthentication,
    plan_too_small_response,
    problem_response,
)
from apps.platform.views_admin import (
    _get_platform_user,
    _unauthorized,
    _write_platform_audit,
)
from apps.platform.views_metrics import (
    forget_overview,
    lab_subscriptions,
    revenue_summary,
)

_REFERENCE_MAX = SubscriptionPayment._meta.get_field("reference").max_length or 100

#: Only a running subscription can take a payment.
_PAYABLE = (Subscription.Status.ACTIVE, Subscription.Status.PAST_DUE)


def _money(val: Decimal | str | None) -> str:
    if val is None:
        return "0.00"
    if isinstance(val, Decimal):
        return f"{val:.2f}"
    try:
        return f"{Decimal(str(val)):.2f}"
    except Exception:
        return "0.00"


def _maintenance(sub: Subscription) -> dict[str, Any] | None:
    """The yearly fee of a lifetime licence; None on every other contract."""
    if sub.billing_cycle != Subscription.BillingCycle.LIFETIME:
        return None
    due = sub.maintenance_due
    return {
        "amount": _money(maintenance_fee(sub.plan)),
        # None until the licence itself is paid: the first year runs from then.
        "next_due": due.isoformat() if due else None,
        "overdue": bool(due and due < timezone.localdate()),
    }


def _lock_subscription(sub: Subscription) -> Subscription:
    """Lock the lab, then its subscription: the order a deletion uses."""
    tenant = Tenant.objects.select_for_update().get(id=sub.tenant_id)
    locked = Subscription.objects.select_for_update().get(id=sub.id)
    locked.tenant = tenant
    return locked


def _not_payable(sub: Subscription) -> Response:
    if sub.tenant.status == Tenant.Status.DELETED:
        detail = "This lab has been deleted. Its subscription is closed."
    else:
        detail = (
            f"This subscription is {sub.status}, so it cannot take a payment. "
            "Nothing was saved. Give the lab a new plan first."
        )
    return problem_response(
        code="subscription_not_payable",
        title="Subscription is closed",
        detail=detail,
        status_code=409,
    )


def _duplicate_reference(reference: str) -> Response:
    return problem_response(
        code="duplicate_reference",
        title="Payment already recorded",
        detail=(
            f"A payment with reference {reference} is already recorded for this "
            "lab. Nothing was saved."
        ),
        status_code=409,
    )


class PlatformSubscriptionListView(APIView):
    """GET /api/v1/platform/subscriptions — list subscriptions with summary metrics."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        status_param = request.query_params.get("status", "").strip().lower()
        plan_param = request.query_params.get("plan", "").strip()
        cycle_param = request.query_params.get("cycle", "").strip().lower()
        search_query = request.query_params.get("q", "").strip().lower()

        qs = lab_subscriptions()

        for name, value, known in (
            ("status", status_param, ("founding", *Subscription.Status.values)),
            ("cycle", cycle_param, tuple(Subscription.BillingCycle.values)),
        ):
            if value and value not in ("all", *known):
                return problem_response(
                    code="validation_error",
                    title="Validation error",
                    detail=f"{name} must be one of: all, {', '.join(known)}.",
                    status_code=422,
                )
        if cycle_param and cycle_param != "all":
            qs = qs.filter(billing_cycle=cycle_param)

        if status_param and status_param != "all":
            if status_param == "founding":
                qs = qs.filter(plan__name__icontains="founding")
            else:
                qs = qs.filter(status=status_param)

        if plan_param and plan_param != "all":
            qs = (
                qs.filter(plan__id=plan_param)
                if _is_uuid(plan_param)
                else qs.filter(plan__name__icontains=plan_param)
            )

        if search_query:
            qs = qs.filter(
                Q(tenant__name__icontains=search_query)
                | Q(tenant__slug__icontains=search_query)
            )

        qs = qs.order_by("-created_at")

        subscriptions_data: list[dict[str, Any]] = []
        for s in qs:
            last_pay = (
                SubscriptionPayment.objects.filter(subscription=s)
                .order_by("-paid_date", "-created_at")
                .first()
            )
            subscriptions_data.append(
                {
                    "id": str(s.id),
                    "tenant": {
                        "id": str(s.tenant.id),
                        "name": s.tenant.name,
                        "slug": s.tenant.slug,
                        "city": s.tenant.city,
                    },
                    "plan": {
                        "id": str(s.plan.id),
                        "name": s.plan.name,
                        "price": _money(s.plan.price),
                    },
                    "billing_cycle": s.billing_cycle,
                    "amount": _money(price_for(s.plan, s.billing_cycle)),
                    "status": s.status,
                    "starts_at": s.starts_at.isoformat() if s.starts_at else None,
                    "ends_at": s.ends_at.isoformat() if s.ends_at else None,
                    "next_due": s.next_due.isoformat() if s.next_due else None,
                    "maintenance": _maintenance(s),
                    "last_payment": {
                        "paid_date": last_pay.paid_date.isoformat(),
                        "amount": _money(last_pay.amount),
                        "method": last_pay.method,
                        "reference": last_pay.reference,
                    }
                    if last_pay
                    else None,
                }
            )

        # Compute summary cards
        running = list(lab_subscriptions())
        overdue = [s for s in running if s.status == Subscription.Status.PAST_DUE]
        overdue_amount = sum(
            (price_for(s.plan, s.billing_cycle) for s in overdue), Decimal("0.00")
        )

        # Task 17: same source as the Overview metrics (no literals).
        revenue = revenue_summary()

        return Response(
            {
                "subscriptions": subscriptions_data,
                "summary": {
                    "mrr": _money(monthly_income(running)),
                    "overdue_count": len(overdue),
                    "overdue_amount": _money(overdue_amount),
                    "lifetime_sold_count": revenue["lifetime_sold"],
                    "lifetime_revenue": revenue["lifetime_revenue"],
                    "founding_slots_used": revenue["founding_slots_used"],
                    "founding_slots_total": revenue["founding_slots_total"],
                },
            },
            status=status.HTTP_200_OK,
        )


class PlatformSubscriptionDetailView(APIView):
    """GET /api/v1/platform/subscriptions/<id> — detail with full payment ledger."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request, subscription_id: uuid.UUID) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        sub = (
            Subscription.objects.select_related("tenant", "plan")
            .filter(id=subscription_id)
            .first()
        )
        if not sub:
            return problem_response(
                code="not_found",
                title="Not found",
                detail="Subscription not found.",
                status_code=404,
            )

        payments = (
            SubscriptionPayment.objects.filter(subscription=sub)
            .select_related("recorded_by")
            .order_by("-paid_date", "-created_at")
        )

        payment_list = [
            {
                "id": str(p.id),
                "kind": p.kind,
                "amount": _money(p.amount),
                "method": p.method,
                "reference": p.reference,
                "notes": p.notes,
                "paid_date": p.paid_date.isoformat(),
                "recorded_by_email": p.recorded_by.email if p.recorded_by else None,
                "created_at": p.created_at.isoformat(),
            }
            for p in payments
        ]

        return Response(
            {
                "id": str(sub.id),
                "tenant": {
                    "id": str(sub.tenant.id),
                    "name": sub.tenant.name,
                    "slug": sub.tenant.slug,
                    "city": sub.tenant.city,
                    "province": sub.tenant.province,
                    "owner_name": sub.tenant.owner_name,
                    "owner_email": sub.tenant.owner_email,
                    "owner_phone": sub.tenant.owner_phone,
                    "status": sub.tenant.status,
                },
                "plan": {
                    "id": str(sub.plan.id),
                    "name": sub.plan.name,
                    "price": _money(sub.plan.price),
                    "max_branches": sub.plan.max_branches,
                    "max_staff": sub.plan.max_staff,
                },
                "billing_cycle": sub.billing_cycle,
                "amount": _money(price_for(sub.plan, sub.billing_cycle)),
                "status": sub.status,
                "starts_at": sub.starts_at.isoformat() if sub.starts_at else None,
                "ends_at": sub.ends_at.isoformat() if sub.ends_at else None,
                "next_due": sub.next_due.isoformat() if sub.next_due else None,
                "maintenance": _maintenance(sub),
                "payments": payment_list,
            },
            status=status.HTTP_200_OK,
        )


class PlatformSubscriptionMarkPaidView(APIView):
    """POST /api/v1/platform/subscriptions/<id>/mark-paid — record offline payment."""

    operator_write_roles = ("admin",)
    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def post(self, request: Request, subscription_id: uuid.UUID) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = require_step_up(request, user)
        if totp_err:
            return totp_err

        sub = (
            Subscription.objects.select_related("tenant", "plan")
            .filter(id=subscription_id)
            .first()
        )
        if not sub:
            return problem_response(
                code="not_found",
                title="Not found",
                detail="Subscription not found.",
                status_code=404,
            )

        data = request.data if isinstance(request.data, dict) else {}
        method = str(data.get("method", "")).strip()
        reference = str(data.get("reference", "")).strip()
        amount_raw = data.get("amount")
        notes = str(data.get("notes", "")).strip()
        kind = str(data.get("kind") or SubscriptionPayment.Kind.PLAN)

        if kind not in SubscriptionPayment.Kind.values:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="kind must be plan or maintenance.",
                status_code=422,
            )
        yearly_fee = kind == SubscriptionPayment.Kind.MAINTENANCE
        if yearly_fee and sub.billing_cycle != Subscription.BillingCycle.LIFETIME:
            return problem_response(
                code="no_maintenance_fee",
                title="No yearly maintenance",
                detail="Only a lifetime licence has a yearly maintenance fee.",
                status_code=422,
            )

        if not method:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="Payment method is required.",
                status_code=422,
            )
        if not reference:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="Transaction reference is required.",
                status_code=422,
                errors={"reference": ["Enter the transaction reference."]},
            )
        if len(reference) > _REFERENCE_MAX:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail=f"The reference can have {_REFERENCE_MAX} characters at most.",
                status_code=422,
            )

        price = (
            maintenance_fee(sub.plan)
            if yearly_fee
            else price_for(sub.plan, sub.billing_cycle)
        )
        try:
            amount = Decimal(str(amount_raw if amount_raw is not None else price))
            if not amount.is_finite() or amount <= Decimal("0.00"):
                raise ValueError()
        except Exception:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="Amount must be a positive number.",
                status_code=422,
            )

        # If the amount differs from what one payment costs, say why.
        if amount != price and not notes:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail=(
                    "A reason note is required when recording an amount "
                    f"different from {_money(price)}."
                ),
                status_code=422,
            )

        paid_date = timezone.localdate()
        if data.get("paid_date"):
            with contextlib.suppress(Exception):
                paid_date = date.fromisoformat(str(data["paid_date"]))

        # Payment, subscription and audit row are one transaction: a failure
        # anywhere leaves no money recorded.
        try:
            with transaction.atomic():
                sub = _lock_subscription(sub)
                if (
                    sub.tenant.status == Tenant.Status.DELETED
                    or sub.status not in _PAYABLE
                ):
                    return _not_payable(sub)
                if yearly_fee and sub.maintenance_due is None:
                    return problem_response(
                        code="licence_not_paid",
                        title="Licence not paid yet",
                        detail=(
                            "The first yearly fee is due one year after the "
                            "licence is paid. Record the licence payment first. "
                            "Nothing was saved."
                        ),
                        status_code=409,
                    )
                if SubscriptionPayment.objects.filter(
                    tenant=sub.tenant, reference__iexact=reference
                ).exists():
                    return _duplicate_reference(reference)
                payment = self._record(
                    request,
                    user,
                    sub,
                    SubscriptionPayment(
                        tenant=sub.tenant,
                        subscription=sub,
                        kind=kind,
                        amount=amount,
                        method=method,
                        reference=reference,
                        notes=notes,
                        paid_date=paid_date,
                        recorded_by=user,
                    ),
                )
        except IntegrityError as exc:
            if "uq_sub_payment_tenant_reference" in str(exc):
                return _duplicate_reference(reference)
            return problem_response(
                code="subscription_conflict",
                title="Payment not recorded",
                detail=(
                    "This lab already has another active subscription. "
                    "Nothing was saved. Record the payment on that one."
                ),
                status_code=409,
            )

        invalidate_access_mode_cache(sub.tenant.slug)
        forget_overview()

        return Response(
            {
                "ok": True,
                "payment_id": str(payment.id),
                "subscription_status": sub.status,
                "next_due": sub.next_due.isoformat() if sub.next_due else None,
                "maintenance": _maintenance(sub),
            },
            status=status.HTTP_200_OK,
        )

    @staticmethod
    def _record(
        request: Request,
        user: PlatformUser,
        sub: Subscription,
        payment: SubscriptionPayment,
    ) -> SubscriptionPayment:
        """The three writes of one payment. Call inside a transaction."""

        def state() -> dict[str, Any]:
            return {
                "status": sub.status,
                "next_due": sub.next_due.isoformat() if sub.next_due else None,
                "maintenance_due": (
                    sub.maintenance_due.isoformat() if sub.maintenance_due else None
                ),
            }

        payment.save(force_insert=True)
        before = state()
        sub.maintenance_due = maintenance_due_after_payment(
            sub, payment.kind, payment.paid_date
        )
        if payment.kind == SubscriptionPayment.Kind.PLAN:
            sub.status = Subscription.Status.ACTIVE
            sub.next_due = next_due_after_payment(sub, payment.paid_date)
            sub.save()
        else:
            # The yearly fee settles only itself: an unpaid licence stays unpaid,
            # and updated_at stays because the 14 days' grace runs from it.
            sub.save(update_fields=["maintenance_due"])

        _write_platform_audit(
            actor_id=user.id,
            action="payment.recorded",
            entity_type="subscription",
            entity_id=sub.id,
            before=before,
            after={
                **state(),
                "payment_id": str(payment.id),
                "kind": payment.kind,
                "amount": _money(payment.amount),
                "method": payment.method,
                "reference": payment.reference,
            },
            ip=client_ip_or_blank(request) or None,
            user_agent=request.META.get("HTTP_USER_AGENT"),
        )
        return payment


class PlatformSubscriptionChangePlanView(APIView):
    """POST /api/v1/platform/subscriptions/<id>/change-plan."""

    operator_write_roles = ("admin",)
    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def post(self, request: Request, subscription_id: uuid.UUID) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = require_step_up(request, user)
        if totp_err:
            return totp_err

        sub = (
            Subscription.objects.select_related("tenant", "plan")
            .filter(id=subscription_id)
            .first()
        )
        if not sub:
            return problem_response(
                code="not_found",
                title="Not found",
                detail="Subscription not found.",
                status_code=404,
            )

        data = request.data if isinstance(request.data, dict) else {}
        plan_id = data.get("plan_id")
        if not plan_id:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="plan_id is required.",
                status_code=422,
            )

        plan = Plan.objects.filter(id=plan_id).first()
        if not plan:
            return problem_response(
                code="not_found",
                title="Not found",
                detail="Plan not found.",
                status_code=404,
            )

        try:
            with transaction.atomic():
                sub = _lock_subscription(sub)
                if sub.tenant.status == Tenant.Status.DELETED:
                    return _not_payable(sub)
                if plan.id != sub.plan_id:
                    misfit = plan_too_small(sub.tenant, plan)
                    if misfit:
                        return plan_too_small_response(misfit)
                    lower_seat_cap(sub.tenant, plan)
                before_state, after_state = self._change(
                    sub, plan, data.get("billing_cycle")
                )
                _write_platform_audit(
                    actor_id=user.id,
                    action="plan.changed",
                    entity_type="subscription",
                    entity_id=sub.id,
                    before=before_state,
                    after=after_state,
                    ip=client_ip_or_blank(request),
                    user_agent=request.META.get("HTTP_USER_AGENT"),
                )
        except CycleError as exc:
            return problem_response(
                code="invalid_billing_cycle",
                title="Billing cycle not accepted",
                detail=str(exc),
                status_code=422,
            )
        except IntegrityError:
            return problem_response(
                code="subscription_conflict",
                title="Plan not changed",
                detail=(
                    "This lab already has another active subscription. "
                    "Nothing was saved. Change the plan on that one."
                ),
                status_code=409,
            )

        invalidate_access_mode_cache(sub.tenant.slug)
        forget_overview()

        return Response(
            {
                "ok": True,
                "plan_id": str(plan.id),
                "plan_name": plan.name,
                "billing_cycle": sub.billing_cycle,
                "amount": _money(price_for(plan, sub.billing_cycle)),
                "next_due": sub.next_due.isoformat() if sub.next_due else None,
            },
            status=status.HTTP_200_OK,
        )

    @staticmethod
    def _change(
        sub: Subscription, plan: Plan, requested_cycle: object
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        """Move ``sub`` to ``plan``. Returns (before, after) for the audit row."""

        def state() -> dict[str, Any]:
            return {
                "plan_id": str(sub.plan.id),
                "plan_name": sub.plan.name,
                "billing_cycle": sub.billing_cycle,
                "status": sub.status,
                "next_due": sub.next_due.isoformat() if sub.next_due else None,
            }

        before = state()
        cycle = resolve_cycle(plan, requested_cycle, sub.billing_cycle)
        reopened = sub.status not in _PAYABLE
        # A paid-up date carries over between monthly and annual. A one-time
        # price, or a contract that starts again, is due now.
        changed = cycle != sub.billing_cycle or plan.id != sub.plan_id
        if reopened or (
            changed
            and (sub.next_due is None or cycle == Subscription.BillingCycle.LIFETIME)
        ):
            sub.next_due = first_due()
        if cycle != Subscription.BillingCycle.LIFETIME:
            sub.maintenance_due = None
        sub.plan = plan
        sub.billing_cycle = cycle
        # updated_at stays: the 14 days' grace of an overdue lab runs from it.
        fields = ["plan", "billing_cycle", "next_due", "maintenance_due"]
        if reopened:
            sub.status = Subscription.Status.ACTIVE
            sub.ends_at = None
            fields += ["status", "ends_at", "updated_at"]
        sub.save(update_fields=fields)
        return before, state()


def _is_uuid(val: str) -> bool:
    try:
        uuid.UUID(str(val))
        return True
    except Exception:
        return False
