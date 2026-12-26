"""LAB-30 Test Suite: Asynchronous PDF pipeline (Doc 03 §5.6 RP-1/RP-2/RP-3,
§6.7, §10; KAN-155; original LAB-35 + LAB-43).

Covers:
- RP-1: report row created when sample first becomes ready (draft, v0);
  reports.generate_pdf enqueued (Celery, never synchronous).
- Task happy: version row + pdf_key in the lab's own folder + status final +
  finalised_at; PDF bytes in storage (upload-then-insert).
- Idempotent: repeat run finds the version row -> exits success, no dup.
- T-34: forced render error -> no report_version row, report stays draft,
  generation_status=failed (visible); regenerate while running -> 409;
  manual retry after fix -> version 1.
- T-32: partial approval -> sample in_process, no report; last approval ->
  sample ready, report created, exactly one generate_pdf enqueued even if
  the approval is retried.
- POST /api/v1/reports/{id}/regenerate — roles O/M/P (-> 202); 409
  report_void; 409 generation_already_running; audit names generated_by.
- Amendment approved on final report -> new version, report -> amended.
- Audit event flag report.version_generated on completion.
"""

import json
import uuid
from datetime import UTC
from typing import Any
from unittest.mock import patch

import pytest
from django.test import Client, TestCase
from django_tenants.utils import tenant_context

from apps.accounts.auth_service import AuthService
from apps.accounts.models import AuditLog, Role, StaffUser
from apps.reports.models import Report, ReportAccessToken, ReportVersion
from apps.reports.storage import report_pdf_key
from apps.results.models import Result
from apps.samples.models import Sample
from tests.factories.branch import BranchFactory
from tests.factories.catalog import TestFactory
from tests.factories.reports import ReportFactory
from tests.factories.results import ResultFactory
from tests.factories.samples import SampleFactory, SampleTestFactory
from tests.factories.staff_user import StaffUserFactory

APPROVE_URL = "/api/v1/results/{result_id}/approve"
REGENERATE_URL = "/api/v1/reports/{report_id}/regenerate"


@pytest.fixture
def auth_headers() -> Any:
    def _make_headers(
        staff_user: StaffUser, tenant_id: str = "tenant_a"
    ) -> dict[str, str]:
        slug = str(tenant_id).replace("_", "-")
        session = AuthService.create_session(
            user=staff_user,
            tenant_id=tenant_id,
        )
        return {
            "Authorization": f"Bearer {session['access']}",
            "Host": f"{slug}.localhost",
        }

    return _make_headers


@pytest.fixture
def lab30_setup(tenant_a: Any) -> dict[str, Any]:
    """Two tests on one in_process sample, both results entered by technician."""
    with tenant_context(tenant_a):
        branch = BranchFactory(code="MN1", name="Main Laboratory")
        owner = StaffUserFactory(
            role=Role.OWNER, branch=None, email="owner@labflow.app"
        )
        manager = StaffUserFactory(
            role=Role.MANAGER, branch=branch, email="mgr@labflow.app"
        )
        technician = StaffUserFactory(
            role=Role.TECHNICIAN, branch=branch, email="tech@labflow.app"
        )
        pathologist = StaffUserFactory(
            role=Role.PATHOLOGIST, branch=branch, email="path1@labflow.app"
        )
        pathologist2 = StaffUserFactory(
            role=Role.PATHOLOGIST, branch=branch, email="path2@labflow.app"
        )
        receptionist = StaffUserFactory(
            role=Role.RECEPTION, branch=branch, email="recep@labflow.app"
        )
        test_a = TestFactory(code="GLU", name="Glucose")
        test_b = TestFactory(code="HB", name="Hemoglobin")
        sample = SampleFactory(status=Sample.Status.IN_PROCESS, branch=branch)
        SampleTestFactory(sample=sample, test=test_a)
        SampleTestFactory(sample=sample, test=test_b)
        result_a = ResultFactory(
            sample=sample, test=test_a, entered_by=technician, flag=Result.Flag.NORMAL
        )
        result_b = ResultFactory(
            sample=sample, test=test_b, entered_by=technician, flag=Result.Flag.NORMAL
        )
        return {
            "branch": branch,
            "owner": owner,
            "manager": manager,
            "technician": technician,
            "pathologist": pathologist,
            "pathologist2": pathologist2,
            "receptionist": receptionist,
            "test_a": test_a,
            "test_b": test_b,
            "sample": sample,
            "result_a": result_a,
            "result_b": result_b,
        }


def _approve(auth_headers: Any, user: Any, result_id: uuid.UUID, note: str = "") -> Any:
    body: dict[str, Any] = {"decision": "approved", "attestation": True}
    if note:
        body["note"] = note
    return Client().post(
        APPROVE_URL.format(result_id=result_id),
        data=json.dumps(body),
        content_type="application/json",
        headers=auth_headers(user),
    )


def _regenerate(auth_headers: Any, user: Any, report_id: uuid.UUID) -> Any:
    return Client().post(
        REGENERATE_URL.format(report_id=report_id),
        data=json.dumps({}),
        content_type="application/json",
        headers=auth_headers(user),
    )


def _schema(tenant_a: Any) -> str:
    return tenant_a.schema_name


def _ready_sample_for_task(s: dict[str, Any]) -> None:
    """Direct generate_pdf_task calls skip samples that are not READY with
    all results APPROVED (LAB-27 stale-report guard). This readies the lab30
    sample the same way the final pathologist approval would, without
    going through the API (those flows have their own tests)."""
    Sample.objects.filter(pk=s["sample"].id).update(status=Sample.Status.READY)
    Result.objects.filter(sample_id=s["sample"].id).update(
        status=Result.Status.APPROVED
    )


# ---------------------------------------------------------------------------
# T-32: report created on ready, exactly one enqueue
# ---------------------------------------------------------------------------


def test_t32_partial_approval_no_report(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Partial approval leaves sample in_process and creates no report."""
    s = lab30_setup
    with TestCase.captureOnCommitCallbacks(execute=True):
        resp = _approve(auth_headers, s["pathologist"], s["result_a"].id)
    assert resp.status_code == 200
    with tenant_context(tenant_a):
        sample = Sample.objects.get(pk=s["sample"].id)
        assert sample.status == Sample.Status.IN_PROCESS
        assert not Report.objects.filter(sample=sample).exists()


def test_t32_last_approval_creates_report_and_enqueues_once(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Approving the last pending test -> sample ready, report created,
    exactly one generate_pdf enqueued even if the approval is retried."""
    s = lab30_setup
    with TestCase.captureOnCommitCallbacks(execute=True):
        assert (
            _approve(auth_headers, s["pathologist"], s["result_a"].id).status_code
            == 200
        )
        assert (
            _approve(auth_headers, s["pathologist2"], s["result_b"].id).status_code
            == 200
        )
        # Retry the approval -> 409, must not enqueue again.
        retry = _approve(auth_headers, s["pathologist2"], s["result_b"].id)
        assert retry.status_code == 409
    with tenant_context(tenant_a):
        sample = Sample.objects.get(pk=s["sample"].id)
        assert sample.status == Sample.Status.READY
        reports = list(Report.objects.filter(sample=sample))
        assert len(reports) == 1
        report = reports[0]
        # Eager Celery: the task already ran -> version 1 final.
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL
        assert report.finalised_at is not None
        versions = list(ReportVersion.objects.filter(report=report))
        assert len(versions) == 1
        assert versions[0].pdf_key == report_pdf_key(report.id, 1)


# ---------------------------------------------------------------------------
# Task: happy path, idempotency, upload-then-insert
# ---------------------------------------------------------------------------


def test_task_happy_path(tenant_a: Any, lab30_setup: dict[str, Any]) -> None:
    """generate_pdf on a draft report -> version 1, final, PDF in storage."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        sample = Sample.objects.get(pk=s["sample"].id)
        _ready_sample_for_task(s)
        report = ReportFactory(sample=sample)
        result = generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
    assert result["status"] == "ok"
    assert result["version"] == 1
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL
        assert report.finalised_at is not None
        assert report.generation_status == Report.GenerationStatus.IDLE
        version = ReportVersion.objects.get(report=report, version=1)
        slug = tenant_a.schema_name.removeprefix("tenant_")
        assert version.pdf_key == f"tenants/{slug}/reports/{report.id}/1.pdf"
        # Upload-then-insert: the PDF bytes exist in storage.
        from apps.reports.storage import ReportStorage

        assert ReportStorage().pdf_exists(version.pdf_key)


def test_first_released_version_prints_final_not_preliminary(
    tenant_a: Any, lab30_setup: dict[str, Any], monkeypatch: Any
) -> None:
    """RP-2: version 1 is the final report, though its row is still draft
    while the PDF renders. It must not promise a later "final" report."""
    from apps.reports import tasks

    seen: list[str] = []
    render = tasks.render_report_pdf

    def _spy(ctx: Any) -> bytes:
        seen.append(ctx.status)
        assert ctx.qr_data_uri
        return render(ctx)

    monkeypatch.setattr(tasks, "render_report_pdf", _spy)
    s = lab30_setup
    with tenant_context(tenant_a):
        sample = Sample.objects.get(pk=s["sample"].id)
        _ready_sample_for_task(s)
        report = ReportFactory(sample=sample)
        assert report.status == Report.Status.DRAFT
        result = tasks.generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        audit = AuditLog.objects.get(action="report.version_generated")
        token = ReportAccessToken.objects.get(report=report)
        assert audit.after_jsonb is not None
        assert audit.after_jsonb["access_token_id"] == str(token.id)
        assert token.revoked_at is None
    assert result["status"] == "ok"
    assert seen == ["final"]


def test_failed_render_leaves_no_live_patient_link(
    tenant_a: Any, lab30_setup: dict[str, Any], monkeypatch: Any
) -> None:
    """The QR link is minted before the PDF renders; a failure must kill it."""
    from apps.reports import tasks

    def _boom(ctx: Any) -> bytes:
        assert ctx.access_token_id
        raise RuntimeError("render failed")

    monkeypatch.setattr(tasks, "render_report_pdf", _boom)
    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        with pytest.raises(RuntimeError):
            tasks.generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        token = ReportAccessToken.objects.get(report=report)
        assert token.revoked_at is not None


def test_link_survives_when_its_version_already_exists(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Racing attempts share one PDF key, so the stored file may carry either
    link: the loser's must stay alive, and be audited."""
    from types import SimpleNamespace

    from apps.reports import tasks

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        tasks.generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        token = ReportAccessToken.objects.get(report=report)
        ctx: Any = SimpleNamespace(access_token_id=token.id)
        tasks._revoke_unreleased_link(ctx, report.id, 1)
        token.refresh_from_db()
        assert token.revoked_at is None
        assert AuditLog.objects.filter(
            action="report.token_issued", entity_id=token.id
        ).exists()
        tasks._revoke_unreleased_link(ctx, report.id, 2)
        token.refresh_from_db()
        assert token.revoked_at is not None


def test_task_idempotent_rerun(tenant_a: Any, lab30_setup: dict[str, Any]) -> None:
    """A repeat run that finds the version row exits as success (no dup)."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        first = generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        second = generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
    assert first["status"] == "ok"
    assert second["status"] == "ok"
    assert second.get("deduplicated") is True
    with tenant_context(tenant_a):
        assert ReportVersion.objects.filter(report=report).count() == 1


def test_task_render_failure_leaves_no_version_row(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """T-34: forced render error -> no report_version row, report stays
    draft, failure visible (generation_status=failed)."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        with (
            patch(
                "apps.reports.tasks.render_report_pdf",
                side_effect=RuntimeError("boom"),
            ),
            pytest.raises(RuntimeError),
        ):
            generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert ReportVersion.objects.filter(report=report).count() == 0
        assert report.status == Report.Status.DRAFT
        assert report.current_version == 0
        assert report.generation_status == Report.GenerationStatus.FAILED
        assert report.generation_error is not None


def test_task_upload_failure_leaves_no_version_row(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Upload-then-insert: storage failure -> no version row written."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        with (
            patch(
                "apps.reports.storage.ReportStorage.save_pdf",
                side_effect=OSError("disk full"),
            ),
            pytest.raises(OSError),
        ):
            generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert ReportVersion.objects.filter(report=report).count() == 0
        assert report.generation_status == Report.GenerationStatus.FAILED


# ---------------------------------------------------------------------------
# Regenerate endpoint
# ---------------------------------------------------------------------------


def test_regenerate_happy_path(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """POST /reports/{id}/regenerate (O/M/P) -> 202, enqueued, audited.

    Task 8 (9 Dec 2026 audit): no result changed between v1 and this
    regenerate, so it must dedupe to the EXISTING version/status, not bump
    to "Amended v2" (the old, buggy "happy path" this test used to assert).
    See test_regenerate_after_real_amendment_creates_new_version below for
    the case where a result genuinely changed.
    """
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        report.refresh_from_db()
        assert report.current_version == 1
    with TestCase.captureOnCommitCallbacks(execute=True):
        resp = _regenerate(auth_headers, s["manager"], report.id)
    assert resp.status_code == 202
    body = resp.json()
    assert body["id"] == str(report.id)
    with tenant_context(tenant_a):
        report.refresh_from_db()
        # Unchanged: nothing in the results changed since v1.
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL
        actions = list(
            AuditLog.objects.filter(entity_id=report.id).values_list(
                "action", flat=True
            )
        )
        assert "report.regenerate_requested" in actions
        regen = AuditLog.objects.get(
            entity_id=report.id, action="report.regenerate_requested"
        )
        assert regen.after_jsonb is not None
        assert regen.after_jsonb.get("generated_by") == str(s["manager"].id)


def test_regenerate_task_dedupes_unchanged_but_bumps_on_real_change(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Direct generate_pdf_task calls (task 8, 9 Dec 2026 audit): calling it
    again for the next version with NO result change dedupes to v1/FINAL;
    once a result genuinely changed (auto_now bumps updated_at, as a real
    amendment approval would), the same call creates v2/AMENDED."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        report.refresh_from_db()
        assert report.current_version == 1

        # No result changed — regenerating must dedupe, not bump.
        generate_pdf_task(_schema(tenant_a), str(report.id), None, 2)
        report.refresh_from_db()
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL

        # Now a real change (auto_now bumps updated_at past v1's created_at).
        result = Result.objects.get(pk=s["result_a"].id)
        result.save(update_fields=["updated_at"])

        generate_pdf_task(_schema(tenant_a), str(report.id), None, 2)
        report.refresh_from_db()
        assert report.current_version == 2
        assert report.status == Report.Status.AMENDED


def test_enqueue_failure_resets_status_instead_of_stuck_running(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Task 9 (9 Dec 2026 audit): generation_status is claimed (-> RUNNING)
    and committed before the on_commit enqueue callback runs. If .delay()
    raises there (e.g. broker unreachable), nothing rolled the claim back —
    the report stayed RUNNING forever, forever blocking any retry. It must
    reset to FAILED instead."""
    from apps.reports.services import ReportService

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportService.ensure_report_for_sample(sample_id=s["sample"].id)

    with (
        patch(
            "apps.reports.tasks.generate_pdf_task.delay",
            side_effect=RuntimeError("broker unreachable"),
        ),
        TestCase.captureOnCommitCallbacks(execute=True),
        tenant_context(tenant_a),
    ):
        ReportService.enqueue_generation_for_sample(
            sample_id=s["sample"].id, actor=s["manager"]
        )

    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert report.generation_status == Report.GenerationStatus.FAILED
        assert report.generation_status != Report.GenerationStatus.RUNNING


def test_regenerate_roles(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Only O/M/P may regenerate; T/R get 403."""
    s = lab30_setup
    with tenant_context(tenant_a):
        report = ReportFactory(sample=s["sample"])
    for user in (s["owner"], s["manager"], s["pathologist"]):
        with TestCase.captureOnCommitCallbacks(execute=True):
            resp = _regenerate(auth_headers, user, report.id)
        assert resp.status_code == 202, user.role
    for user in (s["technician"], s["receptionist"]):
        resp = _regenerate(auth_headers, user, report.id)
        assert resp.status_code == 403, user.role


def test_regenerate_void_report_409(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Regenerating a void report -> 409 report_void."""
    s = lab30_setup
    with tenant_context(tenant_a):
        report = ReportFactory(sample=s["sample"], status=Report.Status.VOID)
    resp = _regenerate(auth_headers, s["manager"], report.id)
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "report_void"


def test_regenerate_while_running_409(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """T-34: regenerate while one is running -> 409
    generation_already_running."""
    s = lab30_setup
    with tenant_context(tenant_a):
        report = ReportFactory(
            sample=s["sample"],
            generation_status=Report.GenerationStatus.RUNNING,
        )
    resp = _regenerate(auth_headers, s["manager"], report.id)
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "generation_already_running"


def test_regenerate_after_failure_works(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """T-34: manual retry after fixing data -> version 1 generated."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        with (
            patch(
                "apps.reports.tasks.render_report_pdf",
                side_effect=RuntimeError("boom"),
            ),
            pytest.raises(RuntimeError),
        ):
            generate_pdf_task(_schema(tenant_a), str(report.id), None, 1)
        report.refresh_from_db()
        assert report.generation_status == Report.GenerationStatus.FAILED
    # Manual retry via the endpoint (data now fine).
    with TestCase.captureOnCommitCallbacks(execute=True):
        resp = _regenerate(auth_headers, s["manager"], report.id)
    assert resp.status_code == 202
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL
        assert report.generation_status == Report.GenerationStatus.IDLE


def test_regenerate_unknown_report_404(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    s = lab30_setup
    resp = _regenerate(auth_headers, s["manager"], uuid.uuid4())
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Amendment -> new version (RP-4)
# ---------------------------------------------------------------------------


def test_amendment_approval_enqueues_new_version(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Approving an amendment on a final report -> new version generated,
    report status -> amended."""
    s = lab30_setup
    # Ready the sample first (report v1 generated eagerly).
    with TestCase.captureOnCommitCallbacks(execute=True):
        assert (
            _approve(auth_headers, s["pathologist"], s["result_a"].id).status_code
            == 200
        )
        assert (
            _approve(auth_headers, s["pathologist2"], s["result_b"].id).status_code
            == 200
        )
    with tenant_context(tenant_a):
        report = Report.objects.get(sample=s["sample"])
        assert report.current_version == 1
        assert report.status == Report.Status.FINAL
    # Amend result_a (approved) -> new entered row; approve it.
    client = Client()
    amend_resp = client.post(
        f"/api/v1/results/{s['result_a'].id}/amend",
        data=json.dumps({"value": "5.6", "unit": "mmol/L", "reason": "recalibrated"}),
        content_type="application/json",
        headers=auth_headers(s["technician"]),
    )
    assert amend_resp.status_code == 201, amend_resp.content[:300]
    new_result_id = amend_resp.json()["id"]
    with TestCase.captureOnCommitCallbacks(execute=True):
        approve_resp = client.post(
            APPROVE_URL.format(result_id=new_result_id),
            data=json.dumps(
                {"decision": "approved", "note": "verified", "attestation": True}
            ),
            content_type="application/json",
            headers=auth_headers(s["pathologist2"]),
        )
    assert approve_resp.status_code == 200, approve_resp.content[:300]
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert report.current_version == 2
        assert report.status == Report.Status.AMENDED
        assert ReportVersion.objects.filter(report=report).count() == 2


# ---------------------------------------------------------------------------
# Audit: event flag + generated_by
# ---------------------------------------------------------------------------


def test_version_generated_event_flag(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Completion writes audit report.version_generated with the event flag."""
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        generate_pdf_task(_schema(tenant_a), str(report.id), str(s["manager"].id), 1)
        rows = list(
            AuditLog.objects.filter(
                entity_id=report.id, action="report.version_generated"
            )
        )
        assert len(rows) == 1
        assert rows[0].after_jsonb is not None
        assert rows[0].after_jsonb.get("event") == "report.version_generated"
        assert rows[0].after_jsonb.get("version") == 1


def test_pending_pdf_render_skips_when_sample_amended_to_in_process(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """If an amendment moves a READY sample back to in_process before
    generate_pdf_task runs, the task must skip instead of publishing a stale
    FINAL PDF."""
    from apps.reports.services import ReportService
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    assert _approve(auth_headers, s["pathologist"], s["result_a"].id).status_code == 200
    assert (
        _approve(auth_headers, s["pathologist2"], s["result_b"].id).status_code == 200
    )
    with tenant_context(tenant_a):
        report = ReportService.ensure_report_for_sample(sample_id=s["sample"].id)

    amend_resp = Client().post(
        f"/api/v1/results/{s['result_a'].id}/amend",
        data=json.dumps({"value": "5.9", "reason": "pending recalibration"}),
        content_type="application/json",
        headers=auth_headers(s["technician"]),
    )
    assert amend_resp.status_code == 201

    res = generate_pdf_task(_schema(tenant_a), str(report.id), str(s["manager"].id), 1)
    assert res["status"] == "skipped"
    assert res["reason"] == "sample_not_ready"
    with tenant_context(tenant_a):
        report.refresh_from_db()
        assert report.status == Report.Status.DRAFT
        assert ReportVersion.objects.filter(report=report).count() == 0


def test_staff_pdf_download_serves_and_409s_on_missing_file(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """GET /api/v1/reports/{id_or_accession}/pdf serves an existing PDF, and
    on a missing finalised file returns 409 pdf_missing WITHOUT re-rendering
    or rewriting it (task 6/8, 9 Dec 2026 audit). Previously a GET silently
    re-rendered a missing historical version's file from CURRENT data under
    its OLD immutable pdf_key — a GET must never write."""
    from apps.reports.storage import ReportStorage
    from apps.reports.tasks import generate_pdf_task

    s = lab30_setup
    with tenant_context(tenant_a):
        _ready_sample_for_task(s)
        report = ReportFactory(sample=s["sample"])
        generate_pdf_task(_schema(tenant_a), str(report.id), str(s["manager"].id), 1)
        version = ReportVersion.objects.get(report=report, version=1)
        pdf_key = version.pdf_key

    # Happy path via accession_id (including explicit Accept: application/pdf)
    resp = Client().get(
        f"/api/v1/reports/{s['sample'].accession_id}/pdf",
        HTTP_ACCEPT="application/pdf",
        headers=auth_headers(s["manager"]),
    )
    assert resp.status_code == 200
    assert resp["Content-Type"] == "application/pdf"
    assert f'filename="{s["sample"].accession_id}.pdf"' in resp["Content-Disposition"]
    assert b"%PDF-" in b"".join(resp.streaming_content)[:16]

    # Simulate missing file in storage (e.g. seeded DB row without PDF bytes)
    from django.core.files.storage import default_storage

    with tenant_context(tenant_a):
        default_storage.delete(pdf_key)
        assert not ReportStorage().pdf_exists(pdf_key)

    missing_resp = Client().get(
        f"/api/v1/reports/{report.id}/pdf",
        headers=auth_headers(s["manager"]),
    )
    assert missing_resp.status_code == 409
    assert missing_resp.json()["error"]["code"] == "pdf_missing"
    with tenant_context(tenant_a):
        # Never rewritten: the file stays absent and the version row/status
        # are untouched by the GET.
        assert not ReportStorage().pdf_exists(pdf_key)
        unchanged = ReportVersion.objects.get(report=report, version=1)
        assert unchanged.pdf_key == pdf_key


def test_staff_pdf_download_draft_not_ready_409_and_branch_404(
    tenant_a: Any, lab30_setup: dict[str, Any], auth_headers: Any
) -> None:
    """Draft report with unapproved results returns 409; other-branch staff gets 404."""
    s = lab30_setup
    with tenant_context(tenant_a):
        other_branch = BranchFactory(code="BR2", name="Other Branch")
        other_mgr = StaffUserFactory(
            role=Role.MANAGER, branch=other_branch, email="mgr2@labflow.app"
        )
        report = ReportFactory(sample=s["sample"])

    resp_409 = Client().get(
        f"/api/v1/reports/{report.id}/pdf",
        headers=auth_headers(s["manager"]),
    )
    assert resp_409.status_code == 409

    resp_404 = Client().get(
        f"/api/v1/reports/{report.id}/pdf",
        headers=auth_headers(other_mgr),
    )
    assert resp_404.status_code == 404


# ---------------------------------------------------------------------------
# Fix round 1 (owner verification): lifecycle timestamps + backdated ranges
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_amended_report_timestamps_come_from_lifecycle(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Item 1 regression: for an amended version the Verified leg = the
    ORIGINAL release approval, the Amended/verified fields = the amendment
    lifecycle time (report.finalised_at), and the banner's replaced-issued
    time = the superseded ReportVersion row. PDF generation time must never
    appear on the report face."""
    from datetime import datetime

    from django.db import connection

    from apps.reports.pdf.builder import build_report_context, fmt_dt
    from apps.reports.pdf.rendering import render_report_pdf
    from apps.results.models import Result, ResultApproval

    collected = datetime(2026, 12, 5, 4, 14, tzinfo=UTC)  # 09:14 PKT
    v1_release = datetime(2026, 12, 5, 9, 32, tzinfo=UTC)  # 14:32 PKT
    orig_verified = datetime(2026, 12, 5, 9, 28, tzinfo=UTC)  # 14:28
    amendment = datetime(2026, 12, 5, 13, 5, tzinfo=UTC)  # 18:05 PKT

    with tenant_context(tenant_a):
        d = lab30_setup
        sample, pathologist = d["sample"], d["pathologist"]
        from apps.samples.models import Sample

        Sample.objects.filter(pk=sample.pk).update(collected_at=collected)
        for res in (d["result_a"], d["result_b"]):
            Result.objects.filter(pk=res.pk).update(created_at=orig_verified)
            ap = ResultApproval.objects.create(
                result=res, pathologist=pathologist, decision="approved", note=""
            )
            ResultApproval.objects.filter(pk=ap.pk).update(created_at=orig_verified)
        report: Report = ReportFactory(  # type: ignore[assignment]
            sample=sample,
            status=Report.Status.FINAL,
            current_version=1,
            finalised_at=v1_release,
        )
        with connection.cursor() as cur:
            cur.execute(
                "INSERT INTO report_version (id, report_id, version, pdf_key, "
                "created_at) VALUES (gen_random_uuid(), %s, 1, %s, %s)",
                [str(report.pk), f"reports/{report.pk}/1.pdf", v1_release],
            )

        # Amend result_a (supersede mechanics mirror services.amend).
        old = d["result_a"]
        Result.objects.filter(pk=old.pk).update(status="withdrawn")
        corrected = Result.objects.create(
            sample=sample,
            test=old.test,
            value="999",
            unit="mg/dL",
            flag=None,
            status="approved",
            entered_by=pathologist,
            supersedes=old,
            amend_reason="re-run on fresh aliquot",
        )
        Result.objects.filter(pk=corrected.pk).update(created_at=amendment)
        ap2 = ResultApproval.objects.create(
            result=corrected, pathologist=pathologist, decision="approved", note=""
        )
        ResultApproval.objects.filter(pk=ap2.pk).update(created_at=amendment)
        report.status = Report.Status.AMENDED
        report.current_version = 2
        report.finalised_at = amendment
        report.save(update_fields=["status", "current_version", "finalised_at"])

        ctx = build_report_context(report, 2, finalised_at=amendment)

        # Reported/Amended + verifier = amendment lifecycle time.
        assert ctx.patient.reported == fmt_dt(amendment)
        assert ctx.patient.reported_label == "Amended"
        assert ctx.verifier is not None
        assert ctx.verifier.verified_at == fmt_dt(amendment)
        # Banner = superseded release time, not now.
        assert ctx.amended is not None
        assert ctx.amended.replaces_issued_at == fmt_dt(v1_release)
        # Verified leg = ORIGINAL approval time, and never after Amended.
        verified_legs = [t for (label, t) in ctx.timeline.legs if label == "Verified"]
        assert verified_legs == ["14:28"]
        assert fmt_dt(orig_verified) < fmt_dt(amendment)
        assert b"%PDF" in render_report_pdf(ctx)


@pytest.mark.django_db
def test_backdated_report_renders_release_time_ranges(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Item 3 regression: when no reference interval was effective at the
    (back-dated) collection date, the released report renders the interval
    that was in effect at its RELEASE date - never a blank column."""
    from datetime import date, datetime

    from apps.catalog.models import ReferenceRange
    from apps.reports.pdf.builder import build_report_context
    from apps.samples.models import Sample

    collected = datetime(2026, 11, 15, 4, 0, tzinfo=UTC)
    release = datetime(2026, 12, 5, 9, 0, tzinfo=UTC)

    with tenant_context(tenant_a):
        d = lab30_setup
        Sample.objects.filter(pk=d["sample"].pk).update(collected_at=collected)
        from apps.results.models import Result as _Result

        _Result.objects.filter(sample=d["sample"]).update(status="approved")
        ReferenceRange.objects.create(
            test=d["test_a"],
            sex="B",
            age_min_days=0,
            age_max_days=None,
            low="70.000",
            high="99.000",
            unit="mg/dL",
            effective_from=date(2026, 12, 1),
            effective_to=None,
        )
        report: Report = ReportFactory(  # type: ignore[assignment]
            sample=d["sample"],
            status=Report.Status.FINAL,
            current_version=1,
            finalised_at=release,
        )
        from apps.results.models import ResultApproval

        for res in (d["result_a"], d["result_b"]):
            ResultApproval.objects.create(
                result=res,
                pathologist=d["pathologist"],
                decision="approved",
                note="",
            )
        ctx = build_report_context(report, 1, finalised_at=release)

        glu_rows = [
            row
            for dept in ctx.departments
            for g in dept.groups
            for row in g.rows
            if row.test_name == d["test_a"].name
        ]
        assert glu_rows, "glucose row missing"
        assert glu_rows[0].reference == "70 – 99"


def test_report_does_not_name_the_referral_partner(
    tenant_a: Any, lab30_setup: dict[str, Any]
) -> None:
    """Doc 05 RM-8: Reception, Technician and Pathologist can open the PDF."""
    from apps.reports.pdf import render_report_html
    from apps.reports.pdf.builder import build_report_context
    from tests.factories.partners import ReferralPartnerFactory

    with tenant_context(tenant_a):
        _ready_sample_for_task(lab30_setup)
        sample = Sample.objects.get(pk=lab30_setup["sample"].id)
        partner: Any = ReferralPartnerFactory(name="Dr. Zubaida Partnername")
        sample.invoice.referral_partner = partner
        sample.invoice.save(update_fields=["referral_partner"])
        report: Any = ReportFactory(sample=sample)
        html = render_report_html(build_report_context(report, version=1))
    assert sample.accession_id in html
    assert "Partnername" not in html
    assert "Referred by" not in html
