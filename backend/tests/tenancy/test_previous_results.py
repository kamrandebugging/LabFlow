"""Previous approved result lookup and display-only delta (Doc 03 §8.6)."""

from datetime import timedelta
from typing import Any, cast

import pytest
from django.test import Client
from django.utils import timezone
from django_tenants.utils import tenant_context

from apps.accounts.auth_service import AuthService
from apps.accounts.models import Role
from apps.results.models import Result
from apps.samples.models import Sample
from tests.factories.billing import InvoiceFactory
from tests.factories.branch import BranchFactory
from tests.factories.catalog import TestFactory
from tests.factories.patients import PatientFactory
from tests.factories.results import ResultFactory
from tests.factories.samples import SampleFactory, SampleTestFactory
from tests.factories.staff_user import StaffUserFactory


def _get(user: Any, url: str) -> Any:
    session = AuthService.create_session(user=user, tenant_id="tenant_a")
    return Client().get(
        url,
        headers={
            "Authorization": f"Bearer {session['access']}",
            "Host": "tenant-a.localhost",
        },
    )


@pytest.fixture
def desk(tenant_a: Any) -> dict[str, Any]:
    with tenant_context(tenant_a):
        branch = BranchFactory(code="PR1", name="Main Laboratory")
        technician = StaffUserFactory(
            role=Role.TECHNICIAN, branch=branch, email="prev-tech@labflow.app"
        )
        patient = PatientFactory()
        potassium = TestFactory(code="K", name="Potassium")
        sample = SampleFactory(
            status=Sample.Status.IN_PROCESS,
            branch=branch,
            invoice=InvoiceFactory(patient=patient, branch=branch),
        )
        SampleTestFactory(sample=sample, test=potassium)
        return {
            "branch": branch,
            "technician": technician,
            "patient": patient,
            "test": potassium,
            "sample": sample,
        }


def _earlier(desk: dict[str, Any], *, days: int, **overrides: Any) -> Result:
    """A result of the same test on a sample collected ``days`` ago."""
    branch = overrides.pop("branch", desk["branch"])
    patient = overrides.pop("patient", desk["patient"])
    sample = SampleFactory(
        status=Sample.Status.IN_PROCESS,
        branch=branch,
        invoice=InvoiceFactory(patient=patient, branch=branch),
        collected_at=timezone.now() - timedelta(days=days),
    )
    fields = {
        "value": "4.0",
        "unit": "mmol/L",
        "status": Result.Status.APPROVED,
        "entered_by": desk["technician"],
        **overrides,
    }
    row = ResultFactory(sample=sample, test=desk["test"], **fields)
    return cast(Result, row)


def _previous(desk: dict[str, Any]) -> list[dict[str, Any]]:
    url = f"/api/v1/samples/{desk['sample'].id}/previous-results"
    response = _get(desk["technician"], url)
    assert response.status_code == 200, response.content[:300]
    rows: list[dict[str, Any]] = response.json()["results"]
    return rows


def test_latest_approved_value_wins(tenant_a: Any, desk: dict[str, Any]) -> None:
    with tenant_context(tenant_a):
        _earlier(desk, days=90, value="3.7")
        latest = _earlier(desk, days=10, value="4.2")
    rows = _previous(desk)
    assert [row["value"] for row in rows] == ["4.2"]
    assert rows[0]["result_id"] == str(latest.id)
    assert rows[0]["unit"] == "mmol/L"


@pytest.mark.parametrize(
    "status",
    [
        Result.Status.ENTERED,
        Result.Status.REJECTED,
        Result.Status.WITHDRAWN,
        Result.Status.AMENDED,
    ],
)
def test_only_approved_values_count(
    tenant_a: Any, desk: dict[str, Any], status: str
) -> None:
    with tenant_context(tenant_a):
        _earlier(desk, days=5, status=status)
    assert _previous(desk) == []


def test_other_patients_and_later_samples_never_appear(
    tenant_a: Any, desk: dict[str, Any]
) -> None:
    with tenant_context(tenant_a):
        _earlier(desk, days=5, patient=PatientFactory())
        _earlier(desk, days=-1)
    assert _previous(desk) == []


def test_other_branch_history_stays_hidden(tenant_a: Any, desk: dict[str, Any]) -> None:
    with tenant_context(tenant_a):
        other = BranchFactory(code="PR2", name="Second Branch")
        _earlier(desk, days=5, branch=other)
    assert _previous(desk) == []


def test_sample_of_another_branch_is_not_found(
    tenant_a: Any, desk: dict[str, Any]
) -> None:
    with tenant_context(tenant_a):
        other = BranchFactory(code="PR3", name="Third Branch")
        sample = SampleFactory(branch=other)
    url = f"/api/v1/samples/{sample.id}/previous-results"
    response = _get(desk["technician"], url)
    assert response.status_code == 404, response.content[:300]


def test_anonymous_is_refused(desk: dict[str, Any]) -> None:
    response = Client().get(
        f"/api/v1/samples/{desk['sample'].id}/previous-results",
        headers={"Host": "tenant-a.localhost"},
    )
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("now", "before", "unit", "absolute", "percent"),
    [
        ("5.0", "4.0", "mmol/L", "1", "25.0"),
        ("3.0", "4.0", "mmol/L", "-1", "-25.0"),
        ("5.0", "4.0", "mg/dL", None, None),  # units differ
        ("<5.0", "4.0", "mmol/L", None, None),  # no exact size
        ("Positive", "Negative", "mmol/L", None, None),
        ("5.0", "0", "mmol/L", "5", None),  # percent of zero is undefined
    ],
)
def test_detail_carries_previous_and_delta(
    tenant_a: Any,
    desk: dict[str, Any],
    now: str,
    before: str,
    unit: str,
    absolute: str | None,
    percent: str | None,
) -> None:
    with tenant_context(tenant_a):
        _earlier(desk, days=10, value=before, unit=unit)
        result = ResultFactory(
            sample=desk["sample"],
            test=desk["test"],
            value=now,
            unit="mmol/L",
            entered_by=desk["technician"],
        )
    response = _get(desk["technician"], f"/api/v1/results/{result.id}")
    assert response.status_code == 200, response.content[:300]
    previous = response.json()["previous_result"]
    assert previous["value"] == before
    assert previous["delta_absolute"] == absolute
    assert previous["delta_percent"] == percent


def test_detail_without_history_is_null(tenant_a: Any, desk: dict[str, Any]) -> None:
    with tenant_context(tenant_a):
        result = ResultFactory(
            sample=desk["sample"], test=desk["test"], entered_by=desk["technician"]
        )
    response = _get(desk["technician"], f"/api/v1/results/{result.id}")
    assert response.json()["previous_result"] is None
