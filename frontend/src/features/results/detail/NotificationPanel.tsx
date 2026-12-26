import { Trans, useTranslation } from "react-i18next";
import { PhoneCall } from "lucide-react";
import { CriticalNotificationForm } from "../CriticalNotificationForm";
import type {
  CriticalNotificationResponse,
  ResultDetailRecord,
} from "../types";
import desk from "../ui/desk.module.css";
import { formatStamp } from "../worklistFormat";
import styles from "../ResultDetailScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };

/** Who was told about a critical value, or the form to record it. */
export function NotificationPanel({
  detail,
  canNotify,
  onRecorded,
}: {
  detail: ResultDetailRecord;
  canNotify: boolean;
  onRecorded: (record: CriticalNotificationResponse) => void;
}): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const record = detail.critical_notification;

  return (
    <section
      className={[desk.card, desk.panel, styles.stack].join(" ")}
      aria-labelledby="notification-title"
    >
      <h2 id="notification-title" className={desk.panelTitle}>
        <PhoneCall className={desk.icon} aria-hidden="true" />
        {t("results:detail.critical_notification_title")}
      </h2>

      {record ? (
        <div className={styles.record}>
          <p className={styles.recordName}>
            <Trans
              i18nKey="results:detail.notified"
              values={{ name: record.notified_name }}
              components={BDI}
            />
          </p>
          <p>
            <Trans
              i18nKey="results:detail.notified_at"
              values={{ date: formatStamp(record.notified_at) }}
              components={BDI}
            />
          </p>
          <p>
            <Trans
              i18nKey="results:detail.read_back"
              values={{
                value: record.read_back
                  ? t("common:labels.yes")
                  : t("common:labels.no"),
              }}
              components={BDI}
            />
          </p>
        </div>
      ) : (
        <>
          <p className={styles.muted}>
            {t("results:detail.no_notification")}{" "}
            {t("results:detail.iso_compliance")}
          </p>
          {canNotify ? (
            <CriticalNotificationForm
              key={detail.id}
              resultId={detail.id}
              approvedAt={detail.approved_at}
              onRecorded={onRecorded}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
