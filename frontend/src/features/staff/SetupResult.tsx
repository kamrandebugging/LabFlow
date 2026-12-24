import type { ReactElement } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, Copy, Mail } from "lucide-react";

import { formatExpiry } from "./expiry";
import type { StaffIssueResponse } from "./types";
import styles from "./StaffScreen.module.css";

/**
 * What issuing a credential produced. A typed code is shown here once and held
 * nowhere else; a link is only ever reported as queued or failed.
 */
export function SetupResult({
  result,
  onDone,
}: {
  result: StaffIssueResponse;
  onDone: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [copied, setCopied] = useState(false);
  const { staff, enrollment_code: code } = result;
  const failed = result.delivery_status === "failed";
  const role = t(`common:role.${staff.role}`);
  const branch = staff.branch?.name ?? t("settings:staff.all_branches_chip");

  const copy = (value: string): void => {
    void navigator.clipboard?.writeText(value).then(() => setCopied(true));
  };

  return (
    <div className={styles.formStack} data-testid="setup-result">
      {code ? (
        <div className={styles.codeCard}>
          <p className={styles.codeCardLabel}>
            {t("settings:staff.add.code_title", { name: staff.display_name })}
          </p>
          <code dir="ltr" className={styles.setupCode}>
            {code}
          </code>
          <p className={styles.codeCardMeta}>
            {t("settings:staff.add.code_meta", { role, branch })}
          </p>
          <p className={styles.codeCardMeta}>
            {t("settings:staff.add.expires_at", {
              time: formatExpiry(result.expires_at),
            })}
          </p>
        </div>
      ) : failed ? null : (
        <div className={styles.codeCard} role="status">
          <Mail size={22} aria-hidden="true" />
          <p className={styles.codeCardLabel}>
            {t("settings:staff.add.link_queued")}
          </p>
          <p className={styles.codeCardEmail} dir="ltr">
            {staff.email}
          </p>
          <p className={styles.codeCardMeta}>
            {t("settings:staff.add.link_meta", {
              time: formatExpiry(result.expires_at),
            })}
          </p>
        </div>
      )}

      {(code || failed) && (
        <p className={styles.warnBox} role={failed ? "alert" : undefined}>
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {code
              ? t("settings:staff.add.code_warning", {
                  name: staff.display_name,
                })
              : t("settings:staff.add.link_failed", {
                  name: staff.display_name,
                })}
          </span>
        </p>
      )}
      {result.enrollment_locked && (
        <p className={styles.warnBox} role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{t("settings:staff.add.locked_warning")}</span>
        </p>
      )}

      <div className={styles.modalSplitActions}>
        {code ? (
          <button
            type="button"
            className={styles.neutralBtn}
            onClick={() => copy(code)}
          >
            {copied ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
            <span>
              {copied
                ? t("settings:staff.copied")
                : t("settings:staff.add.copy_code")}
            </span>
          </button>
        ) : (
          <span />
        )}
        <button type="button" onClick={onDone} className={styles.primaryBtn}>
          {t("settings:staff.add.done")}
        </button>
      </div>
    </div>
  );
}
