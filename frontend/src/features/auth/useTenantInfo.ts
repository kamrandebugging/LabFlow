import { useEffect, useState } from "react";

import {
  fetchTenantContext,
  getSubdomainTenant,
  type TenantContextInfo,
} from "./tenantContext";

/** The lab this host belongs to: subdomain guess first, then the server. */
export function useTenantInfo(): TenantContextInfo | null {
  const [info, setInfo] = useState<TenantContextInfo | null>(() =>
    getSubdomainTenant(),
  );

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
