/**
 * Help > Guides content (locked design 2.2).
 *
 * Text lives in help.json (EN + UR) and renders through t(); this file is
 * only the index: which question exists, which topic group it belongs to,
 * and which roles may see it ("roles": [] = every role).
 *
 * HARD RULE: every guide describes a flow that exists in THIS repo (each
 * one was verified against the backend on 2026-12-01). There are deliberately
 * NO guides for bulk decisions, undo-after-delivery, or any feature that
 * does not exist — those were skipped and reported.
 */

export type GuideRole =
  "owner" | "manager" | "reception" | "technician" | "pathologist";

export interface GuideEntry {
  /** Stable id; also the i18n key suffix: guides.<id>.q / .a */
  id: string;
  /** Topic group key suffix: guides.groups.<group> */
  group: string;
  /** Empty array = shown to every role. */
  roles: GuideRole[];
}

export const GUIDE_GROUPS = [
  "results",
  "samples",
  "billing",
  "reports",
  "manage",
  "account",
] as const;

export const GUIDES: GuideEntry[] = [
  // ---- Every role -------------------------------------------------------
  { id: "needs_review", group: "results", roles: [] },
  { id: "undo_decision", group: "results", roles: [] },
  { id: "language_dark", group: "account", roles: [] },
  { id: "forgot_password", group: "account", roles: [] },

  // ---- Receptionist -----------------------------------------------------
  {
    id: "register_patient",
    group: "billing",
    roles: ["reception", "manager", "owner"],
  },
  {
    id: "invoice_payment",
    group: "billing",
    roles: ["reception", "manager", "owner"],
  },
  {
    id: "refund_vs_credit_note",
    group: "billing",
    roles: ["reception", "manager", "owner"],
  },
  {
    id: "print_report",
    group: "reports",
    roles: ["reception", "manager", "owner"],
  },
  {
    id: "whatsapp_report",
    group: "reports",
    roles: ["reception", "manager", "owner"],
  },

  // ---- Technician -------------------------------------------------------
  {
    id: "collect_sample",
    group: "samples",
    roles: ["technician", "reception", "manager", "owner"],
  },
  {
    id: "what_is_worklist",
    group: "samples",
    roles: ["technician", "pathologist", "manager", "owner"],
  },
  {
    id: "enter_result",
    group: "results",
    roles: ["technician", "pathologist", "owner"],
  },
  {
    id: "recollect",
    group: "samples",
    roles: ["technician", "reception", "manager", "owner"],
  },
  {
    id: "sample_transfer",
    group: "samples",
    roles: ["technician", "reception", "manager", "owner"],
  },
  {
    id: "barcode_label",
    group: "samples",
    roles: ["technician", "reception", "manager", "owner"],
  },

  // ---- Pathologist ------------------------------------------------------
  { id: "approve_reject", group: "results", roles: ["pathologist", "owner"] },
  {
    id: "rejection_note",
    group: "results",
    roles: ["pathologist", "owner", "manager"],
  },
  {
    id: "amend_result",
    group: "results",
    roles: ["pathologist", "technician", "owner"],
  },
  {
    id: "critical_value",
    group: "results",
    roles: ["pathologist", "manager", "owner"],
  },
  {
    id: "missing_range",
    group: "results",
    roles: ["pathologist", "technician", "owner"],
  },

  // ---- Owner / Manager --------------------------------------------------
  { id: "day_close", group: "manage", roles: ["owner", "manager"] },
  { id: "settlements", group: "manage", roles: ["owner", "manager"] },
  { id: "staff_roles", group: "manage", roles: ["owner", "manager"] },
  { id: "price_range", group: "manage", roles: ["owner", "manager"] },
];

export function visibleGuides(
  role: GuideRole | string | undefined,
): GuideEntry[] {
  if (!role) return GUIDES.filter((g) => g.roles.length === 0);
  return GUIDES.filter(
    (g) => g.roles.length === 0 || g.roles.includes(role as GuideRole),
  );
}

/** Contact-us topics by role (locked design 2.3). The dropdown offers only
 * topics relevant to the logged-in role; the backend stores the machine code. */
export const TOPICS_BY_ROLE: Record<string, string[]> = {
  reception: ["billing", "patients", "reports"],
  technician: ["samples", "results"],
  pathologist: ["approvals", "ranges"],
  manager: ["settlements", "staff", "day_close"],
  owner: ["settlements", "staff", "day_close"],
};
export const TOPICS_ALL = ["login"];

export function topicsForRole(role: string | undefined): string[] {
  const own = role ? (TOPICS_BY_ROLE[role] ?? []) : [];
  return [...own, ...TOPICS_ALL];
}
