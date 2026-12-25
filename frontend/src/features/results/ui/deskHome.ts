/** Where "back" leads from a result, for each role that can open one. */
export function deskHome(role: string | undefined): string {
  if (role === "technician") return "/worklist";
  if (role === "manager" || role === "reception") return "/exceptions";
  return "/results/approvals";
}
