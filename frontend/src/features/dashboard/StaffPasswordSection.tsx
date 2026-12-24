import type { ReactElement } from "react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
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
  const [pending, setPending] = useState<{
    action: "reset" | "totp";
    row: StaffRow;
  } | null>(null);
  const closePending = useCallback(() => setPending(null), []);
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
      setError(translateError(err, t("settings:staff.error_load")));
    } finally {
      setLoading(false);
    }
  }, [translateError, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const issueSetupCode = async (row: StaffRow): Promise<void> => {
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
    setBusyId(row.id);
    setError(null);
    setNotice(null);
    try {
      await staffService.resetTotp(row.id);
      setNotice(t("settings:staff.notice_reset_totp"));
      void load();
    } catch (err: unknown) {
      setError(translateError(err, t("settings:staff.error_reset_totp")));
    } finally {
      setBusyId(null);
    }
  };

  const confirmPending = (): void => {
    if (!pending) return;
    setPending(null);
    void (pending.action === "reset"
      ? issueSetupCode(pending.row)
      : resetTotp(pending.row));
  };

  return (
    <section className={styles.section} aria-labelledby="staff-passwords-title">
      <div className={styles.header}>
        <div>
          <h2 id="staff-passwords-title" className={styles.title}>
            {t("settings:staff.passwords_title")}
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
          <p className={styles.empty}>{t("settings:staff.passwords_empty")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" className={styles.th}>
                    {t("settings:staff.col_member")}
                  </th>
                  <th scope="col" className={styles.th}>
                    {t("settings:staff.col_role")}
                  </th>
                  <th scope="col" className={styles.th}>
                    {t("settings:staff.col_2fa")}
                  </th>
                  <th className={`${styles.th} ${styles.thActions}`}>
                    {t("settings:staff.col_actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={styles.row}>
                    <td className={styles.td}>
                      <p className={styles.name}>{row.display_name}</p>
                      {row.email !== row.display_name ? (
                        <p className={styles.email} dir="ltr">
                          {row.email}
                        </p>
                      ) : null}
                    </td>
                    <td className={styles.td}>
                      <span className={styles.badge}>
                        {t(`role.${row.role}`)}
                      </span>
                    </td>
                    <td className={styles.td}>
                      {row.totp_status === "enabled"
                        ? t("settings:staff.totp_enabled")
                        : t("settings:staff.totp_disabled")}
                    </td>
                    <td className={styles.tdActions}>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => setPending({ action: "reset", row })}
                          className={styles.primary}
                        >
                          {busyId === row.id
                            ? t("settings:staff.working")
                            : t("settings:staff.issue_code")}
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => setPending({ action: "totp", row })}
                          className={styles.secondary}
                        >
                          {t("settings:staff.reset_totp")}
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
      <ControlsConfirmModal
        isOpen={pending !== null}
        title={
          pending?.action === "totp"
            ? t("settings:staff.reset_totp")
            : t("settings:staff.issue_code")
        }
        body={t(
          pending?.action === "totp"
            ? "settings:staff.confirm_reset_totp"
            : "settings:staff.confirm_reset",
          { name: pending?.row.display_name ?? "" },
        )}
        confirmLabel={
          pending?.action === "totp"
            ? t("settings:staff.reset_totp")
            : t("settings:staff.issue_code")
        }
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={false}
        onConfirm={confirmPending}
        onCancel={closePending}
      />
    </section>
  );
}
