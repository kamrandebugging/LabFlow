const LABELS: Readonly<Record<string, string>> = {
  super_admin: "Super admin",
  admin: "Admin",
  support: "Support",
};

/** What an operator is, as the server has it. */
export function operatorRoleLabel(role: string | null | undefined): string {
  return role ? (LABELS[role] ?? role) : "";
}
