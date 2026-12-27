"""Single source of truth for a tenant's commercial plan snapshot.

The Labs List (``/api/v1/platform/tenants``) and the Lab Detail screen
(``/api/v1/platform/tenants/<id>``) must always agree on plan name and price.
Both therefore read the same row: the lab's current subscription.
"""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from apps.core.models import Subscription
from apps.platform.access import current_subscriptions
from apps.platform.billing import monthly_income, price_for


def tenant_plan_snapshot(
    tenant_ids: list[uuid.UUID],
) -> dict[uuid.UUID, dict[str, Any] | None]:
    """Return ``{tenant_id: {name, price, billing_cycle, status, plan_id, …}}``.

    ``price`` is what the lab pays on its billing cycle and ``mrr`` what that is
    worth per month (0.00 for a one-time licence or a contract not running),
    both as 2dp PKR strings.
    A demo lab with no paid subscription is reported with the real plan price
    of its (trial) subscription plus ``is_demo``/``status`` so the UI can label
    it instead of printing PKR 0.00.
    """
    snapshots: dict[uuid.UUID, dict[str, Any] | None] = dict.fromkeys(tenant_ids)
    for sub in current_subscriptions().filter(tenant_id__in=tenant_ids):
        snapshots[sub.tenant_id] = {
            "subscription_id": str(sub.id),
            "plan_id": str(sub.plan.id),
            "name": sub.plan.name,
            "price": str(
                price_for(sub.plan, sub.billing_cycle).quantize(Decimal("0.01"))
            ),
            "billing_cycle": sub.billing_cycle,
            "mrr": str(monthly_income([sub])),
            "status": sub.status,
            "is_active_plan": sub.plan.is_active,
            "is_demo": sub.status != Subscription.Status.ACTIVE,
        }
    return snapshots
