/**
 * ResultsNotificationBell: the top bar's view of the triage queue.
 *
 * Open exceptions come from the shared feed the Exceptions page reads, so the
 * number on the bell is always the number on that page. Below them sit the
 * desk alerts the results screens raised this session (critical results, TAT
 * breaches, amendments, rejections); those never change the number.
 */

import { useEffect, useRef, useState, type FocusEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import {
  TriageBadge,
  TriageBellItem,
  TriageEmpty,
  TriageError,
  TriageSkeleton,
  TriageTube,
  WaitChip,
  type TriageTone,
} from "../../components/ui/triage";
import control from "../../components/ui/triage/control.module.css";
import { messageForError } from "../../lib/errors";
import { canAccessPath } from "../auth/access";
import { useAuthStore } from "../auth/authStore";
import { KIND, inTriageOrder, worstTone } from "../reports/exceptionModel";
import {
  refreshExceptions,
  useExceptionsFeed,
} from "../reports/exceptionsFeed";
import { describeException } from "../reports/exceptionView";
import {
  markAllNotificationsRead,
  markNotificationRead,
  useNotifications,
  useReadIds,
  type NotificationKind,
} from "./resultsNotifications";
import desk from "./ui/desk.module.css";
import { minutesSince, useNow } from "./ui/wait";
import styles from "./ResultsNotifications.module.css";

const DESK_TONE: Record<NotificationKind, TriageTone> = {
  critical: "critical",
  tat_breach: "delay",
  amendment: "done",
  rejection: "failure",
};

/** How many exceptions the panel lists before it hands over to the page. */
const PANEL_LIMIT = 5;

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function BellPanel({ onClose }: { onClose: () => void }): JSX.Element {
  const { t } = useTranslation(["results", "reports", "common"]);
  const { t: tReports } = useTranslation(["reports", "common"]);
  const { data, status, error } = useExceptionsFeed();
  const alerts = useNotifications();
  const readIds = useReadIds();
  const role = useAuthStore((state) => state.user?.role);
  const now = useNow();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
    void refreshExceptions();
  }, []);

  const exceptions = inTriageOrder(data?.results ?? []);
  /* A result can be on both lists; the exception is the current fact. */
  const resultIds = new Set(
    exceptions.map((item) => `critical:${String(item.details.result_id)}`),
  );
  const deskAlerts = alerts.filter((item) => !resultIds.has(item.id));
  const total = data?.counts.total ?? 0;
  const retry = (): void => void refreshExceptions();

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      className={styles.bellPanel}
      role="dialog"
      aria-label={t("results:notify.title")}
    >
      <div className={styles.bellPanelHead}>
        <h2 className={styles.bellPanelTitle}>{t("results:notify.title")}</h2>
      </div>

      <div className={styles.bellScroll}>
        {!data ? (
          status === "error" ? (
            <TriageError
              message={messageForError(error, (key) => t(`common:${key}`))}
              onRetry={retry}
            />
          ) : (
            <TriageSkeleton rows={3} />
          )
        ) : (
          <>
            {status === "error" ? (
              <p role="alert" className={styles.bellStale}>
                {t("results:notify.stale")}
                <button
                  type="button"
                  onClick={retry}
                  className={styles.bellClear}
                >
                  {t("common:actions.retry")}
                </button>
              </p>
            ) : null}
            {total > 0 ? (
              <section aria-labelledby="bell-exceptions">
                <div className={styles.bellSectionHead}>
                  <h3 id="bell-exceptions" className={styles.bellSectionTitle}>
                    {t("results:notify.exceptions_section")}
                  </h3>
                </div>
                <ul className={styles.bellList}>
                  {exceptions.slice(0, PANEL_LIMIT).map((item) => {
                    const view = describeException(item, tReports);
                    const minutes = minutesSince(item.created_at, now);
                    return (
                      <TriageBellItem
                        key={item.id}
                        tone={KIND[item.kind].tone}
                        minutes={minutes}
                        title={view.title}
                        subject={view.subject}
                        end={<WaitChip minutes={minutes} />}
                        to={
                          item.kind !== "integration_off" ||
                          canAccessPath(role, view.href)
                            ? view.href
                            : undefined
                        }
                        onOpen={onClose}
                      />
                    );
                  })}
                </ul>
              </section>
            ) : deskAlerts.length === 0 ? (
              <TriageEmpty
                title={t("results:notify.empty_title")}
                body={t("results:notify.empty")}
              />
            ) : null}
          </>
        )}

        {deskAlerts.length > 0 ? (
          <section aria-labelledby="bell-desk">
            <div className={styles.bellSectionHead}>
              <h3 id="bell-desk" className={styles.bellSectionTitle}>
                {t("results:notify.desk_section")}
              </h3>
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className={styles.bellClear}
              >
                {t("results:notify.mark_all")}
              </button>
            </div>
            <ul className={styles.bellList}>
              {deskAlerts.map((item) => (
                <TriageBellItem
                  key={item.id}
                  tone={DESK_TONE[item.kind]}
                  title={t(`results:notify.kind.${item.kind}`)}
                  subject={
                    <>
                      <bdi>{item.title}</bdi> · <bdi>{item.detail}</bdi>
                    </>
                  }
                  end={
                    <span className={styles.bellItemTime}>
                      <bdi dir="ltr">{formatTime(item.at)}</bdi>
                      {readIds.has(item.id) ? null : (
                        <span className={styles.bellNew}>
                          {t("results:notify.new")}
                        </span>
                      )}
                    </span>
                  }
                  to={item.href}
                  onOpen={() => {
                    markNotificationRead(item.id);
                    onClose();
                  }}
                />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {total > 0 ? (
        <div className={styles.bellFoot}>
          <Link
            to="/exceptions"
            onClick={onClose}
            className={[desk.primary, control.control].join(" ")}
          >
            {t("results:notify.open_all")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function ResultsNotificationBell(): JSX.Element {
  const { t } = useTranslation("results");
  const { data } = useExceptionsFeed();
  const alerts = useNotifications();
  const readIds = useReadIds();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const total = data?.counts.total ?? 0;
  const unread = alerts.filter((item) => !readIds.has(item.id)).length;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: MouseEvent): void => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  /* Tabbing out of the panel closes it, so it never covers the focused page. */
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;
    if (next && !event.currentTarget.contains(next)) setOpen(false);
  };

  const label =
    total > 0
      ? t("results:notify.button_count_aria", { count: total })
      : unread > 0
        ? t("results:notify.button_unread_aria", { n: unread })
        : t("results:notify.button_aria");

  return (
    <div className={styles.bellWrap} ref={wrapRef} onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        className={styles.bellButton}
      >
        <Bell className={styles.bellIcon} aria-hidden="true" />
        {data && total > 0 ? (
          <TriageBadge
            count={total}
            tone={worstTone(data.counts)}
            label={label}
            className={styles.bellCount}
          />
        ) : unread > 0 ? (
          /* Desk alerts only: a tube without a number, because the number
             always means open exceptions. */
          <TriageTube tone="delay" size="sm" className={styles.bellCount} />
        ) : null}
      </button>
      {open ? <BellPanel onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

export default ResultsNotificationBell;
