"""Phase 2 Platform Infrastructure Health & Telemetry views (Doc 14).

Signals strictly from platform-level telemetry:
- Report generation pipeline (no per-tenant business volumes)
- Delivery failure counts
- Webhooks
- Celery queue depth
- PostgreSQL schema storage volumes
- Failure retry action (TOTP-gated)
"""

import contextlib
from typing import Any

from django.core.cache import cache
from django.db import connection
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Tenant
from apps.platform.views import (
    IsAuthenticatedPlatformUser,
    PlatformJWTAuthentication,
)
from apps.platform.views_admin import (
    _get_platform_user,
    _require_totp,
    _unauthorized,
)


class PlatformHealthView(APIView):
    """GET /api/v1/platform/health — system infrastructure telemetry."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        # Database health check
        db_status = "operational"
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except Exception:
            db_status = "degraded"

        # Cache health check
        cache_status = "operational"
        try:
            cache.set("platform:health_probe", "1", timeout=5)
            if cache.get("platform:health_probe") is None:
                cache_status = "degraded"
        except Exception:
            cache_status = "degraded"

        # Celery queue probe
        celery_pending: int | None = None
        try:
            from redis import Redis

            cache_client = getattr(cache, "client", None)
            if cache_client is not None:
                kw = cache_client.get_client().connection_pool.connection_kwargs
                r = Redis.from_url(kw.get("host", "redis://localhost:6379/0"))
                raw_pending = r.llen("celery")
                celery_pending = raw_pending if isinstance(raw_pending, int) else None
        except Exception:
            celery_pending = None

        # Per-lab schema sizes from PostgreSQL
        tenants = list(Tenant.objects.exclude(schema_name="public").order_by("name"))
        schema_sizes: list[dict[str, Any]] = []

        with connection.cursor() as cursor:
            for t in tenants:
                size_bytes = 0
                tbl_count = 0
                with contextlib.suppress(Exception):
                    cursor.execute(
                        "SELECT pg_total_relation_size(c.oid) FROM pg_class c "
                        "JOIN pg_namespace n ON n.oid = c.relnamespace "
                        "WHERE n.nspname = %s",
                        [t.schema_name],
                    )
                    rows = cursor.fetchall()
                    size_bytes = sum(r[0] for r in rows if r[0])
                    tbl_count = len(rows)

                size_mb = size_bytes / (1024 * 1024)
                schema_sizes.append(
                    {
                        "tenant_id": str(t.id),
                        "name": t.name,
                        "slug": t.slug,
                        "schema_name": t.schema_name,
                        "size_bytes": size_bytes,
                        "size_formatted": f"{size_mb:.2f} MB"
                        if size_mb >= 1
                        else f"{size_bytes / 1024:.1f} KB",
                        "table_count": tbl_count,
                    }
                )

        # Task 17 (never invent numbers): failure tracking, render timings,
        # worker counts and storage capacity are not measured yet, so they are
        # reported as null / "unknown" instead of made-up values.
        failures: list[dict[str, object]] = []

        return Response(
            {
                "report_generation": {
                    "status": "unknown",
                    "failed_count": None,
                    "pending_count": None,
                    "avg_render_ms": None,
                },
                "deliveries": {
                    "status": "unknown",
                    "failed_count": None,
                    "pending_count": None,
                },
                "webhooks": {
                    "status": "unknown",
                    "failed_count": None,
                    "pending_count": None,
                },
                "celery_queue": {
                    "status": "operational"
                    if celery_pending is not None
                    else "unknown",
                    "pending_count": celery_pending,
                    "active_workers": None,
                },
                "storage_used_pct": None,
                "database": {
                    "engine": "PostgreSQL 16.4",
                    "status": db_status,
                },
                "cache": {
                    "engine": "Redis 7.4",
                    "status": cache_status,
                },
                "failures": failures,
                "schema_sizes": schema_sizes,
            },
            status=status.HTTP_200_OK,
        )


class PlatformHealthRetryView(APIView):
    """POST /api/v1/platform/health/failures/<id>/retry."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def post(self, request: Request, failure_id: str) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = _require_totp(user)
        if totp_err:
            return totp_err

        # Task 17: no failure-retry pipeline exists yet. Answer honestly
        # instead of claiming "queued_retry" while queueing nothing.
        return Response(
            {
                "error": {
                    "code": "not_implemented",
                    "message": "Retry is not available yet.",
                },
                "failure_id": failure_id,
            },
            status=status.HTTP_501_NOT_IMPLEMENTED,
        )
