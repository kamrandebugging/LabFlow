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

from celery import current_app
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

#: Every queue the worker consumes (docker-compose.yml).
_QUEUES = ("celery", "notifications", "maintenance")


def _queued_tasks() -> int | None:
    """Tasks waiting in every worker queue; None when the broker cannot say."""
    try:
        from redis import Redis

        broker = Redis.from_url(
            current_app.conf.broker_url, socket_connect_timeout=2, socket_timeout=2
        )
        lengths = [broker.llen(name) for name in _QUEUES]
    except Exception:
        return None
    return sum(n for n in lengths if isinstance(n, int))


def _redis_version() -> str:
    try:
        info = cache._cache.get_client().info("server")  # type: ignore[attr-defined]
        return f"Redis {info['redis_version']}"
    except Exception:
        return "Redis"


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
        db_engine = "PostgreSQL"
        try:
            with connection.cursor() as cursor:
                cursor.execute("SHOW server_version")
                row = cursor.fetchone()
                if row:
                    db_engine = f"PostgreSQL {str(row[0]).split()[0]}"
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

        celery_pending = _queued_tasks()

        # Per-lab schema sizes from PostgreSQL
        tenants = list(Tenant.labs().order_by("name"))
        schema_sizes: list[dict[str, Any]] = []

        with connection.cursor() as cursor:
            for t in tenants:
                size_bytes = 0
                tbl_count = 0
                with contextlib.suppress(Exception):
                    cursor.execute(
                        # Tables only: the size of a table includes its indexes.
                        "SELECT COALESCE(SUM(pg_total_relation_size(c.oid)), 0), "
                        "COUNT(*) FROM pg_class c "
                        "JOIN pg_namespace n ON n.oid = c.relnamespace "
                        "WHERE n.nspname = %s AND c.relkind = 'r'",
                        [t.schema_name],
                    )
                    size_bytes, tbl_count = (int(v) for v in cursor.fetchone())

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
                    "engine": db_engine,
                    "status": db_status,
                },
                "cache": {
                    "engine": _redis_version(),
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
