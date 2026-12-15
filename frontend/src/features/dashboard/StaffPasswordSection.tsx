import type { ReactElement } from "react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { staffService } from "../staff/staffService";
import { SetupResult } from "../staff/SetupResult";
import type { StaffIssueResponse, StaffRow } from "../staff/types";
import styles from "./StaffPasswordSection.module.css";

/**
 * Dashboard "Staff passwords" section (Owner and Manager).
 *
 * The server decides scope: the Owner sees every non-owner account, a Manager
 * only Receptionist/Technician rows. The reset endpoints re-check that scope
 * on every call, so hiding a button is never the enforcement.
 *
 * A one-time setup code is shown ONCE, here and nowhere else. The Owner
 * account is never listed: owner recovery is the Flow 1 support/platform path.
 */
export function StaffPasswordSection(): ReactElement {
  const { t } = useTranslation(["common", "settings"]);
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issued, setIssued] = useState<StaffIssueResponse | null>(null);

  const translateError = useCallback(
    (err: unknown, fallback: string): string =>
      err instanceof ApiError
        ? messageForError(err, (key, options) => t(`common:${key}`, options))
        : fallback,
    [t],
  );

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const response = await staffService.list({ limit: 50 });
      setRows(response.results.filter((row) => !row.is_owner));
      setError(null);
    } catch (err: unknown) {
      setError(translateError(err, "Could not load staff accounts."));
    } finally {
      setLoading(false);
    }
  }, [translateError]);

  useEffect(() => {
    void load();
  }, [load]);

  const issueSetupCode = async (row: StaffRow): Promise<void> => {
    if (
      !window.confirm(
        t("settings:staff.confirm_reset", { name: row.display_name }),
      )
    ) {
      return;
    }
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      const result = await staffService.resetPassword(row.id);
      setIssued(result);
      void load();
    } catch (err: unknown) {
      setError(translateError(err, t("settings:staff.issue_code_failed")));
    } finally {
      setBusyId(null);
    }
  };

  const resetTotp = async (row: StaffRow): Promise<void> => {
    if (
      !window.confirm(
        `Reset two-factor authentication for ${row.display_name}? They will be asked to enrol again (optional).`,
      )
    ) {
      return;
    }
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      await staffService.resetTotp(row.id);
      setNotice(`Two-factor authentication reset for ${row.display_name}.`);
      void load();
    } catch (err: unknown) {
      setError(
        translateError(err, "Could not reset two-factor authentication."),
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="staff-passwords-title">
      <div className={styles.header}>
        <div>
          <h2 id="staff-passwords-title" className={styles.title}>
            Staff passwords
          </h2>
          <p className={styles.subtitle}>
            {t("settings:staff.issue_code_help")}
          </p>
        </div>
      </div>

      {error && (
        <div className={styles.body}>
          <p role="alert" className={styles.alertError}>
            {error}
          </p>
        </div>
      )}

      {notice && (
        <div className={styles.body}>
          <p role="status" className={styles.alertSuccess}>
            {notice}
          </p>
        </div>
      )}

      {issued && (
        <div className={styles.body}>
          <SetupResult result={issued} onDone={() => setIssued(null)} />
        </div>
      )}

      <div className={styles.body}>
        {loading ? (
          <div className={styles.skeleton} />
        ) : rows.length === 0 ? (
          <p className={styles.empty}>
            No staff accounts available for password resets.
          </p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.th}>Staff member</th>
                  <th className={styles.th}>Role</th>
                  <th className={styles.th}>2FA</th>
                  <th className={`${styles.th} ${styles.thActions}`}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={styles.row}>
                    <td className={styles.td}>
                      <p className={styles.name}>{row.display_name}</p>
                      <p className={styles.email} dir="ltr">
                        {row.email}
                      </p>
                    </td>
                    <td className={styles.td}>
                      <span className={styles.badge}>{row.role}</span>
                    </td>
                    <td className={styles.td}>
                      {row.totp_status === "enabled" ? "Enabled" : "Off"}
                    </td>
                    <td className={styles.tdActions}>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void issueSetupCode(row)}
                          className={styles.primary}
                        >
                          {busyId === row.id
                            ? "Working…"
                            : t("settings:staff.issue_code")}
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void resetTotp(row)}
                          className={styles.secondary}
                        >
                          Reset 2FA
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
