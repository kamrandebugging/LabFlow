import React, { useCallback, useEffect, useState } from "react";
import type { PatientSex } from "./types";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Check,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import styles from "./PatientForm.module.css";
import { patientService } from "./patientService";
import { VeylaDrawer } from "./VeylaDrawer";
import type { PatientDetail, PatientUpdateInput } from "./types";

interface PatientEditScreenProps {
  patientId: string;
  onBack?: () => void;
  onSuccess?: () => void;
  onCancel?: () => void;
  service?: typeof patientService;
  /**
   * "page" is the standalone edit route. "drawer" renders the same form in
   * the shared Veyla side drawer, over the patient list.
   */
  variant?: "page" | "drawer";
}

const FORM_ID = "patient-edit-form";

export const PatientEditScreen: React.FC<PatientEditScreenProps> = ({
  patientId,
  onSuccess,
  onCancel,
  service = patientService,
  variant = "page",
}) => {
  const { t } = useTranslation(["patients", "common"]);
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [sex, setSex] = useState<PatientSex>("M");
  const [dateOfBirth, setDateOfBirth] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVersionConflict, setIsVersionConflict] = useState(false);

  const loadPatient = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setIsVersionConflict(false);
    try {
      const data = await service.getPatient(patientId);
      setPatient(data);
      setName(data.name || "");
      setPhone(data.phone || "");
      setSex((data.sex as PatientSex) ?? "M");
      setDateOfBirth(data.date_of_birth ? data.date_of_birth.slice(0, 10) : "");
    } catch (err) {
      setError(
        err && typeof err === "object" && ("code" in err || "status" in err)
          ? messageForError(err, t)
          : t("patients:edit.errors.load"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [patientId, service, t]);

  useEffect(() => {
    void loadPatient();
  }, [loadPatient]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVersionConflict(false);
    setIsSaving(true);
    const payload: PatientUpdateInput = {
      name,
      phone,
      sex,
      date_of_birth: dateOfBirth || null,
    };
    try {
      await service.updatePatient(
        patientId,
        payload,
        patient?.version ?? patient?.updated_at,
      );
      onSuccess?.();
    } catch (err: unknown) {
      const code =
        err && typeof err === "object" && "code" in err
          ? (err as { code?: string }).code
          : undefined;
      const statusCode =
        err && typeof err === "object" && "status" in err
          ? (err as { status?: number }).status
          : undefined;
      if (code === "version_conflict" || statusCode === 409) {
        setIsVersionConflict(true);
        setError(t("patients:edit.errors.version_conflict"));
      } else {
        setError(
          err && typeof err === "object" && ("code" in err || "status" in err)
            ? messageForError(err, t)
            : t("patients:edit.errors.save"),
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className={styles.loading}>
        <Loader2 className={`${styles.recordIcon} ${styles.spin}`} />
        <span className={styles.loadingText}>{t("patients:edit.loading")}</span>
      </div>
    );
  }

  const errorAlert = error ? (
    <div role="alert" className={styles.alert}>
      <AlertCircle className={styles.alertIcon} />
      <span className={styles.alertText}>
        <span className={styles.alertHeadText}>
          {t("patients:edit.save_failed")}
        </span>
        <span className={styles.alertDetail}>{error}</span>
      </span>
      {isVersionConflict ? (
        <button
          type="button"
          onClick={() => void loadPatient()}
          className={styles.secondaryButton}
        >
          <RefreshCw className={styles.buttonIcon} aria-hidden="true" />
          <span>{t("patients:edit.reload")}</span>
        </button>
      ) : null}
    </div>
  ) : null;

  const fields = (
    <>
      <div className={styles.section}>
        <div className={styles.field}>
          <label htmlFor="editFullName" className={styles.label}>
            {t("patients:field_full_name")}{" "}
            <span className={styles.required}>*</span>
          </label>
          <input
            id="editFullName"
            name="name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={styles.input}
          />
        </div>

        <div className={styles.grid2}>
          <div className={styles.field}>
            <label htmlFor="editPhone" className={styles.label}>
              {t("patients:edit.field_phone")}{" "}
              <span className={styles.required}>*</span>
            </label>
            <input
              id="editPhone"
              name="phone"
              type="tel"
              // Task 22: this is the patient's phone, not the staff member's.
              autoComplete="off"
              dir="ltr"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={styles.input}
            />
          </div>

          <div className={styles.field}>
            <span className={styles.label}>
              {t("patients:edit.field_sex")}{" "}
              <span className={styles.required}>*</span>
            </span>
            <div
              role="radiogroup"
              aria-label={t("patients:edit.field_sex")}
              className={styles.radioTrack}
            >
              <label
                className={`${styles.radioOption} ${
                  sex === "M" ? styles.radioOptionSelected : ""
                }`}
              >
                <input
                  type="radio"
                  name="editSex"
                  value="M"
                  checked={sex === "M"}
                  onChange={() => setSex("M")}
                  className={styles.radioInput}
                />
                <span className={styles.radioDot} aria-hidden="true" />
                <span>{t("patients:sex.male")}</span>
              </label>
              <label
                className={`${styles.radioOption} ${
                  sex === "F" ? styles.radioOptionSelected : ""
                }`}
              >
                <input
                  type="radio"
                  name="editSex"
                  value="F"
                  checked={sex === "F"}
                  onChange={() => setSex("F")}
                  className={styles.radioInput}
                />
                <span className={styles.radioDot} aria-hidden="true" />
                <span>{t("patients:sex.female")}</span>
              </label>
              <label
                className={`${styles.radioOption} ${
                  sex === "O" ? styles.radioOptionSelected : ""
                }`}
              >
                <input
                  type="radio"
                  name="editSex"
                  value="O"
                  checked={sex === "O"}
                  onChange={() => setSex("O")}
                  className={styles.radioInput}
                />
                <span className={styles.radioDot} aria-hidden="true" />
                <span>{t("patients:sex.other")}</span>
              </label>
              <label
                className={`${styles.radioOption} ${
                  sex === "U" ? styles.radioOptionSelected : ""
                }`}
              >
                <input
                  type="radio"
                  name="editSex"
                  value="U"
                  checked={sex === "U"}
                  onChange={() => setSex("U")}
                  className={styles.radioInput}
                />
                <span className={styles.radioDot} aria-hidden="true" />
                <span>{t("patients:sex.unknown")}</span>
              </label>
            </div>
          </div>
        </div>

        <div className={styles.field}>
          <label htmlFor="editDob" className={styles.label}>
            {t("common:labels.dob")}
          </label>
          <input
            id="editDob"
            name="dateOfBirth"
            type="date"
            lang="en-GB"
            value={dateOfBirth}
            onChange={(e) => setDateOfBirth(e.target.value)}
            className={`${styles.input} ${styles.inputDate}`}
          />
        </div>
      </div>
    </>
  );

  const saveLabel = isSaving
    ? t("common:actions.saving")
    : t("patients:edit.save");

  /* -------------------------------------------------------------- drawer -- */

  if (variant === "drawer") {
    return (
      <VeylaDrawer
        open
        onClose={() => onCancel?.()}
        title={t("patients:edit.title")}
        header={
          <div className={styles.titleRow}>
            <h2 className={styles.title}>{t("patients:edit.title")}</h2>
            {patient?.mrn && (
              <span dir="ltr" className={styles.mrnBadge}>
                {patient.mrn}
              </span>
            )}
          </div>
        }
        footer={
          <>
            <button
              type="button"
              onClick={onCancel}
              className={styles.cancelButton}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="submit"
              form={FORM_ID}
              disabled={isSaving}
              className={styles.primaryButton}
            >
              {isSaving ? (
                <Loader2 className={`${styles.buttonIcon} ${styles.spin}`} />
              ) : (
                <Check className={styles.buttonIcon} />
              )}
              <span>{saveLabel}</span>
            </button>
          </>
        }
      >
        {errorAlert}
        <form id={FORM_ID} onSubmit={handleSubmit} className={styles.form}>
          {fields}
        </form>
      </VeylaDrawer>
    );
  }

  /* ---------------------------------------------------------------- page -- */

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        {/* Header */}
        <div>
          <nav
            aria-label={t("patients:breadcrumb_aria")}
            style={{ marginBottom: "2px" }}
          >
            <ol className={styles.breadcrumb}>
              <li>
                <button
                  type="button"
                  onClick={onCancel}
                  className={styles.breadcrumbLink}
                >
                  <ArrowLeft className={styles.crumbIcon} />
                  <span>{t("patients:edit.breadcrumb_record")}</span>
                </button>
              </li>
              <li className={styles.crumbSep}>/</li>
              <li className={styles.crumbCurrent}>
                {t("patients:edit_demographics")}
              </li>
            </ol>
          </nav>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{t("patients:edit.title")}</h1>
            {patient?.mrn && (
              <span dir="ltr" className={styles.mrnBadge}>
                {patient.mrn}
              </span>
            )}
          </div>
        </div>

        {errorAlert}

        {/* Form Card */}
        <div className={styles.card}>
          <form onSubmit={handleSubmit} className={styles.form}>
            {fields}

            <div className={styles.footer}>
              <button
                type="button"
                onClick={onCancel}
                className={styles.cancelButton}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className={styles.primaryButton}
              >
                {isSaving ? (
                  <Loader2 className={`${styles.buttonIcon} ${styles.spin}`} />
                ) : (
                  <Check className={styles.buttonIcon} />
                )}
                <span>{saveLabel}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
export default PatientEditScreen;
