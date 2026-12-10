#!/bin/sh
# Shared by the api, worker and beat containers. Only the api role sets
# RUN_MIGRATIONS=1 so migrations are applied exactly once per deploy.
set -e

if [ "${RUN_MIGRATIONS:-0}" = "1" ]; then
    echo "Applying shared-schema migrations..."
    python manage.py migrate_schemas --shared --noinput
    # Task 15 (10 Dec 2026 audit): --shared alone never migrates a tenant's
    # own schema, so any tenant-app migration (e.g. apps/reports) silently
    # never applied on deploy. Every tenant schema needs the same migration.
    echo "Applying tenant-schema migrations..."
    python manage.py migrate_schemas --tenant --noinput
fi

exec "$@"
