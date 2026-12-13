import uuid

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.models.functions import Lower

from apps.branches.models import Branch


class Role(models.TextChoices):
    OWNER = "owner", "Lab Owner"
    MANAGER = "manager", "Branch Manager"
    RECEPTION = "reception", "Receptionist / Collection Staff"
    TECHNICIAN = "technician", "Lab Technician"
    PATHOLOGIST = "pathologist", "Pathologist"


class StaffUser(models.Model):
    """Doc 02 §5.1: Staff accounts inside this tenant schema only."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="staff_users",
        db_column="branch_id",
    )
    role = models.CharField(max_length=50, choices=Role.choices)
    email = models.EmailField(max_length=255)
    display_name = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text=(
            "Human-readable name shown in audit trails, approvals, ledgers and "
            "report footers. Required for accounts created through Staff CRUD."
        ),
    )
    created_by = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_staff",
        db_column="created_by_id",
    )
    password_hash = models.CharField(max_length=255)
    totp_secret_encrypted = models.TextField(null=True, blank=True)  # noqa: DJ001
    totp_backup_codes_hash = ArrayField(
        models.TextField(),
        null=True,
        blank=True,
    )
    totp_enabled = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    # Enrollment model (replaces temporary passwords): a pending account has an
    # unusable password and cannot log in until it redeems a one-time
    # enrollment credential and sets its own password (plus TOTP where the role
    # requires it). ``enrollment_failed_attempts`` is a per-account counter that
    # is NOT reset when a new credential is issued (only on successful
    # activation or an explicit issuer revoke), so reissuing cannot be used to
    # refresh the brute-force budget.
    activation_pending = models.BooleanField(default=False)
    enrollment_failed_attempts = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "staff_user"
        constraints = [
            models.UniqueConstraint(fields=["email"], name="uq_staff_user_email"),
            models.UniqueConstraint(Lower("email"), name="uq_staff_user_email_ci"),
        ]
        indexes = [
            models.Index(fields=["branch"], name="idx_staff_user_branch_id"),
        ]

    def __str__(self) -> str:
        return f"{self.display_name or self.email} ({self.role})"

    @property
    def is_authenticated(self) -> bool:
        """DRF and Django auth compatibility."""
        return True

    @property
    def is_anonymous(self) -> bool:
        """DRF and Django auth compatibility."""
        return False

    @property
    def is_tenant_wide(self) -> bool:
        """BS-1: owner and pathologist bypass branch scope entirely."""
        return self.role in (Role.OWNER, Role.PATHOLOGIST)

    def assigned_branch_ids(self) -> set[uuid.UUID]:
        """Branch scope source (Doc 04 §8.4 SB-3, §8.5).

        The ``staff_branch`` join rows on OPEN branches only — closing a
        branch revokes scope there at once; ``staff_user.branch`` (the home
        branch) is a display default and is never consulted here.
        """
        return set(
            StaffBranch.objects.filter(
                staff_user=self,
                branch__deleted_at__isnull=True,
            ).values_list("branch_id", flat=True)
        )


class StaffPasswordResetRequest(models.Model):
    """Unused. Nothing creates, lists or resolves these rows any more.

    The model stays so that no migration drops the table and its history.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RESOLVED = "resolved", "Resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(max_length=255)
    display_name = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.PENDING
    )
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.UUIDField(null=True, blank=True)

    class Meta:
        db_table = "staff_password_reset_request"
        indexes = [
            models.Index(
                fields=["status", "created_at"],
                name="idx_staff_pwreset_status",
            ),
            models.Index(fields=["email"], name="idx_staff_pwreset_email"),
        ]

    def __str__(self) -> str:
        return f"{self.email} ({self.status})"


class StaffBranch(models.Model):
    """Doc 02 §5.1: Join table linking staff_user and branch with composite primary key.

    No surrogate id column.
    """

    pk = models.CompositePrimaryKey("staff_user_id", "branch_id")
    staff_user = models.ForeignKey(
        StaffUser,
        on_delete=models.CASCADE,
        db_column="staff_user_id",
        related_name="staff_branches",
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.CASCADE,
        db_column="branch_id",
        related_name="staff_branches",
    )
    is_primary = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "staff_branch"
        indexes = [
            models.Index(fields=["staff_user"], name="idx_staff_branch_staff_user_id"),
            models.Index(fields=["branch"], name="idx_staff_branch_branch_id"),
        ]

    def __str__(self) -> str:
        return (
            f"StaffBranch(staff_user={self.staff_user_id}, "
            f"branch={self.branch_id}, primary={self.is_primary})"
        )


class LoginEvent(models.Model):
    """Doc 02 §5.11: Append-shaped record of staff sign-in attempts for security

    audit & throttles.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_user = models.ForeignKey(
        StaffUser,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="login_events",
        db_column="staff_user_id",
    )
    email_attempted = models.CharField(max_length=255)
    success = models.BooleanField()
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)  # noqa: DJ001
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "login_event"
        indexes = [
            models.Index(fields=["staff_user"], name="idx_login_event_staff_user_id"),
            models.Index(fields=["created_at"], name="idx_login_event_created_at"),
            models.Index(
                fields=["email_attempted", "created_at"],
                name="idx_login_event_email_created",
            ),
            models.Index(
                fields=["ip", "created_at"], name="idx_login_event_ip_created"
            ),
        ]

    def __str__(self) -> str:
        status_label = "SUCCESS" if self.success else "FAILED"
        return f"LoginEvent({self.email_attempted}, {status_label}, {self.created_at})"


class PasswordResetToken(models.Model):
    """Doc 02 §5.11: Hashed, single-use, expiring tokens for password reset,

    email verification, and activation.
    """

    class Purpose(models.TextChoices):
        PASSWORD_RESET = "password_reset", "Password Reset"
        EMAIL_VERIFICATION = "email_verification", "Email Verification"
        ACTIVATION = "activation", "Activation"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_user = models.ForeignKey(
        StaffUser,
        on_delete=models.CASCADE,
        db_column="staff_user_id",
        related_name="password_reset_tokens",
    )
    token_hash = models.CharField(max_length=255)
    purpose = models.CharField(
        max_length=32,
        choices=Purpose.choices,
        default=Purpose.PASSWORD_RESET,
    )
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "password_reset_token"
        constraints = [
            models.UniqueConstraint(
                fields=["token_hash"],
                name="uq_password_reset_token_token_hash",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    purpose__in=[
                        "password_reset",
                        "email_verification",
                        "activation",
                    ]
                ),
                name="chk_password_reset_token_purpose",
            ),
            models.CheckConstraint(
                condition=models.Q(expires_at__gt=models.F("created_at")),
                name="chk_password_reset_token_expires_gt_created",
            ),
        ]
        indexes = [
            models.Index(
                fields=["staff_user"],
                name="idx_password_reset_token_staff_user_id",
            ),
        ]

    def __str__(self) -> str:
        return f"PasswordResetToken(user={self.staff_user_id}, purpose={self.purpose})"


class TenantSetting(models.Model):
    """Doc 02 §5.12: Per-tenant key/value settings store (A-7)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=255)
    value = models.TextField()
    updated_by = models.ForeignKey(
        StaffUser,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="tenant_settings",
        db_column="updated_by",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "tenant_setting"
        constraints = [
            models.UniqueConstraint(fields=["key"], name="uq_tenant_setting_key"),
        ]
        indexes = [
            models.Index(
                fields=["updated_by"], name="idx_tenant_setting_updated_by_id"
            ),
        ]

    def __str__(self) -> str:
        return f"TenantSetting(key={self.key})"


class AuditLog(models.Model):
    """Doc 02 §5.11 & §13: Append-only audit log of state changes.

    Inside the tenant schema. Zero updated_at, zero soft-delete, plain UUIDs
    for actor_id and entity_id.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor_id = models.UUIDField(null=True, blank=True)
    action = models.CharField(max_length=255)
    entity_type = models.CharField(max_length=255)
    entity_id = models.UUIDField()
    before_jsonb = models.JSONField(null=True, blank=True)
    after_jsonb = models.JSONField(null=True, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)  # noqa: DJ001
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "audit_log"
        indexes = [
            models.Index(fields=["at"], name="idx_audit_log_at"),
            models.Index(
                fields=["entity_type", "entity_id"],
                name="idx_audit_log_entity_type_entity_id",
            ),
            models.Index(fields=["actor_id"], name="idx_audit_log_actor_id"),
        ]

    def __str__(self) -> str:
        return (
            f"AuditLog({self.action}, {self.entity_type}:{self.entity_id}, {self.at})"
        )


class DataExport(models.Model):
    """Tenant data export request (Doc 04 §4.3; KAN-163 / LAB-38).

    A Lab Owner's data-portability export: one CSV per tenant table (full
    record), every report PDF at its stored pdf_key, and a manifest.json
    with SHA-256 per file. Secrets are excluded per the §4.3 exclusion
    list; the manifest records what was excluded and why.

    Available in read-only subscription mode (the export path is exempt
    from the 403 subscription_read_only gate).
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        COMPLETE = "complete", "Complete"
        FAILED = "failed", "Failed"

    id = models.UUIDField(
        primary_key=True, default=uuid.uuid4, editable=False, serialize=False
    )
    requested_by = models.ForeignKey(
        StaffUser,
        on_delete=models.PROTECT,
        related_name="data_exports",
        db_column="requested_by",
    )
    status = models.TextField(
        choices=Status.choices,
        default=Status.PENDING,
    )
    # Storage key of the finished ZIP bundle (under tenant prefix).
    bundle_key = models.TextField(null=True, blank=True)  # noqa: DJ001
    # Signed download URL, valid 7 days from completion.
    download_url = models.TextField(null=True, blank=True)  # noqa: DJ001
    download_expires_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(null=True, blank=True)  # noqa: DJ001
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "data_export"
        indexes = [
            models.Index(
                fields=["requested_by"], name="idx_data_export_requested_by_id"
            ),
            models.Index(fields=["status"], name="idx_data_export_status"),
            models.Index(fields=["created_at"], name="idx_data_export_created_at"),
        ]

    def __str__(self) -> str:
        return f"DataExport({self.id}, {self.status})"


class EnrollmentCredential(models.Model):
    """One-time enrollment credential (typed code or emailed link).

    Replaces temporary passwords. The account holder redeems it to set their
    own password (and TOTP where the role requires it). Only a keyed HMAC
    verifier is stored — the raw code/token never touches the database, logs,
    or the Celery broker. A partial unique constraint enforces at most one live
    (unused, not superseded, regardless of expiry) credential per account, so
    supersede-on-reissue is atomic at the database layer.
    """

    class Kind(models.TextChoices):
        CODE = "code", "Typed code"
        LINK = "link", "Emailed link"

    class Delivery(models.TextChoices):
        QUEUED = "queued", "Queued"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_user = models.ForeignKey(
        StaffUser,
        on_delete=models.CASCADE,
        db_column="staff_user_id",
        related_name="enrollment_credentials",
    )
    kind = models.CharField(max_length=8, choices=Kind.choices)
    # Public lookup segment (indexed). Carried in the emailed link so the row
    # is found by an indexed equality match, never an Argon2 scan; the typed
    # code resolves the account by login identifier instead.
    token_id = models.CharField(max_length=64)
    # HMAC-SHA256(secret) hex, keyed from SECRET_KEY via a purpose label. No
    # new committed key is introduced.
    verifier_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    # Emailed links only; NULL for typed codes.
    delivery_status = models.CharField(  # noqa: DJ001
        max_length=8, choices=Delivery.choices, null=True, blank=True
    )
    used_at = models.DateTimeField(null=True, blank=True)
    superseded_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        StaffUser,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="issued_enrollment_credentials",
        db_column="created_by_id",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "enrollment_credential"
        constraints = [
            models.UniqueConstraint(
                fields=["staff_user"],
                condition=models.Q(used_at__isnull=True, superseded_at__isnull=True),
                name="uq_one_live_enrollment_credential",
            ),
            models.UniqueConstraint(
                fields=["token_id"],
                name="uq_enrollment_credential_token_id",
            ),
            models.CheckConstraint(
                condition=models.Q(expires_at__gt=models.F("created_at")),
                name="chk_enrollment_credential_expires_gt_created",
            ),
        ]
        indexes = [
            models.Index(fields=["token_id"], name="idx_enroll_cred_token_id"),
            models.Index(fields=["staff_user"], name="idx_enroll_cred_staff_user"),
        ]

    def __str__(self) -> str:
        return f"EnrollmentCredential(user={self.staff_user_id}, kind={self.kind})"
