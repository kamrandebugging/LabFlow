import { useEffect, useState } from "react";

import {
  fetchTenantContext,
  knownTenant,
  type TenantContextInfo,
} from "./tenantContext";

/** The lab this address belongs to, as the server says; null until it has. */
export function useTenantInfo(): TenantContextInfo | null {
  const [info, setInfo] = useState<TenantContextInfo | null>(knownTenant);

  useEffect(() => {
    let active = true;
    void fetchTenantContext().then((next) => {
      if (active && next) setInfo(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return info;
}
