from datetime import timedelta

import factory
from django.utils import timezone

from apps.accounts.models import EnrollmentCredential
from tests.factories.base import TenantModelFactory
from tests.factories.staff_user import StaffUserFactory


class EnrollmentCredentialFactory(TenantModelFactory):
    """One-time enrollment credential (Doc 09 §9.4). Only an HMAC verifier is
    stored; these are sample non-secret values for test fixtures."""

    class Meta:
        model = EnrollmentCredential

    staff_user = factory.SubFactory(StaffUserFactory)
    kind = EnrollmentCredential.Kind.CODE
    token_id = factory.Sequence(lambda n: f"tok_sample_{n}")
    verifier_hash = factory.Sequence(lambda n: f"hmac_sample_verifier_{n}")
    expires_at = factory.LazyFunction(lambda: timezone.now() + timedelta(minutes=10))
    used_at = None
    superseded_at = None

    class Params:
        link = factory.Trait(
            kind=EnrollmentCredential.Kind.LINK,
            expires_at=factory.LazyFunction(
                lambda: timezone.now() + timedelta(hours=24)
            ),
        )
        used = factory.Trait(used_at=factory.LazyFunction(timezone.now))
        superseded = factory.Trait(superseded_at=factory.LazyFunction(timezone.now))
