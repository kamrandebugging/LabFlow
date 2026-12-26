import { useQuery } from "@tanstack/react-query";

import { apiRequest } from "../../lib/apiClient";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../auth/authStore";

export type LabFeature =
  | "referral_partners"
  | "settlements"
  | "advanced_analytics"
  | "automated_whatsapp";

export interface LabStatus {
  features: Record<LabFeature, boolean>;
  maintenance: boolean;
  read_only: boolean;
  /** What an overdue lab owes LabFlow. Sent to the Owner only. */
  payment_due: {
    amount: string;
    due_date: string | null;
    read_only_from: string;
  } | null;
}

const POLL_MS = 60_000;

/**
 * What LabFlow allows this lab right now. The shell keeps it fresh (`poll`);
 * every other screen only reads the shell's copy. The server enforces all of
 * it: this decides what is shown.
 */
export function useLabStatus(poll = false): LabStatus | undefined {
  const userId = useAuthStore((state) => state.user?.id);
  const { data } = useQuery(
    {
      queryKey: ["lab-status", userId],
      queryFn: ({ signal }) => apiRequest<LabStatus>("/lab-status", { signal }),
      enabled: poll && Boolean(userId),
      refetchInterval: POLL_MS,
      refetchOnWindowFocus: true,
    },
    queryClient,
  );
  return data;
}

/** On until the server says off, so a slow answer never hides a feature. */
export function useFeature(feature: LabFeature): boolean {
  return useLabStatus()?.features?.[feature] !== false;
}

const FEATURE_BY_PATH: ReadonlyArray<[string, LabFeature]> = [
  ["/partners", "referral_partners"],
  ["/settlements", "settlements"],
  ["/inbox", "automated_whatsapp"],
];

/** The feature a page belongs to, if that feature is switched off. */
export function switchedOffFeature(
  pathname: string,
  status: LabStatus | undefined,
): LabFeature | null {
  const match = FEATURE_BY_PATH.find(
    ([path]) => pathname === path || pathname.startsWith(`${path}/`),
  );
  return match && status?.features?.[match[1]] === false ? match[1] : null;
}
