from __future__ import annotations

import factory

from apps.accounts.models import DataExport, StaffPasswordResetRequest
from tests.factories.base import TenantModelFactory
from tests.factories.staff_user import StaffUserFactory

__all__ = [
    "StaffUserFactory",
    "DataExportFactory",
    "StaffPasswordResetRequestFactory",
]


class DataExportFactory(TenantModelFactory):
    """Factory for accounts.DataExport (LAB-38 / KAN-163)."""

    class Meta:
        model = DataExport

    requested_by = factory.SubFactory(StaffUserFactory)
    status = DataExport.Status.PENDING
    bundle_key = None
    download_url = None
    download_expires_at = None
    error = None
    completed_at = None


class StaffPasswordResetRequestFactory(TenantModelFactory):
    """Factory for accounts.StaffPasswordResetRequest.

    The model is retained for table history after the Owner request queue
    was removed; the factory exists so the tenant-model registry guard
    (Doc 04 §13.7) can build it in the isolation suite.
    """

    class Meta:
        model = StaffPasswordResetRequest

    email = factory.Sequence(lambda n: f"reset-request-{n}@example.test")
    display_name = factory.Sequence(lambda n: f"Reset Request {n}")
    status = StaffPasswordResetRequest.Status.PENDING
    resolved_at = None
    resolved_by = None

    class Params:
        resolved = factory.Trait(
            status=StaffPasswordResetRequest.Status.RESOLVED,
        )
