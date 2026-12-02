/**
 * Readable URL identifiers (G-25). Mirrors the backend slugs exactly:
 * apps/partners/serializers.py::partner_slug and the settlement
 * `<partner-slug>-<YYYY-MM>` reference. UUIDs never appear in app URLs.
 */

import type { ReferralPartner, Settlement } from "../features/partners/types";

export function partnerSlug(name: string): string {
  const value = (name || "")
    .normalize("NFKD")
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\x7F]+/g, "")
    .toLowerCase();
  const hyphenated = value
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return hyphenated || "partner";
}

export function partnerRef(partner: Pick<ReferralPartner, "id" | "name" | "slug">): string {
  return partner.slug || partnerSlug(partner.name);
}

export function settlementRef(
  settlement: Pick<Settlement, "period">,
  partnerName: string,
): string {
  return `${partnerSlug(partnerName)}-${settlement.period}`;
}
