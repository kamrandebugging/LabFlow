/**
 * Tenant resolution service for multi-tenant portal branding.
 * Resolves tenant details from active host/subdomain and backend auth tenant endpoint.
 */

export interface TenantContextInfo {
  id?: string;
  name: string;
  slug: string;
  city?: string;
}

export function getSubdomainTenant(): TenantContextInfo | null {
  if (typeof window === "undefined" || !window.location) return null;
  const host = window.location.hostname;
  const parts = host.split(".");
  const firstPart = parts[0];
  // Must be a subdomain (e.g. randex.localhost or demo-isb.localhost)
  if (
    parts.length >= 2 &&
    firstPart &&
    firstPart !== "localhost" &&
    firstPart !== "127" &&
    firstPart !== "platform" &&
    firstPart !== "admin" &&
    firstPart !== "www"
  ) {
    const slug = firstPart.toLowerCase();
    // Known seed tenants fast resolution
    if (slug === "randex") {
      return {
        name: "Randex",
        slug: "randex",
        city: "",
      };
    }
    if (slug === "demo-isb") {
      return {
        name: "Capital Diagnostic Centre",
        slug: "demo-isb",
        city: "Islamabad",
      };
    }
    if (slug === "demo-lhr") {
      return {
        name: "Punjab Clinical Labs",
        slug: "demo-lhr",
        city: "Lahore",
      };
    }
    const derivedName = slug
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return {
      name: derivedName,
      slug,
    };
  }
  return null;
}

export async function fetchTenantContext(): Promise<TenantContextInfo | null> {
  try {
    const res = await fetch("/api/v1/auth/tenant");
    if (res.ok) {
      const data = await res.json();
      if (data?.tenant) {
        return {
          id: data.tenant.id,
          name: data.tenant.name,
          slug: data.tenant.slug,
          city: data.tenant.city,
        };
      }
    }
  } catch {
    // If backend endpoint is unavailable, fall back to subdomain resolver
  }
  return getSubdomainTenant();
}
