import type { ReactElement } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreHorizontal } from "lucide-react";

import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { initialsFrom } from "../../lib/initials";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { formatExpiry } from "./expiry";
import { staffService } from "./staffService";
import type { PendingEnrollment, StaffRow } from "./types";
import styles from "./StaffScreen.module.css";

type PendingStatus = "pending" | "expired" | "locked" | "failed";
const FILTERS = ["all", "pending", "expired"] as const;
const COLUMNS = [
  "person",
  "branch",
  "role",
  "how",
  "status",
  "expires",
] as const;

function statusOf(row: PendingEnrollment): PendingStatus {
  if (row.locked) return "locked";
  if (row.expired) return "expired";
  if (row.delivery_status === "failed") return "failed";
  return "pending";
}

/**
 * Setup codes and links that are still open. The server returns only live or
 * expired ones, and has no resend: reissue goes through Reset password.
 */
export function PendingEnrollments({
  rows,
  members,
  canRevoke,
  onChanged,
}: {
  rows: PendingEnrollment[];
  members: StaffRow[];
  canRevoke: (row: StaffRow) => boolean;
  onChanged: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [target, setTarget] = useState<StaffRow | null>(null);
  const [busy, setBusy] = useState(false);

  const byId = new Map(members.map((member) => [member.id, member]));
  const count = (key: (typeof FILTERS)[number]): number =>
    key === "all"
      ? rows.length
      : rows.filter((row) => statusOf(row) === key).length;
  const visible = rows.filter(
    (row) => filter === "all" || statusOf(row) === filter,
  );

  const revoke = async (): Promise<void> => {
    if (!target) return;
    setBusy(true);
    try {
      await staffService.revokeEnrollment(target.id);
      pushSuccessToast(
        t("settings:staff.pending.revoked", { name: target.display_name }),
      );
      setTarget(null);
      onChanged();
    } catch (err) {
      pushErrorToast(
        err instanceof ApiError
          ? messageForError(err.code, t)
          : t("common:errors.generic"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div
          className={styles.filterPills}
          role="group"
          aria-label={t("settings:staff.pending.filter_aria")}
        >
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              className={`${styles.filterPill} ${
                filter === key ? styles.filterPillActive : ""
              }`}
              onClick={() => setFilter(key)}
            >
              {t(`settings:staff.pending.filter_${key}`)}{" "}
              <bdi dir="ltr">{count(key)}</bdi>
            </button>
          ))}
        </div>
        <p className={styles.helpText}>{t("settings:staff.pending.rules")}</p>
      </div>

      {visible.length === 0 ? (
        <section className={styles.emptyCard}>
          <p className={styles.emptyBody}>
            {t("settings:staff.pending.empty")}
          </p>
        </section>
      ) : (
        <div className={styles.pendingCard}>
          <table className={styles.pendingTable}>
            <thead>
              <tr>
                {COLUMNS.map((key) => (
                  <th key={key} scope="col">
                    {t(`settings:staff.pending.col_${key}`)}
                  </th>
                ))}
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const member = byId.get(row.staff_user_id);
                const status = statusOf(row);
                const name = member?.display_name ?? "—";
                return (
                  <tr key={row.staff_user_id}>
                    <td>
                      <div className={styles.pendingPerson}>
                        <span className={styles.avatar} aria-hidden="true">
                          {initialsFrom(name)}
                        </span>
                        <span>
                          <span className={styles.pendingName}>{name}</span>
                          <bdi dir="ltr" className={styles.personEmail}>
                            {member?.email}
                          </bdi>
                        </span>
                      </div>
                    </td>
                    <td data-label={t("settings:staff.pending.col_branch")}>
                      {member?.branch?.name ??
                        t("settings:staff.all_branches_chip")}
                    </td>
                    <td data-label={t("settings:staff.pending.col_role")}>
                      {member ? t(`common:role.${member.role}`) : "—"}
                    </td>
                    <td data-label={t("settings:staff.pending.col_how")}>
                      {t(`settings:staff.add.delivery_${row.kind}`)}
                    </td>
                    <td data-label={t("settings:staff.pending.col_status")}>
                      <span className={styles.statusPill} data-status={status}>
                        {t(`settings:staff.pending.status_${status}`)}
                      </span>
                    </td>
                    <td data-label={t("settings:staff.pending.col_expires")}>
                      <bdi dir="ltr">{formatExpiry(row.expires_at)}</bdi>
                    </td>
                    <td className={styles.pendingActions}>
                      {member && canRevoke(member) && (
                        <div
                          className={styles.menuWrap}
                          onBlur={(e) => {
                            const next = e.relatedTarget as Node | null;
                            if (!e.currentTarget.contains(next)) {
                              setMenuId(null);
                            }
                          }}
                        >
                          <button
                            type="button"
                            className={styles.menuBtn}
                            aria-label={t("settings:staff.menu_aria", { name })}
                            aria-expanded={menuId === row.staff_user_id}
                            onClick={() =>
                              setMenuId((open) =>
                                open === row.staff_user_id
                                  ? null
                                  : row.staff_user_id,
                              )
                            }
                          >
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>
                          {menuId === row.staff_user_id && (
                            <div className={styles.menuDropdown} role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className={`${styles.menuItem} ${styles.menuItemDanger}`}
                                onClick={() => {
                                  setMenuId(null);
                                  setTarget(member);
                                }}
                              >
                                {t("settings:staff.pending.revoke")}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {target && (
        <ControlsConfirmModal
          isOpen={true}
          closeAriaLabel={t("common:actions.close")}
          title={t("settings:staff.pending.revoke_title")}
          body={t("settings:staff.pending.revoke_body", {
            name: target.display_name,
          })}
          confirmLabel={t("settings:staff.pending.revoke")}
          cancelLabel={t("common:actions.cancel")}
          busy={busy}
          onCancel={() => setTarget(null)}
          onConfirm={() => void revoke()}
        />
      )}
    </>
  );
}
