import type { FormEvent, ReactElement, RefObject } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { SetupResult } from "./SetupResult";
import { StaffModal } from "./StaffModal";
import { staffService } from "./staffService";
import type {
  EnrollmentDelivery,
  StaffIssueResponse,
  StaffListResponse,
  StaffRole,
} from "./types";
import styles from "./StaffScreen.module.css";

/** Card order of the design. The server cannot create a second Owner. */
const ROLE_CARDS: StaffRole[] = [
  "reception",
  "technician",
  "pathologist",
  "manager",
];
const NEEDS_TOTP: StaffRole[] = ["pathologist", "manager"];
const DELIVERIES: EnrollmentDelivery[] = ["code", "link"];

/** Branch first, then role, person and how they will set up. */
export function AddStaffModal({
  data,
  onClose,
  onCreated,
  triggerRef,
}: {
  data: StaffListResponse;
  onClose: () => void;
  onCreated: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [branchId, setBranchId] = useState("");
  const [role, setRole] = useState<StaffRole | "">("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [delivery, setDelivery] = useState<EnrollmentDelivery>("code");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StaffIssueResponse | null>(null);

  const enabled = new Set(data.enabled_roles.map((r) => r.role));
  const ready = Boolean(
    branchId && role && displayName.trim() && email.includes("@"),
  );

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!ready || !role || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await staffService.create({
        display_name: displayName.trim(),
        email: email.trim().toLowerCase(),
        role,
        // A Pathologist is tenant-wide; the server refuses a branch.
        branch_id: role === "pathologist" ? null : branchId,
        enrollment_delivery: delivery,
      });
      setResult(created);
      onCreated();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? messageForError(err, t)
          : t("settings:staff.error_create"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <StaffModal
      title={t("settings:staff.add.title")}
      subtitle={t("settings:staff.add.subtitle")}
      onClose={onClose}
      triggerRef={triggerRef}
      dismissOnBackdrop={!result}
    >
      {result ? (
        <SetupResult result={result} onDone={onClose} />
      ) : (
        <form onSubmit={(e) => void submit(e)} className={styles.formStack}>
          <div>
            <label htmlFor="add-branch" className={styles.fieldLabel}>
              {t("settings:staff.form_branch")}
            </label>
            <select
              id="add-branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className={styles.fieldSelect}
            >
              <option value="" disabled>
                {t("settings:staff.form_branch_placeholder")}
              </option>
              {data.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset className={styles.fieldset} disabled={!branchId}>
            <legend className={styles.fieldLabel}>
              {t("settings:staff.form_role")}
            </legend>
            <div className={styles.roleChoices}>
              {ROLE_CARDS.filter((key) => enabled.has(key)).map((key) => (
                <label key={key} className={styles.roleChoice}>
                  <input
                    type="radio"
                    name="add-role"
                    value={key}
                    checked={role === key}
                    onChange={() => setRole(key)}
                    aria-label={t(`common:role.${key}`)}
                  />
                  <span className={styles.roleChoiceHead}>
                    <span className={styles.roleChoiceName}>
                      {t(`common:role.${key}`)}
                    </span>
                    {NEEDS_TOTP.includes(key) && (
                      <span className={styles.totpPill}>
                        {t("settings:staff.add.totp_required")}
                      </span>
                    )}
                  </span>
                  <span className={styles.roleChoiceDesc}>
                    {t(`settings:staff.add.role_${key}`)}
                  </span>
                </label>
              ))}
            </div>
            {branchId && ROLE_CARDS.every((key) => !enabled.has(key)) && (
              <p className={styles.helpText} role="status">
                {t("settings:staff.add.no_roles_enabled")}
              </p>
            )}
            {!branchId && (
              <p className={styles.helpText}>
                {t("settings:staff.add.pick_branch_first")}
              </p>
            )}
            {role === "pathologist" && (
              <p className={styles.helpText}>
                {t("settings:staff.form_all_branches")}
              </p>
            )}
          </fieldset>

          <div className={styles.fieldPair}>
            <div>
              <label htmlFor="add-name" className={styles.fieldLabel}>
                {t("settings:staff.form_display_name")}
              </label>
              <input
                id="add-name"
                type="text"
                required
                maxLength={120}
                autoComplete="off"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t("settings:staff.form_display_placeholder")}
                className={styles.fieldInput}
              />
            </div>
            <div>
              <label htmlFor="add-email" className={styles.fieldLabel}>
                {t("settings:staff.form_email")}
              </label>
              <input
                id="add-email"
                type="email"
                required
                dir="ltr"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("settings:staff.form_email_placeholder")}
                className={styles.fieldInput}
              />
            </div>
          </div>

          <fieldset className={styles.fieldset}>
            <legend className={styles.fieldLabel}>
              {t("settings:staff.add.delivery_label")}
            </legend>
            <div className={styles.segmented}>
              {DELIVERIES.map((key) => (
                <label key={key} className={styles.segment}>
                  <input
                    type="radio"
                    name="add-delivery"
                    value={key}
                    checked={delivery === key}
                    onChange={() => setDelivery(key)}
                  />
                  <span>{t(`settings:staff.add.delivery_${key}`)}</span>
                </label>
              ))}
            </div>
            <p className={styles.helpText}>
              {t(`settings:staff.add.delivery_${delivery}_help`)}
            </p>
          </fieldset>

          {error && (
            <div className={styles.errorBox} role="alert">
              {error}
            </div>
          )}

          <div className={styles.modalSplitActions}>
            <button
              type="button"
              onClick={onClose}
              className={styles.neutralBtn}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={!ready || busy}
              className={styles.primaryBtn}
            >
              {busy
                ? t("settings:staff.add.creating")
                : t(`settings:staff.add.submit_${delivery}`)}
            </button>
          </div>
        </form>
      )}
    </StaffModal>
  );
}
