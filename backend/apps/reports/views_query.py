"""DRF views for Reports list/detail and Exceptions list (Doc 03 §5.6, §6.1, §6.7).

Endpoints:
- GET /api/v1/reports — staff list with cursor pagination and filters.
- GET /api/v1/reports/<uuid:report_id> — staff detail with versions, deliveries, tokens.
- GET /api/v1/exceptions — actionable exceptions derived from real model states.
"""

from __future__ import annotations

import uuid
from collections.abc import Mapping
from typing import Any, cast

from django.http import FileResponse
from rest_framework import permissions, status
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import StaffUser
from apps.reports.services import ReportError, ReportService
from apps.reports.services_query import (
    REPORT_READ_ROLES,
    ReportExceptionsService,
    ReportQueryError,
    ReportQueryService,
)
from apps.reports.storage import ReportStorage


def _problem_response(
    status_code: int,
    code: str,
    detail: str,
    title: str | None = None,
    errors: dict[str, Any] | None = None,
) -> Response:
    """Format RFC 9457 Problem+JSON error response (Doc 03 §6.1)."""
    if title is None:
        title = code.replace("_", " ").capitalize()
    problem_type = f"https://labflow.example/problems/{code.replace('_', '-')}"
    body: dict[str, Any] = {
        "type": problem_type,
        "title": title,
        "status": status_code,
        "detail": detail,
        "code": code,
        "error": {"code": code, "message": detail},
    }
    if errors is not None:
        body["errors"] = errors
        body["error"]["details"] = errors
    return Response(body, status=status_code, content_type="application/problem+json")


def _check_staff_role(user: StaffUser) -> Response | None:
    role = getattr(user, "role", None)
    if role is None or (
        role not in REPORT_READ_ROLES and str(role).lower() not in REPORT_READ_ROLES
    ):
        return _problem_response(
            status.HTTP_403_FORBIDDEN,
            "forbidden",
            "Only staff members are permitted to view clinical reports.",
        )
    return None


class ReportListView(APIView):
    """GET /api/v1/reports — cursor-paginated staff report list (Doc 03 §6.1, §6.7)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        params = request.query_params
        limit = 50
        raw_limit = params.get("limit")
        if raw_limit is not None:
            try:
                limit = int(raw_limit)
                if limit < 1 or limit > 100:
                    raise ValueError("Limit must be between 1 and 100.")
            except (ValueError, TypeError):
                return _problem_response(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "validation_error",
                    "Invalid limit parameter: must be an integer between 1 and 100.",
                )

        try:
            results, next_cursor = ReportQueryService.list_reports(
                actor=user,
                status=params.get("status"),
                branch_id=params.get("branch") or params.get("branch_id"),
                patient=params.get("patient") or params.get("q"),
                created_after=params.get("created_after") or params.get("from"),
                created_before=params.get("created_before") or params.get("to"),
                cursor=params.get("cursor"),
                limit=limit,
            )
        except ReportQueryError as exc:
            return _problem_response(
                exc.status_code, exc.code, exc.message, errors=exc.details
            )

        return Response(
            {"results": results, "next_cursor": next_cursor},
            status=status.HTTP_200_OK,
        )


def _resolve_report_uuid(report_id: Any) -> uuid.UUID | None:
    """Resolve either a report UUID or a sample accession_id to a Report UUID."""
    try:
        return uuid.UUID(str(report_id))
    except (ValueError, TypeError, AttributeError):
        from apps.reports.models import Report
        from apps.samples.models import Sample

        sample = (
            Sample.objects.filter(accession_id=str(report_id))
            .order_by("-created_at")
            .first()
        )
        if sample is not None:
            latest = (
                Report.objects.filter(sample=sample)
                .order_by("-current_version", "-created_at")
                .first()
            )
            if latest is not None:
                return latest.id
    return None


class ReportDetailView(APIView):
    """GET /api/v1/reports/<report-uuid-or-accession> — staff detail.

    G-25/G-34: the human-readable accession number (e.g. AHA20261201000001)
    is accepted so the app URL never needs to carry the raw UUID.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, report_id: Any) -> Response:
        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        r_uuid = _resolve_report_uuid(report_id)
        if r_uuid is None:
            return _problem_response(
                status.HTTP_404_NOT_FOUND,
                "report_not_found",
                "Report not found.",
            )

        try:
            detail = ReportQueryService.get_report_detail(report_id=r_uuid, actor=user)
        except ReportQueryError as exc:
            return _problem_response(
                exc.status_code, exc.code, exc.message, errors=exc.details
            )

        return Response(detail, status=status.HTTP_200_OK)


class _PdfPassThroughRenderer(BaseRenderer):
    """Allow ``Accept: application/pdf`` through DRF content negotiation."""

    media_type = "application/pdf"
    format = "pdf"
    charset = None
    render_style = "binary"

    def render(
        self,
        data: Any,
        accepted_media_type: str | None = None,
        renderer_context: Mapping[str, Any] | None = None,
    ) -> bytes:
        if isinstance(data, (bytes, bytearray)):
            return bytes(data)
        return JSONRenderer().render(data, "application/json", renderer_context)


class ReportPdfDownloadView(APIView):
    """GET /api/v1/reports/<report-uuid-or-accession>/pdf — staff direct PDF."""

    permission_classes = [permissions.IsAuthenticated]
    renderer_classes = [_PdfPassThroughRenderer, JSONRenderer]

    def get(self, request: Request, report_id: Any) -> Response | FileResponse:
        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        r_uuid = _resolve_report_uuid(report_id)
        if r_uuid is None:
            return _problem_response(
                status.HTTP_404_NOT_FOUND,
                "report_not_found",
                "Report not found.",
            )

        try:
            pdf_key, filename = ReportService.ensure_report_pdf(
                report_id=r_uuid, actor=user
            )
        except ReportError as exc:
            return _problem_response(
                exc.status_code,
                exc.error_code,
                str(exc) or exc.error_code,
                errors=exc.details if isinstance(exc.details, dict) else None,
            )

        file_response = FileResponse(
            ReportStorage().open_pdf(pdf_key),
            content_type="application/pdf",
            filename=filename,
            as_attachment=True,
        )
        file_response["Cache-Control"] = "no-store"
        return file_response


class ExceptionsListView(APIView):
    """GET /api/v1/exceptions — triage queue derived from real data."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        payload = ReportExceptionsService.get_exceptions(actor=user)
        return Response(payload, status=status.HTTP_200_OK)


class ReportsAnalyticsView(APIView):
    """GET /api/v1/reports/analytics — daily analytics for locked Reports screen."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        from apps.reports.analytics import compute_reports_analytics

        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        metric = str(request.query_params.get("metric") or "checks")
        period = str(request.query_params.get("period") or "14d")
        compare = str(request.query_params.get("compare", "true")).lower() != "false"
        payload = compute_reports_analytics(
            metric=metric, period=period, compare=compare
        )
        return Response(payload, status=status.HTTP_200_OK)


class ReportsAnalyticsCsvView(APIView):
    """GET /api/v1/reports/analytics.csv — CSV download of the day-by-day table."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Any:
        import csv
        import io

        from django.http import HttpResponse

        from apps.reports.analytics import compute_reports_analytics

        user = cast(StaffUser, request.user)
        denied = _check_staff_role(user)
        if denied is not None:
            return denied

        metric = str(request.query_params.get("metric") or "checks")
        period = str(request.query_params.get("period") or "14d")
        data = compute_reports_analytics(metric=metric, period=period, compare=False)

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Day", "Checks", "Passed", "Review", "Declined", "Median"])
        for row in data["by_day"]:
            passed = f"{row['passed_pct']}%" if row["passed_pct"] is not None else "—"
            med = row["median_label"] if row["median_seconds"] is not None else "—"
            writer.writerow(
                [
                    row["label"],
                    row["checks"],
                    passed,
                    row["review"],
                    row["declined"],
                    med,
                ]
            )

        resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
        resp["Content-Disposition"] = (
            'attachment; filename="labflow-reports-'
            f'{data["metric"]}-{data["period"]}.csv"'
        )
        return resp
