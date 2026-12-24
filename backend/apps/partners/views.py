"""DRF views for the referral-partner registry (Doc 05 §5.1–§5.4, §10,
KAN-164 / LAB-39).

Access matrix (Doc 05 §4, RM-1..RM-6): every endpoint here is Owner only,
except the names-only picker list (``PartnerNamesView``). A "—" cell returns
403; hiding the menu is not the control.

Thin views: all business logic lives in PartnerService / RuleService /
DashboardService.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any, cast

from django.core.files.storage import default_storage
from django.http import FileResponse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role, StaffUser
from apps.core.throttling import CallbackThrottle
from apps.notifications.models import Notification
from apps.partners.delivery import (
    SettlementDeliveryError,
    SettlementNotFoundError,
)
from apps.partners.models import Settlement
from apps.partners.serializers import (
    PartnerCreateSerializer,
    PartnerUpdateSerializer,
    RuleCreateSerializer,
    RuleUpdateSerializer,
    attach_partner_metrics,
    format_partner,
    format_rule,
    partner_slug,
)
from apps.partners.services import (
    DashboardService,
    PartnerError,
    PartnerService,
    RuleService,
)
from apps.partners.visibility import can_see_partner_names

OWNER_ONLY = {Role.OWNER}


def _resolve_partner_ref(ref: str) -> uuid.UUID:
    """Accept either the UUID or the readable partner slug (G-25).

    Slugs are matched over live partners only; the first name match in
    name order wins when duplicates share a slug (stable, and the detail
    response carries the real UUID for subsequent mutations).
    """
    try:
        return uuid.UUID(ref)
    except (ValueError, AttributeError):
        from apps.partners.models import ReferralPartner

        match = ReferralPartner.objects.filter(deleted_at__isnull=True).order_by("name")
        for p in match:
            if partner_slug(p.name) == ref:
                return p.id
        raise PartnerError(
            "not_found",
            "Partner not found.",
            status.HTTP_404_NOT_FOUND,
        ) from None


def _get_client_ip(request: Request) -> str:
    x_forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
    if x_forwarded_for:
        return x_forwarded_for.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "")


def _format_error(code: str, message: str, details: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def _require_owner(request: Request) -> Response | None:
    user = cast(StaffUser, request.user)
    if user.role not in OWNER_ONLY:
        return Response(
            _format_error(
                "forbidden",
                "Only the Owner may access the referral-partner registry.",
            ),
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def _service_error(exc: PartnerError) -> Response:
    return Response(
        _format_error(exc.error_code, str(exc) or exc.error_code),
        status=exc.status_code,
    )


def _validation_error(serializer: Any) -> Response:
    errors = serializer.errors
    code = "validation_error"
    # Surface the first machine-readable code when the serializer set one.
    if isinstance(errors, dict):
        for value in errors.values():
            items = value if isinstance(value, list) else [value]
            for item in items:
                item_code = getattr(item, "code", None)
                if item_code:
                    code = str(item_code)
                    break
    return Response(
        _format_error(code, "Request validation failed.", errors),
        status=status.HTTP_422_UNPROCESSABLE_ENTITY,
    )


class PartnerCollectionView(APIView):
    """GET /api/v1/referral-partners — Owner only, live partners by name.

    POST /api/v1/referral-partners — Owner only (RP-1). Idempotency-Key
    required; same key + same payload -> 200 original; same key +
    different payload -> 409 idempotency_key_reused.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        partners = list(PartnerService.list_partners())
        attach_partner_metrics(partners)
        return Response(
            {"results": [format_partner(p) for p in partners]},
            status=status.HTTP_200_OK,
        )

    def post(self, request: Request) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        user = cast(StaffUser, request.user)

        idempotency_key = request.META.get("HTTP_IDEMPOTENCY_KEY")
        if not idempotency_key:
            return Response(
                _format_error(
                    "idempotency_key_required",
                    "The Idempotency-Key header is required.",
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        serializer = PartnerCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            partner, created = PartnerService.create_partner(
                actor=user,
                payload=dict(serializer.validated_data),
                idempotency_key=idempotency_key,
                ip=_get_client_ip(request),
            )
        except PartnerError as exc:
            return _service_error(exc)
        return Response(
            format_partner(partner),
            status=(status.HTTP_201_CREATED if created else status.HTTP_200_OK),
        )


class PartnerNamesView(APIView):
    """GET /api/v1/referral-partner-names — O, M: id and name only (RM-8).

    Feeds the partner picker on the new-invoice and patient forms. Reception
    uses those forms without the picker. Contact details, rules and money stay in the
    Owner-only registry. Inactive partners are left out: an invoice cannot
    name one.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        if not can_see_partner_names(user.role):
            return Response(
                _format_error("forbidden", "You may not list referral partners."),
                status=status.HTTP_403_FORBIDDEN,
            )
        partners = PartnerService.list_partners().filter(is_active=True)
        return Response(
            {
                "results": [
                    {"id": str(partner_id), "name": name}
                    for partner_id, name in partners.values_list("id", "name")
                ]
            },
            status=status.HTTP_200_OK,
        )


class PartnerDetailView(APIView):
    """GET /api/v1/referral-partners/{id-or-slug} — Owner only.

    PATCH — Owner only; identity fields editable any time (RP-4).
    DELETE — Owner only; soft delete; 409 partner_has_ledger_entries (RP-5).

    G-25: the route also accepts the partner's readable slug; UUIDs stay in
    the API but never in the visible URL.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        try:
            partner = PartnerService.get_partner(partner_id)
        except PartnerError as exc:
            return _service_error(exc)
        attach_partner_metrics([partner])
        return Response(format_partner(partner), status=status.HTTP_200_OK)

    def patch(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        user = cast(StaffUser, request.user)
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        serializer = PartnerUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            partner = PartnerService.update_partner(
                actor=user,
                partner_id=partner_id,
                payload=dict(serializer.validated_data),
                ip=_get_client_ip(request),
            )
        except PartnerError as exc:
            return _service_error(exc)
        return Response(format_partner(partner), status=status.HTTP_200_OK)

    def delete(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        user = cast(StaffUser, request.user)
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        try:
            PartnerService.delete_partner(
                actor=user,
                partner_id=partner_id,
                ip=_get_client_ip(request),
            )
        except PartnerError as exc:
            return _service_error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PartnerDashboardView(APIView):
    """GET /api/v1/referral-partners/{id-or-slug}/dashboard — Owner only (RM-3).

    YTD earned, YTD settled, pending total, last 6 settlements,
    late_entries count, has_email — all computed at read time.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        try:
            data = DashboardService.get_dashboard(partner_id)
        except PartnerError as exc:
            return _service_error(exc)
        body = {
            "partner_id": str(data["partner_id"]),
            "partner_name": data["partner_name"],
            "slug": partner_slug(data["partner_name"]),
            "has_email": data["has_email"],
            "ytd_earned": data["ytd_earned"],
            "ytd_settled": data["ytd_settled"],
            "ytd_paid": data["ytd_paid"],
            "in_progress_total": data["in_progress_total"],
            "pending_total": data["pending_total"],
            "late_entries": data["late_entries"],
            "last_6_settlements": [
                {
                    "id": str(s.id),
                    "period": s.period,
                    "status": s.status,
                    "total": f"{s.total:.2f}",
                    "created_at": s.created_at.isoformat(),
                }
                for s in data["last_6_settlements"]
            ],
        }
        return Response(body, status=status.HTTP_200_OK)


class RuleCollectionView(APIView):
    """GET /api/v1/referral-partners/{id-or-slug}/rules — Owner only.

    POST — Owner only (RR-1). Bucket-aware (partner, branch, category);
    same-bucket overlap -> the rule is rejected with a plain-language
    explanation (RR-7).
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        try:
            rules = RuleService.list_rules(partner_id)
        except PartnerError as exc:
            return _service_error(exc)
        return Response(
            {"results": [format_rule(r) for r in rules]},
            status=status.HTTP_200_OK,
        )

    def post(self, request: Request, partner_ref: str) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        try:
            partner_id = _resolve_partner_ref(partner_ref)
        except PartnerError as exc:
            return _service_error(exc)
        user = cast(StaffUser, request.user)
        serializer = RuleCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        try:
            rule = RuleService.create_rule(
                actor=user,
                partner_id=partner_id,
                payload=dict(serializer.validated_data),
                ip=_get_client_ip(request),
            )
        except PartnerError as exc:
            return _service_error(exc)
        return Response(format_rule(rule), status=status.HTTP_201_CREATED)


class RuleDetailView(APIView):
    """PATCH /api/v1/revenue-share-rules/{id} — Owner only.

    Close-old + insert-new (RR-3): the old row's percent and
    effective_from are never mutated; only effective_to is set.
    Returns the NEW rule row.
    """

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request: Request, rule_id: uuid.UUID) -> Response:
        denied = _require_owner(request)
        if denied is not None:
            return denied
        user = cast(StaffUser, request.user)
        serializer = RuleUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return _validation_error(serializer)
        if not serializer.validated_data:
            return Response(
                _format_error(
                    "validation_error",
                    "Nothing to update: provide percent and/or effective_from.",
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        try:
            new_rule = RuleService.update_rule(
                actor=user,
                rule_id=rule_id,
                payload=dict(serializer.validated_data),
                ip=_get_client_ip(request),
            )
        except PartnerError as exc:
            return _service_error(exc)
        return Response(format_rule(new_rule), status=status.HTTP_200_OK)


def _delivery_error_response(exc: SettlementDeliveryError) -> Response:
    return Response(
        _format_error(exc.error_code, str(exc) or exc.error_code, exc.details),
        status=exc.status_code,
    )


def _owner_only(user: StaffUser) -> Response | None:
    if user.role != Role.OWNER:
        return Response(
            _format_error(
                "forbidden", "Only the Lab Owner may manage settlement delivery."
            ),
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def _get_settlement(settlement_id: str) -> Settlement:
    try:
        return Settlement.objects.select_related("referral_partner").get(
            pk=settlement_id
        )
    except (Settlement.DoesNotExist, ValueError, TypeError) as err:
        raise SettlementNotFoundError("Settlement not found.") from err


class SettlementStatementPdfView(APIView):
    """GET /api/v1/settlements/{id}/statement.pdf — DL-7.

    Delivery trouble never locks the lab out of its own document: this
    endpoint serves the stored statement regardless of delivery state.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, settlement_id: str) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in (Role.OWNER, Role.MANAGER):
            return Response(
                _format_error(
                    "forbidden",
                    "Only the Lab Owner or Manager may download statements.",
                ),
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            settlement = _get_settlement(settlement_id)
        except SettlementDeliveryError as exc:
            return _delivery_error_response(exc)
        pdf_key = settlement.statement_pdf_key
        if not pdf_key or not default_storage.exists(pdf_key):
            return Response(
                _format_error("not_found", "No statement PDF has been rendered yet."),
                status=status.HTTP_404_NOT_FOUND,
            )
        fh = default_storage.open(pdf_key, "rb")
        response = FileResponse(fh, content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="settlement-{settlement.period}.pdf"'
        )
        return response  # type: ignore[return-value]


class SettlementDeliveryCallbackView(APIView):
    """POST /api/v1/settlements/delivery-callback — RETIRED (task 4, Dec 2026).

    This route verified callbacks with the OUTBOUND webhook secret over the
    same body Django sends to n8n, so the signature on the outbound request
    was itself a valid callback: anyone who saw that payload (n8n execution
    log, the webhook_delivery row, the wire) could replay it and mark a
    settlement SENT without any email going out. It had no timestamp
    window, no nonce, no callback key, and ignored the body's status.

    n8n must call ``POST /api/v1/webhooks/n8n/settlement-delivery`` (Doc 06
    §10): callback key, HMAC over ``<timestamp>.<raw body>`` with its own
    secret, 5-minute window, one-time nonce, both rows locked.
    """

    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [CallbackThrottle]

    def post(self, request: Request) -> Response:
        return Response(
            _format_error(
                "gone",
                "This callback route is retired. Use "
                "/api/v1/webhooks/n8n/settlement-delivery.",
            ),
            status=status.HTTP_410_GONE,
        )


class SettlementExceptionsView(APIView):
    """GET /api/v1/settlements/exceptions — Owner only.

    Drafts badge + delivery health for the SPA (LAB-65 rehearsal asserts
    the badge moves through the full monthly cycle).
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        forbidden = _owner_only(user)
        if forbidden is not None:
            return forbidden
        drafts = Settlement.objects.filter(status=Settlement.Status.DRAFT).count()
        failed = Notification.objects.filter(
            template_key="settlement_ready",
            status=Notification.Status.FAILED,
        ).count()
        stale_drafts = Settlement.objects.filter(
            status=Settlement.Status.DRAFT,
            created_at__lt=timezone.now() - timedelta(days=7),
        ).count()
        return Response(
            {
                "drafts_awaiting_approval": drafts,
                "drafts_older_than_7_days": stale_drafts,
                "failed_deliveries": failed,
            }
        )
