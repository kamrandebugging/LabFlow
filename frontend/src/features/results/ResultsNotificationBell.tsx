/**
 * ResultsNotificationBell — persistent record of the desk's alerts.
 *
 * Lives in the existing app header. It lists only what the loaded page data
 * already reported (critical results, TAT breaches, amendments, rejections),
 * newest first, and opens the matching result on click. Toasts are transient and
 * never remove bell entries; the bell is the durable log. No endpoint and no
 * polling: the list is republished by the screens whenever their data refreshes.
 */

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bell,
  BellOff,
  Clock,
  PencilLine,
  XCircle,
} from "lucide-react";
import {
  markAllNotificationsRead,
  markNotificationRead,
  useNotifications,
  useUnreadCount,
  type NotificationKind,
} from "./resultsNotifications";
import styles from "./ResultsNotifications.module.css";

const KIND_ICON: Record<NotificationKind, typeof Bell> = {
  critical: AlertTriangle,
  tat_breach: Clock,
  amendment: PencilLine,
  rejection: XCircle,
};

const KIND_CLASS: Record<NotificationKind, string> = {
  critical: styles.bellIconCritical ?? "",
  tat_breach: styles.bellIconTat ?? "",
  amendment: styles.bellIconAmend ?? "",
  rejection: styles.bellIconReject ?? "",
};

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function ResultsNotificationBell(): JSX.Element {
  const { t } = useTranslation("results");
  const navigate = useNavigate();
  const items = useNotifications();
  const unread = useUnreadCount();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  return (
    <div className={styles.bellWrap} ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unread > 0
            ? t("results:notify.button_unread_aria", { n: unread })
            : t("results:notify.button_aria")
        }
        title={t("results:notify.title")}
        className={styles.bellButton}
      >
        <Bell className={styles.bellIcon} aria-hidden="true" />
        {unread > 0 ? (
          /* The count is a number, never a bare coloured dot. */
          <span className={styles.bellCount}>
            <bdi dir="ltr">{unread > 9 ? "9+" : unread}</bdi>
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className={styles.bellPanel}
          role="dialog"
          aria-label={t("results:notify.title")}
        >
          <div className={styles.bellPanelHead}>
            <h2 className={styles.bellPanelTitle}>
              {t("results:notify.title")}
            </h2>
            {items.length > 0 ? (
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className={styles.bellClear}
              >
                {t("results:notify.mark_all")}
              </button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className={styles.bellEmpty}>
              <BellOff className={styles.bellEmptyIcon} aria-hidden="true" />
              <span>{t("results:notify.empty")}</span>
            </p>
          ) : (
            <ul className={styles.bellList}>
              {items.map((item) => {
                const Icon = KIND_ICON[item.kind];
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(item.id);
                        setOpen(false);
                        navigate(item.href);
                      }}
                      className={[
                        styles.bellItem,
                        item.kind === "critical" ? styles.bellItemUnread : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <Icon
                        className={[
                          styles.bellItemIcon,
                          KIND_CLASS[item.kind],
                        ].join(" ")}
                        aria-hidden="true"
                      />
                      <span className={styles.bellItemBody}>
                        <span className={styles.bellItemTitle}>
                          {t(`results:notify.kind.${item.kind}`)}
                        </span>
                        <span className={styles.bellItemDetail}>
                          {item.title} · {item.detail}
                        </span>
                      </span>
                      <span className={styles.bellItemTime}>
                        <bdi dir="ltr">{formatTime(item.at)}</bdi>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default ResultsNotificationBell;
