/**
 * Settings > Data (locked design 1.6).
 *
 * Row 1: Export — the REAL `POST /api/v1/exports` job + 2-second polling of
 * `GET /api/v1/exports/<id>` exactly as the previous Data Export screen did
 * (contents and polling unchanged). The copy describes what the endpoint
 * actually produces (per-table CSV bundle + report PDFs, signed link); the
 * locked "All 46 checks" line is Veyla demo copy and there is no endpoint
 * that exports only results, so the honest description wins per hard rule 1.
 *
 * Row 2 (Reset demo data): the repo has NO reset endpoint and no demo-reset
 * surface — per the locked rule the row is hidden everywhere and reported,
 * never built as a delete that could hit a real lab.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { useAuthStore } from "../../auth/authStore";
import { messageForError } from "../../../lib/errors";
import { settingsService } from "../settingsService";
import type { SettingsHub } from "../TenantSettingsScreen";
import type { DataExport } from "../types";
import styles from "../TenantSettingsScreen.module.css";

type UiStatus = "idle" | "pending" | "processing" | "ready" | "failed";

function mapStatus(raw: string): UiStatus {
  const s = raw.toLowerCase();
  if (s === "complete" || s === "ready" || s === "done") return "ready";
  if (s === "failed") return "failed";
  if (s === "running" || s === "processing" || s === "generating")
    return "processing";
  return "pending";
}

export const SettingsDataTab: React.FC<{ hub?: SettingsHub }> = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [activeExport, setActiveExport] = useState<DataExport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<boolean>(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanupPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => cleanupPolling, [cleanupPolling]);

  const startPolling = useCallback(
    (id: string) => {
      cleanupPolling();
      pollRef.current = setInterval(async () => {
        try {
          const status = await settingsService.getExportStatus(id);
          setActiveExport(status);
          const ui = mapStatus(status.status);
          if (ui === "ready" || ui === "failed") {
            cleanupPolling();
            if (ui === "ready") {
              setErrorMsg(null);
            } else {
              setErrorMsg(
                status.error_message ?? t("settings:exports.failed_poll"),
              );
            }
          }
        } catch (err: unknown) {
          cleanupPolling();
          setErrorMsg(
            messageForError(err, (key, options) => t(`common:${key}`, options)),
          );
        }
      }, 2000);
    },
    [cleanupPolling, t],
  );

  const handleExport = async (): Promise<void> => {
    if (!isOwner || requesting) return;
    setRequesting(true);
    setErrorMsg(null);
    try {
      const res = await settingsService.requestExport();
      setActiveExport({
        id: res.export_id,
        status: res.status as DataExport["status"],
        requested_at: new Date().toISOString(),
        completed_at: null,
        download_url: null,
        error_message: null,
      });
      startPolling(res.export_id);
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setRequesting(false);
    }
  };

  const ui = activeExport ? mapStatus(activeExport.status) : "idle";

  return (
    <section className={styles.card} data-testid="settings-data">
      <h2 className={styles.cardHeading}>{t("settings:data.title")}</h2>
      <p className={styles.cardSub}>{t("settings:data.subtitle")}</p>

      <div className={`${styles.toggleRow} ${styles.dataRow}`}>
        <div>
          <p className={styles.toggleTitle}>
            {t("settings:data.export_title")}
          </p>
          <p className={styles.toggleDesc}>{t("settings:data.export_desc")}</p>
          {ui !== "idle" ? (
            <p className={styles.fieldHelp} style={{ marginTop: "0.5rem" }}>
              <span
                className={
                  ui === "ready"
                    ? `${styles.statusPill} ${styles.statusPillTeal}`
                    : ui === "failed"
                      ? `${styles.statusPill} ${styles.statusPillDanger}`
                      : `${styles.statusPill} ${styles.statusPillAmber}`
                }
              >
                {t(`settings:data.status_${ui}`)}
              </span>
            </p>
          ) : null}
          {(ui === "pending" || ui === "processing") && (
            <div
              className={styles.progressTrack}
              style={{ marginTop: "0.625rem", maxWidth: "20rem" }}
              role="progressbar"
              aria-label={t("settings:data.status_processing")}
            >
              <div className={styles.progressFill} style={{ width: "60%" }} />
            </div>
          )}
          {errorMsg ? (
            <p className={styles.fieldError} role="alert">
              {errorMsg}
            </p>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: "0.625rem", alignItems: "center" }}>
          {ui === "ready" && activeExport?.download_url ? (
            <a
              href={activeExport.download_url}
              className={styles.btnNeutral}
              style={{ textDecoration: "none" }}
              download
            >
              <Download size={15} aria-hidden="true" />
              {t("settings:data.download")}
            </a>
          ) : null}
          <button
            type="button"
            className={styles.btnNeutral}
            onClick={() => void handleExport()}
            disabled={
              !isOwner || requesting || ui === "pending" || ui === "processing"
            }
          >
            <Download size={15} aria-hidden="true" />
            {t("settings:data.export")}
          </button>
        </div>
      </div>

      {!isOwner ? (
        <p className={styles.mutedNote}>{t("settings:data.owner_only")}</p>
      ) : null}

      {/* Row 2 — Reset demo data — is intentionally absent: no reset
          endpoint exists in this repo, so per the locked rule the row is
          hidden everywhere (never a button that deletes real data). */}
    </section>
  );
};
