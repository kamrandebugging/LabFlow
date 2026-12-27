/**
 * Whose address this is. The server knows: a lab, the platform itself, or
 * nobody. The address text alone never becomes a lab name.
 */

export interface TenantContextInfo {
  id?: string;
  name: string;
  slug: string;
  city?: string;
}

export type AddressOwner =
  | { kind: "lab"; lab: TenantContextInfo }
  | { kind: "platform" }
  /** No lab has this address: a typing mistake, or a deleted lab. */
  | { kind: "nobody" }
  /** The server could not be asked. */
  | { kind: "unknown" };

let known: AddressOwner | null = null;
let asking: Promise<AddressOwner> | null = null;

async function ask(): Promise<AddressOwner> {
  try {
    const res = await fetch("/api/v1/auth/tenant");
    if (res.status === 404) return { kind: "nobody" };
    if (!res.ok) return { kind: "unknown" };
    const data = await res.json();
    if (data?.tenant) {
      const { id, name, slug, city } = data.tenant;
      return { kind: "lab", lab: { id, name, slug, city } };
    }
    if (data?.tenant === null) return { kind: "platform" };
  } catch {
    // Unreachable: the screens show their own error on the next request.
  }
  return { kind: "unknown" };
}

/** Asked once per page load; a failed question is asked again. */
export function fetchAddressOwner(): Promise<AddressOwner> {
  if (known) return Promise.resolve(known);
  asking ??= ask().then((owner) => {
    asking = null;
    if (owner.kind !== "unknown") known = owner;
    return owner;
  });
  return asking;
}

/** The lab of this address, once the server has said so. */
export function knownTenant(): TenantContextInfo | null {
  return known?.kind === "lab" ? known.lab : null;
}

export async function fetchTenantContext(): Promise<TenantContextInfo | null> {
  const owner = await fetchAddressOwner();
  return owner.kind === "lab" ? owner.lab : null;
}

/** Tests only: a browser asks again on every page load. */
export function forgetAddressOwner(): void {
  known = null;
  asking = null;
}
