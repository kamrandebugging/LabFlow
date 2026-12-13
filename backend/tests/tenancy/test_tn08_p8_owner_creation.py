import logging
from unittest.mock import patch

import pytest
from django.conf import settings
from django.contrib.auth.hashers import is_password_usable
from django.core import mail
from django.db import connection
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.enrollment_service import compute_verifier
from apps.accounts.models import EnrollmentCredential, Role, StaffUser
from apps.platform.provisioning import (
    ProvisionTenantInput,
    create_tenant_owner_activation,
    create_tenant_provisioning,
    execute_step_p3_create_schema,
    execute_step_p4_migrate_schema,
    execute_step_p8_create_owner,
    get_provisioning_state,
)
from apps.platform.tasks import provision_tenant_task
from tests.factories import PlanFactory, PlatformUserFactory


def _drop_schema_if_exists(schema_name: str) -> None:
    connection.set_schema_to_public()
    with connection.cursor() as cursor:
        cursor.execute(f'DROP SCHEMA IF EXISTS "{schema_name}" CASCADE')


def _live_link(owner: StaffUser) -> EnrollmentCredential:
    return EnrollmentCredential.objects.get(
        staff_user=owner,
        kind=EnrollmentCredential.Kind.LINK,
        used_at__isnull=True,
        superseded_at__isnull=True,
    )


@pytest.mark.django_db(transaction=True)
class TestStepP8OwnerCreationAndActivationToken:
    """
    Subtask 6 (Story KAN-53 / Epic LAB-9 — TN-08), revised for the enrollment
    model: P-8 creates the tenant Owner staff_user in the tenant schema
    (branch=None) as a PENDING account with an unusable password, and issues a
    one-time enrollment LINK credential. Only the HMAC verifier is stored; the
    raw secret is delivered solely via the email URL fragment. A re-run is
    idempotent — a live link is reused, never duplicated.
    """

    def test_tn08_p8_creates_owner_pending_with_enrollment_link(
        self,
    ) -> None:
        sa = PlatformUserFactory(totp_enabled=True, is_active=True)
        plan = PlanFactory(is_active=True)
        slug = "ownerchecklab"
        schema_name = f"tenant_{slug}"
        owner_email = "owner@ownercheck.pk"
        owner_name = "Dr. Owner"

        try:
            with patch("apps.platform.provisioning.provision_tenant_task.delay"):
                res = create_tenant_provisioning(
                    ProvisionTenantInput(
                        name="Owner Check Lab",
                        slug=slug,
                        plan_id=plan.id,
                        owner_email=owner_email,
                        owner_name=owner_name,
                        actor_id=sa.id,
                    )
                )

            # The provisioning response never returns a credential.
            assert res.activation_pending is True
            assert not hasattr(res, "temp_password")

            tenant = res.tenant
            state = get_provisioning_state(tenant)

            execute_step_p3_create_schema(tenant, state)
            execute_step_p4_migrate_schema(tenant, state)

            mail.outbox.clear()
            execute_step_p8_create_owner(tenant, state)

            with schema_context(schema_name):
                assert StaffUser.objects.count() == 1
                owner = StaffUser.objects.get(email=owner_email)

                # Role is exactly OWNER (Doc 02 §5.1, Doc 04 §5 P-8)
                assert owner.role == Role.OWNER
                # Tenant-wide scope: branch_id is NULL
                assert owner.branch is None
                # Created active but pending: it cannot log in until it redeems
                # the enrollment link and sets its own password.
                assert owner.is_active is True
                assert owner.activation_pending is True
                # TOTP enrols during enrollment, not here (LAB-12)
                assert owner.totp_enabled is False
                # Password is unusable — there is no temporary master password.
                assert not is_password_usable(owner.password_hash)

                # Exactly one live enrollment LINK credential, HMAC-only.
                cred = _live_link(owner)
                assert cred.verifier_hash
                # 24-hour link validity.
                delta = cred.expires_at - cred.created_at
                assert abs(delta.total_seconds() - 24 * 3600) < 60

            # The one-time secret is delivered only via the email fragment.
            assert len(mail.outbox) == 1
            sent_email = mail.outbox[0]
            assert owner_email in sent_email.to
            expected_subject = f"Activate your LabFlow account - {tenant.name}"
            assert expected_subject in sent_email.subject
            base_domain = getattr(settings, "PLATFORM_BASE_DOMAIN", "labflow.app")
            assert f"https://{slug}.{base_domain}/enroll#" in sent_email.body

        finally:
            _drop_schema_if_exists(schema_name)

    def test_tn08_credential_stored_hashed_only_and_secret_verifies(
        self,
    ) -> None:
        sa = PlatformUserFactory(totp_enabled=True, is_active=True)
        plan = PlanFactory(is_active=True)
        slug = "tokenchecklab"
        schema_name = f"tenant_{slug}"
        owner_email = "owner@tokencheck.pk"

        try:
            with patch("apps.platform.provisioning.provision_tenant_task.delay"):
                res = create_tenant_provisioning(
                    ProvisionTenantInput(
                        name="Token Check Lab",
                        slug=slug,
                        plan_id=plan.id,
                        owner_email=owner_email,
                        owner_name="Dr. Token",
                        actor_id=sa.id,
                    )
                )

            tenant = res.tenant
            state = get_provisioning_state(tenant)
            execute_step_p3_create_schema(tenant, state)
            execute_step_p4_migrate_schema(tenant, state)

            owner, raw_secret = create_tenant_owner_activation(
                tenant,
                owner_email=owner_email,
                owner_name="Dr. Token",
            )

            # Raw secret exists for the delivery path. Format is
            # ``token_id.link_secret``; only the HMAC of the secret is stored.
            assert raw_secret
            _token_id, _, link_secret = raw_secret.partition(".")
            assert link_secret

            with schema_context(schema_name):
                cred = _live_link(owner)
                assert cred.verifier_hash == compute_verifier(link_secret)
                # The raw secret never appears in any stored column.
                assert link_secret not in cred.verifier_hash
                with connection.cursor() as cursor:
                    cursor.execute(
                        f'SELECT verifier_hash FROM "{schema_name}".'
                        f'"enrollment_credential"'
                    )
                    rows = cursor.fetchall()
                    assert len(rows) == 1
                    assert link_secret not in rows[0][0]

        finally:
            _drop_schema_if_exists(schema_name)

    def test_tn08_idempotency_reuses_live_link_and_does_not_duplicate_owner(
        self,
    ) -> None:
        sa = PlatformUserFactory(totp_enabled=True, is_active=True)
        plan = PlanFactory(is_active=True)
        slug = "idempotentlab"
        schema_name = f"tenant_{slug}"
        owner_email = "owner@idempotent.pk"

        try:
            with patch("apps.platform.provisioning.provision_tenant_task.delay"):
                res = create_tenant_provisioning(
                    ProvisionTenantInput(
                        name="Idempotent Lab",
                        slug=slug,
                        plan_id=plan.id,
                        owner_email=owner_email,
                        owner_name="Dr. Repeat",
                        actor_id=sa.id,
                    )
                )

            tenant = res.tenant
            state = get_provisioning_state(tenant)
            execute_step_p3_create_schema(tenant, state)
            execute_step_p4_migrate_schema(tenant, state)

            # Run 1 issues and emails a link.
            owner_1, raw_1 = create_tenant_owner_activation(
                tenant,
                owner_email=owner_email,
                owner_name="Dr. Repeat",
            )
            # Run 2 (resume / re-run) is idempotent: the live link is reused,
            # so no new secret is issued and nothing is re-emailed.
            owner_2, raw_2 = create_tenant_owner_activation(
                tenant,
                owner_email=owner_email,
                owner_name="Dr. Repeat",
            )
            assert raw_1
            assert raw_2 == ""

            with schema_context(schema_name):
                # Never creates a second Owner.
                assert StaffUser.objects.count() == 1
                assert owner_1.id == owner_2.id

                # Exactly one live LINK credential, never duplicated.
                live = EnrollmentCredential.objects.filter(
                    staff_user=owner_1,
                    kind=EnrollmentCredential.Kind.LINK,
                    used_at__isnull=True,
                    superseded_at__isnull=True,
                )
                assert live.count() == 1

        finally:
            _drop_schema_if_exists(schema_name)

    def test_tn08_email_failure_does_not_block_owner_and_credential_creation(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        sa = PlatformUserFactory(totp_enabled=True, is_active=True)
        plan = PlanFactory(is_active=True)
        slug = "mailfailab"
        schema_name = f"tenant_{slug}"
        owner_email = "owner@mailfail.pk"

        try:
            with patch("apps.platform.provisioning.provision_tenant_task.delay"):
                res = create_tenant_provisioning(
                    ProvisionTenantInput(
                        name="Mail Fail Lab",
                        slug=slug,
                        plan_id=plan.id,
                        owner_email=owner_email,
                        owner_name="Dr. FailMail",
                        actor_id=sa.id,
                    )
                )

            tenant = res.tenant
            state = get_provisioning_state(tenant)
            execute_step_p3_create_schema(tenant, state)
            execute_step_p4_migrate_schema(tenant, state)

            caplog.set_level(logging.WARNING, logger="labflow.provisioning")
            with patch(
                "apps.platform.provisioning.send_mail",
                side_effect=RuntimeError("Simulated SMTP outage"),
            ):
                owner, raw_secret = create_tenant_owner_activation(
                    tenant,
                    owner_email=owner_email,
                    owner_name="Dr. FailMail",
                )

            # Owner and credential must be created despite the email failure.
            assert owner is not None
            assert raw_secret
            with schema_context(schema_name):
                assert StaffUser.objects.filter(email=owner_email).exists()
                assert EnrollmentCredential.objects.filter(
                    staff_user=owner,
                    kind=EnrollmentCredential.Kind.LINK,
                    used_at__isnull=True,
                    superseded_at__isnull=True,
                ).exists()

            # Warning log was emitted.
            assert any(
                "Failed to send owner activation email" in record.message
                for record in caplog.records
            )

        finally:
            _drop_schema_if_exists(schema_name)

    def test_tn08_full_provisioning_task_runs_p8_and_creates_owner(
        self,
    ) -> None:
        sa = PlatformUserFactory(totp_enabled=True, is_active=True)
        plan = PlanFactory(is_active=True)
        slug = "fullp8lab"
        schema_name = f"tenant_{slug}"
        owner_email = "owner@fullp8.pk"

        try:
            with patch("apps.platform.provisioning.provision_tenant_task.delay"):
                create_tenant_provisioning(
                    ProvisionTenantInput(
                        name="Full P8 Lab",
                        slug=slug,
                        plan_id=plan.id,
                        owner_email=owner_email,
                        owner_name="Dr. Full",
                        actor_id=sa.id,
                    )
                )

            task_res = provision_tenant_task(slug)
            assert task_res["status"] == "active"
            assert "P-8" in task_res["completed_steps"]

            with schema_context(schema_name):
                owner = StaffUser.objects.get(email=owner_email)
                assert owner.role == Role.OWNER
                assert owner.branch is None
                assert owner.is_active is True
                assert owner.activation_pending is True
                assert owner.totp_enabled is False

                cred = _live_link(owner)
                assert cred.expires_at > timezone.now()

        finally:
            _drop_schema_if_exists(schema_name)
