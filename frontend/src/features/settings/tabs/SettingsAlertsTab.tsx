/**
 * Settings > Alerts (locked design 1.4) — exactly five toggles.
 *
 * Each flip saves immediately (no Save button) with the shared 4-second
 * toast. Storage scope: these live in the per-tenant settings registry, so
 * they are WORKSPACE alerts (the existing storage pattern is per-tenant —
 * kept, not changed silently; reported).
 *
 * "Source trouble" reads the same health state as Connected Services: the
 * row shows the real aggregate below the description.
 */

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { VeylaToggle } from "../../../components/ui/VeylaToggle";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../../results/resultsNotifications";
import { integrationsService } from "../../integrations/integrationsService";
import type { SettingsHub } from "../TenantSettingsScreen";
import styles from "../TenantSettingsScreen.module.css";

const QUEUE_THRESHOLD = 40; // fixed in this build — no threshold config exists

interface RowDef {
  key: string;
  titleKey: string;
  descKey: string;
}

export const SettingsAlertsTab: React.FC<{ hub: SettingsHub }> = ({ hub }) => {
  const { t } = useTranslation(["settings", "common"]);
  const { settings, canEdit } = hub;

  const rows: RowDef[] = [
    {
      key: "alert_queue_threshold",
      titleKey: "alerts.queue_title",
      descKey: "alerts.queue_desc",
    },
    {
      key: "alert_new_signin_places",
      titleKey: "alerts.signin_title",
      descKey: "alerts.signin_desc",
    },
    {
      key: "alert_source_trouble",
      titleKey: "alerts.source_title",
      descKey: "alerts.source_desc",
    },
    {
      key: "alert_morning_digest",
      titleKey: "alerts.digest_title",
      descKey: "alerts.digest_desc",
    },
    {
      key: "alert_critical_chime",
      titleKey: "alerts.chime_title",
      descKey: "alerts.chime_desc",
    },
  ];

  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [health, setHealth] = useState<{
    state: string;
    troubled: { service_key: string; status: string }[];
  } | null>(null);

  useEffect(() => {
    let alive = true;
    integrationsService
      .health()
      .then((h) => {
        if (alive) setHealth(h);
      })
      .catch(() => {
        if (alive) setHealth(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const flip = useCallback(
    async (key: string, next: boolean): Promise<void> => {
      setSavingKey(key);
      const ok = await hub.save({ [key]: next ? "true" : "false" });
      if (ok) {
        pushSuccessToast(t("settings:alerts.saved", { count: 1 }));
      } else {
        pushErrorToast(t("settings:alerts.save_failed"));
      }
      setSavingKey(null);
    },
    [hub, t],
  );

  const sourceStatus =
    health === null
      ? ""
      : health.state === "none"
        ? t("settings:alerts.source_none")
        : health.state === "on"
          ? t("settings:alerts.source_all_on")
          : health.state === "limited"
            ? t("settings:alerts.source_limited", {
                services: health.troubled
                  .filter((x) => x.status === "limited")
                  .map((x) => x.service_key)
                  .join(", "),
              })
            : t("settings:alerts.source_off", {
                services: health.troubled
                  .filter((x) => x.status === "off")
                  .map((x) => x.service_key)
                  .join(", "),
              });

  return (
    <section className={styles.card} data-testid="settings-alerts">
      <h2 className={styles.cardHeading}>{t("settings:alerts.title")}</h2>
      <p className={styles.cardSub}>{t("settings:alerts.subtitle")}</p>

      <div className={styles.toggleList}>
        {rows.map((row) => {
          const entry = settings?.[row.key];
          const value = entry ? Boolean(entry.value) : false;
          const isSource = row.key === "alert_source_trouble";
          return (
            <div className={styles.toggleRow} key={row.key}>
              <div>
                <p className={styles.toggleTitle}>
                  {row.key === "alert_queue_threshold"
                    ? t(`settings:${row.titleKey}`, {
                        threshold: QUEUE_THRESHOLD,
                      })
                    : t(`settings:${row.titleKey}`)}
                </p>
                <p className={styles.toggleDesc}>
                  {row.key === "alert_queue_threshold"
                    ? t(`settings:${row.descKey}`, {
                        threshold: QUEUE_THRESHOLD,
                      })
                    : t(`settings:${row.descKey}`)}
                </p>
                {isSource && sourceStatus ? (
                  <p className={`${styles.toggleDesc} ${styles.mutedNote}`}>
                    {sourceStatus}
                  </p>
                ) : null}
              </div>
              <VeylaToggle
                checked={value}
                disabled={!canEdit || savingKey === row.key}
                onChange={(next) => void flip(row.key, next)}
                label={t(`settings:${row.titleKey}`, {
                  threshold: QUEUE_THRESHOLD,
                })}
                testId={`alert-${row.key}`}
              />
            </div>
          );
        })}
      </div>

      {!canEdit ? (
        <p className={styles.mutedNote} style={{ marginTop: "1rem" }}>
          {t("settings:alerts.readonly_note")}
        </p>
      ) : null}
    </section>
  );
};
