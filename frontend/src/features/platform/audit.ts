import type { AuditEntry } from "./types";

/** Who did it, in words. LabFlow never shows an id in place of a person. */
export function auditActor(entry: AuditEntry): string {
  if (entry.actor_email) return entry.actor_email;
  if (entry.actor_id) return "Removed operator";
  return entry.action.startsWith("auth.")
    ? "Not signed in"
    : "LabFlow (automatic)";
}
