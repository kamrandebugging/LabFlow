"""Migration executor that leaves deleted labs alone.

A deleted lab keeps its registry row but has no schema. django-tenants would
stop on it, and every deploy after the first real deletion would fail.
"""

from typing import Any

from django_tenants.migration_executors import get_executor as _get_executor


def get_executor(codename: str | None = None) -> type[Any]:
    """Settings hook ``GET_EXECUTOR_FUNCTION`` of django-tenants."""
    base: type[Any] = _get_executor(codename)

    class LiveLabsExecutor(base):
        def run_migrations(self, tenants: Any = None) -> None:
            from apps.core.models import Tenant

            names = list(tenants or [])
            # The public schema migrates first; before that there is no table.
            if names != [self.PUBLIC_SCHEMA_NAME]:
                deleted = set(
                    Tenant.objects.filter(status=Tenant.Status.DELETED).values_list(
                        "schema_name", flat=True
                    )
                )
                names = [name for name in names if name not in deleted]
            super().run_migrations(tenants=names)

    return LiveLabsExecutor
