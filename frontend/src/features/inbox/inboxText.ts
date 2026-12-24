import { useTranslation } from "react-i18next";

import type { Duration } from "./inboxTime";
import type { Conversation } from "./types";

export const cx = (...names: Array<string | false | null | undefined>) =>
  names.filter(Boolean).join(" ");

/** The best name we really have. Never an invented one. */
export function useConversationName(): (row: Conversation) => string {
  const { t } = useTranslation("inbox");
  return (row) =>
    row.patient_name ||
    row.profile_name ||
    (row.number ? formatNumber(row.number) : t("list.hidden_number"));
}

/** 923001234567 -> +92 300 1234567 */
export function formatNumber(number: string): string {
  const local = /^92(\d{3})(\d{7})$/.exec(number);
  return local ? `+92 ${local[1]} ${local[2]}` : `+${number}`;
}

export function useDurationText(): (value: Duration) => string {
  const { t } = useTranslation("inbox");
  return ({ unit, count }) => t(`time.${unit}`, { count });
}
