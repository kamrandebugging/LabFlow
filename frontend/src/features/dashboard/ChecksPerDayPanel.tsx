import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { FadeValue } from "../../components/ui/FadeValue";
import { ChecksWaffle, type WaffleDay } from "./ChecksWaffle";
import { DashboardLink, Panel, ReadState } from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { isTodayInPkt } from "./dashboardService";
import { fetchSampleDayBuckets } from "./sampleDayBuckets";

const RANGES = [7, 14, 30] as const;

function DaySummary({ day }: { day: WaffleDay }): JSX.Element {
  const { t } = useTranslation("common");
  const rows = [
    ["passed", day.ready],
    ["review", day.review],
    ["declined", day.declined],
  ] as const;

  return (
    <div className={styles.day}>
      <p className={styles.dayTitle}>
        <bdi dir="ltr">{day.label}</bdi>
        {isTodayInPkt(`${day.date}T12:00:00+05:00`)
          ? ` · ${t("dashboard.today")}`
          : null}
      </p>
      <p className={styles.dayTotal}>
        {/* The key replays the fade when the total changes. */}
        <FadeValue
          key={day.total}
          value={t("dashboard.waffle.checks", { count: day.total })
            .split(/(\d+)/)
            .map((part, index) =>
              index % 2 ? (
                <span key={part} className={styles.figure}>
                  {part}
                </span>
              ) : (
                part
              ),
            )}
        />
      </p>
      <dl className={styles.dayRows}>
        {rows.map(([kind, count]) => (
          <div key={kind} className={styles.dayRow}>
            <dt className={styles.legendItem}>
              <i
                aria-hidden="true"
                className={styles.swatch}
                style={{ background: `var(--chart-${kind})` }}
              />
              {t(`dashboard.waffle.${kind}`)}
            </dt>
            <dd>
              {count}
              {day.total > 0 ? (
                <span className={styles.dayShare}>
                  <bdi dir="ltr">{Math.round((count / day.total) * 100)}%</bdi>
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      <DashboardLink to="/reports">
        {t("dashboard.waffle.view_reports")}
      </DashboardLink>
    </div>
  );
}

/** Results per day from the same server aggregate the Reports screen reads. */
export function ChecksPerDayPanel(): JSX.Element {
  const { t } = useTranslation("common");
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  const [days, setDays] = useState<WaffleDay[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDate, setActiveDate] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchSampleDayBuckets(range, controller.signal)
      .then((buckets) => {
        if (active) setDays(buckets);
      })
      .catch(() => {
        if (active) setDays(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [range]);

  return (
    <Panel
      title={t("dashboard.waffle.title")}
      subtitle={t("dashboard.waffle.subtitle")}
      action={
        <div
          role="group"
          aria-label={t("dashboard.waffle.range")}
          className={styles.range}
        >
          {RANGES.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setRange(option)}
              aria-pressed={range === option}
              className={styles.rangeButton}
            >
              {t("dashboard.waffle.days", { count: option })}
            </button>
          ))}
        </div>
      }
    >
      <ReadState
        loading={loading}
        data={days}
        loadingText={t("dashboard.loading.checks")}
        failedText={t("dashboard.unavailable.checks")}
        emptyText={t("dashboard.waffle.empty")}
      >
        {(rows) => {
          // Until a day is picked, show the latest one that has any checks.
          const day =
            rows.find((row) => row.date === activeDate) ??
            [...rows].reverse().find((row) => row.total > 0) ??
            rows[rows.length - 1];
          return (
            <div className={styles.checks}>
              <ChecksWaffle
                days={rows}
                activeDate={activeDate}
                onActiveDateChange={setActiveDate}
              />
              {day ? <DaySummary day={day} /> : null}
            </div>
          );
        }}
      </ReadState>
    </Panel>
  );
}
