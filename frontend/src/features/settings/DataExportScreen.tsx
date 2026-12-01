import React, { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  Download,
  FileDown,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { ControlsHeaderBand } from "../controls/ControlsPrimitives";
import { settingsService } from "./settingsService";
import type { DataExport } from "./types";
import styles from "./DataExportScreen.module.css";

export const DataExportScreen: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [activeExport, setActiveExport] = useState<DataExport | null>(null);
  const [isRequesting, setIsRequesting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const cleanupPolling = (): void => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupPolling();
    };
  }, []);

  const startPolling = (exportId: string): void => {
    cleanupPolling();

    pollIntervalRef.current = setInterval(async () => {
      try {
        const statusData = await settingsService.getExportStatus(exportId);
        setActiveExport(statusData);

        if (statusData.status === "complete" || statusData.status === "ready") {
          cleanupPolling();
          pushSuccessToast(t("settings:exports.generated"));
        } else if (statusData.status === "failed") {
          cleanupPolling();
          setErrorMsg(t("settings:exports.failed_poll"));
        }
      } catch (err: unknown) {
        cleanupPolling();
        setErrorMsg(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      }
    }, 2000);
  };

  const handleRequestExport = async (): Promise<void> => {
    if (!isOwner) return;

    setIsRequesting(true);
    setErrorMsg(null);
    cleanupPolling();

    try {
      const result = await settingsService.requestExport();
      const initialExport: DataExport = {
        id: result.export_id,
        status: "pending",
        requested_at: new Date().toISOString(),
        completed_at: null,
      };
      setActiveExport(initialExport);
      startPolling(result.export_id);
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsRequesting(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("settings:exports.title")}
        subtitle={t("settings:exports.subtitle")}
        summary={t("settings:exports.owner_only")}
        actions={
          <span className={styles.badgePill}>
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t("settings:exports.archive_badge")}</span>
          </span>
        }
      />

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <div>
            <strong>{t("settings:exports.error_title")}</strong>
            <div>{errorMsg}</div>
          </div>
        </div>
      )}

      <div className={styles.guaranteeCard}>
        <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
        <div>
          <p className={styles.guaranteeTitle}>
            {t("settings:exports.guarantee_title")}
          </p>
          <p className={styles.guaranteeBody}>
            <Trans
              i18nKey="settings:exports.guarantee_body"
              components={{ code: <code /> }}
            />
          </p>
          <p className={styles.guaranteeBody}>
            <Trans
              i18nKey="settings:exports.secrets_body"
              components={{ bdi: <bdi dir="ltr" /> }}
            />
          </p>
        </div>
      </div>

      <section className={styles.mainCard}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>
              {t("settings:exports.request_title")}
            </h2>
            <p className={styles.cardSubtitle}>
              {t("settings:exports.request_desc")}
            </p>
          </div>
          <span className={styles.ownerChip}>
            {t("settings:exports.owner_only")}
          </span>
        </div>

        <div>
          <p className={styles.scopeLabel}>
            {t("settings:exports.scope_title")}
          </p>
          <div className={styles.scopeGrid}>
            <div className={styles.scopeItem}>
              <strong>{t("settings:exports.scope_patients")}</strong>
              <span>{t("settings:exports.scope_patients_desc")}</span>
            </div>
            <div className={styles.scopeItem}>
              <strong>{t("settings:exports.scope_samples")}</strong>
              <span>{t("settings:exports.scope_samples_desc")}</span>
            </div>
            <div className={styles.scopeItem}>
              <strong>{t("settings:exports.scope_reports")}</strong>
              <span>{t("settings:exports.scope_reports_desc")}</span>
            </div>
          </div>
        </div>

        <div className={styles.readOnlyNotice}>
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t("settings:exports.read_only_note")}</span>
        </div>

        {isOwner ? (
          <div className={styles.actionRow}>
            <span className={styles.cardSubtitle}>
              {t("settings:exports.links_note")}
            </span>
            <button
              type="button"
              onClick={() => void handleRequestExport()}
              disabled={isRequesting || activeExport?.status === "pending"}
              className={styles.primaryBtn}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>
                {isRequesting
                  ? t("settings:exports.initiating")
                  : activeExport?.status === "pending"
                    ? t("settings:exports.generating")
                    : t("settings:exports.request")}
              </span>
            </button>
          </div>
        ) : (
          <div className={styles.readOnlyNotice}>
            {t("settings:exports.not_owner")}
          </div>
        )}
      </section>

      {activeExport && (
        <section className={styles.mainCard}>
          <div className={styles.statusHeader}>
            <h3 className={styles.cardTitle}>
              {t("settings:exports.status_title")}
            </h3>

            {activeExport.status === "pending" && (
              <span className={`${styles.statusPill} ${styles.tonePending}`}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{t("settings:exports.processing")}</span>
              </span>
            )}

            {(activeExport.status === "complete" ||
              activeExport.status === "ready") && (
              <span className={`${styles.statusPill} ${styles.toneReady}`}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{t("settings:exports.ready")}</span>
              </span>
            )}

            {activeExport.status === "failed" && (
              <span className={`${styles.statusPill} ${styles.toneFailed}`}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{t("settings:exports.failed")}</span>
              </span>
            )}
          </div>

          <p className={styles.cardSubtitle}>
            <strong>{t("settings:exports.requested")}</strong>{" "}
            <bdi dir="ltr">
              {new Date(activeExport.requested_at).toLocaleString("en-GB")}
            </bdi>
          </p>

          {activeExport.status === "pending" && (
            <div>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} />
              </div>
              <p className={styles.cardSubtitle}>
                {t("settings:exports.compiling")}
              </p>
            </div>
          )}

          {(activeExport.status === "complete" ||
            activeExport.status === "ready") && (
            <div>
              <p className={styles.cardTitle}>
                {t("settings:exports.verified")}
              </p>
              <a
                href={
                  activeExport.download_url ||
                  `/api/v1/exports/${activeExport.id}/download`
                }
                download
                className={styles.primaryBtn}
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:exports.download")}</span>
              </a>
            </div>
          )}

          {activeExport.status === "failed" && (
            <p className={styles.errorCard}>
              {t("settings:exports.error_details")}{" "}
              {t("settings:exports.failed_generic")}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
export default DataExportScreen;
