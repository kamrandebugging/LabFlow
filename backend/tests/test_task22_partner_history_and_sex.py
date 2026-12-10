"""Task 22: partner history in seed order; patient sex Other/Unknown."""

from __future__ import annotations

from typing import Any

import pytest
from django.core.management import call_command
from django.db.models import Min
from django_tenants.utils import schema_context

from apps.core.models import Tenant
from apps.partners.models import ReferralPartner, RevenueShareRule
from apps.patients.models import Patient


def test_patient_sex_has_other_and_unknown() -> None:
    values = {choice for choice, _label in Patient.Sex.choices}
    assert {"M", "F", "O", "U"} <= values


@pytest.mark.django_db
def test_seeded_partner_exists_before_its_rules() -> None:
    call_command("seed_demo_tenant")
    tenant = Tenant.objects.exclude(schema_name="public").first()
    assert tenant is not None
    with schema_context(tenant.schema_name):
        for partner in ReferralPartner.objects.all():
            first_rule: Any = RevenueShareRule.objects.filter(
                referral_partner=partner
            ).aggregate(first=Min("effective_from"))["first"]
            if first_rule is None:
                continue
            assert partner.created_at.date() <= first_rule
