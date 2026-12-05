import uuid
from decimal import Decimal

from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Now


class Test(models.Model):
    """One orderable laboratory test (Doc 02 §5.3).

    Retired via is_active=False; never soft-deleted.
    """

    __test__ = False

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    code = models.TextField()
    name = models.TextField()
    category = models.TextField(null=True, blank=True)  # noqa: DJ001
    unit = models.TextField(null=True, blank=True)  # noqa: DJ001
    # Locked report design (2026-12-05 pack): optional per-test print data.
    # Every field is pathologist-authored and tenant-approved; the report
    # template renders each element ONLY when the value exists — never a
    # fabricated fallback. Empty means "not configured", absent on the PDF.
    method = models.TextField(null=True, blank=True)  # noqa: DJ001
    specimen_type = models.TextField(null=True, blank=True)  # noqa: DJ001
    interpretation_template = models.TextField(null=True, blank=True)  # noqa: DJ001
    urdu_summary_template = models.TextField(null=True, blank=True)  # noqa: DJ001
    is_active = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        db_default=Now(),
    )

    class Meta:
        db_table = "test"
        constraints = [
            models.UniqueConstraint(
                fields=["code"],
                name="uq_test_code",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class Panel(models.Model):
    """A named group of tests, e.g. CBC, LFT (Doc 02 §5.3).

    Retired via is_active=False; never soft-deleted.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    code = models.TextField()
    name = models.TextField()
    is_active = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        db_default=Now(),
    )

    class Meta:
        db_table = "panel"
        constraints = [
            models.UniqueConstraint(
                fields=["code"],
                name="uq_panel_code",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class PanelTest(models.Model):
    """Pure join table linking a panel to its component tests (Doc 02 §5.3, §17).

    Composite primary key (panel_id, test_id) with ON DELETE CASCADE.
    """

    pk = models.CompositePrimaryKey("panel_id", "test_id")
    panel = models.ForeignKey(
        "catalog.Panel",
        on_delete=models.CASCADE,
        related_name="panel_tests",
        db_column="panel_id",
        db_index=False,
    )
    test = models.ForeignKey(
        "catalog.Test",
        on_delete=models.CASCADE,
        related_name="panel_memberships",
        db_column="test_id",
        db_index=False,
    )

    class Meta:
        db_table = "panel_test"
        indexes = [
            models.Index(
                fields=["panel"],
                name="idx_panel_test_panel_id",
            ),
            models.Index(
                fields=["test"],
                name="idx_panel_test_test_id",
            ),
        ]

    def __str__(self) -> str:
        return f"Panel({self.panel_id}) -> Test({self.test_id})"


class TestPrice(models.Model):
    """Effective-dated price of a test XOR panel at a branch or tenant-wide
    (Doc 02 §5.3).

    Money is numeric(12,2) in PKR (Doc 01 ADR-010).
    """

    __test__ = False

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    branch = models.ForeignKey(
        "branches.Branch",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="test_prices",
        db_column="branch_id",
        db_index=False,
    )
    test = models.ForeignKey(
        "catalog.Test",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="prices",
        db_column="test_id",
        db_index=False,
    )
    panel = models.ForeignKey(
        "catalog.Panel",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="prices",
        db_column="panel_id",
        db_index=False,
    )
    price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
    )
    effective_from = models.DateTimeField()
    effective_to = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        db_default=Now(),
    )

    class Meta:
        db_table = "test_price"
        constraints = [
            models.CheckConstraint(
                condition=Q(price__gte=Decimal("0.00")),
                name="chk_test_price_price_non_neg",
            ),
            models.CheckConstraint(
                condition=(
                    Q(test__isnull=False, panel__isnull=True)
                    | Q(test__isnull=True, panel__isnull=False)
                ),
                name="chk_test_price_test_xor_panel",
            ),
        ]
        indexes = [
            models.Index(
                fields=["branch"],
                name="idx_test_price_branch_id",
            ),
            models.Index(
                fields=["test"],
                name="idx_test_price_test_id",
            ),
            models.Index(
                fields=["panel"],
                name="idx_test_price_panel_id",
            ),
        ]

    def __str__(self) -> str:
        target = f"Test({self.test_id})" if self.test_id else f"Panel({self.panel_id})"
        return f"{target} @ PKR {self.price}"


class ReferenceRange(models.Model):
    """Normal and critical reference range for a test by sex and day-based age band
    (Doc 02 §5.3, §8, §10; A-1 critical bounds accepted).
    Superseded via effective_to; never soft-deleted.
    """

    class Sex(models.TextChoices):
        MALE = "M", "Male"
        FEMALE = "F", "Female"
        BOTH = "B", "Both"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    test = models.ForeignKey(
        "catalog.Test",
        on_delete=models.PROTECT,
        related_name="reference_ranges",
        db_column="test_id",
        db_index=False,
    )
    sex = models.TextField(choices=Sex.choices)
    age_min_days = models.IntegerField()
    age_max_days = models.IntegerField(null=True, blank=True)
    low = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    high = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    critical_low = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    critical_high = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    unit = models.TextField()
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        db_default=Now(),
    )

    class Meta:
        db_table = "reference_range"
        constraints = [
            models.CheckConstraint(
                condition=Q(age_min_days__gte=0),
                name="chk_reference_range_age_min_non_neg",
            ),
            models.CheckConstraint(
                condition=(
                    Q(age_max_days__isnull=True)
                    | Q(age_max_days__gte=F("age_min_days"))
                ),
                name="chk_reference_range_age_band_order",
            ),
            models.CheckConstraint(
                condition=(
                    Q(low__isnull=True) | Q(high__isnull=True) | Q(low__lte=F("high"))
                ),
                name="chk_reference_range_low_le_high",
            ),
            models.CheckConstraint(
                condition=(
                    Q(critical_low__isnull=True)
                    | Q(critical_high__isnull=True)
                    | Q(critical_low__lte=F("critical_high"))
                ),
                name="chk_reference_range_crit_low_le_crit_high",
            ),
            models.CheckConstraint(
                condition=(
                    Q(effective_to__isnull=True)
                    | Q(effective_to__gte=F("effective_from"))
                ),
                name="chk_reference_range_effective_window",
            ),
        ]
        indexes = [
            models.Index(
                fields=["test"],
                name="idx_reference_range_test_id",
            ),
        ]

    def __str__(self) -> str:
        return (
            f"Test({self.test_id}) [{self.sex} "
            f"{self.age_min_days}-{self.age_max_days or '*'}d]"
        )


class TestCategoryBand(models.Model):
    """Pathologist-approved interpretation tier for a test (locked report
    design, 2026-12-05 pack): e.g. Anti-CCP Negative / Equivocal / Positive.

    Bands tile the analyte scale left to right via `position`. A band covers
    values in [lower, upper] — either end may be NULL for an open scale end.
    `is_abnormal` drives the hero category colour; red is reserved for
    abnormal meaning only. The single-test hero layout renders only when a
    test has at least two bands configured — never invented bands.
    """

    __test__ = False

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    test = models.ForeignKey(
        "catalog.Test",
        on_delete=models.CASCADE,
        related_name="category_bands",
        db_column="test_id",
        db_index=False,
    )
    label = models.TextField()
    lower = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    upper = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        null=True,
        blank=True,
    )
    is_abnormal = models.BooleanField(default=False, db_default=False)
    position = models.PositiveIntegerField(default=0, db_default=0)
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        db_default=Now(),
    )

    class Meta:
        db_table = "test_category_band"
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(lower__isnull=True)
                    | Q(upper__isnull=True)
                    | Q(lower__lte=F("upper"))
                ),
                name="chk_test_category_band_order",
            ),
            models.UniqueConstraint(
                fields=["test", "position"],
                name="uq_test_category_band_position",
            ),
        ]
        indexes = [
            models.Index(
                fields=["test"],
                name="idx_test_category_band_test_id",
            ),
        ]
        ordering = ["test", "position"]

    def __str__(self) -> str:
        return f"Test({self.test_id}) band[{self.position}] {self.label}"

    def covers(self, value: Decimal) -> bool:
        """True when value falls in this band's [lower, upper) interval.

        Half-open on the upper bound so adjacent tiers can share a clean
        boundary (e.g. Negative <7 and Equivocal 7–10 both use 7) without
        overlap — the clinical convention for category bands.
        """
        if self.lower is not None and value < self.lower:
            return False
        return not (self.upper is not None and value >= self.upper)
