/**
 * Reports Analytics view (locked Veyla design, Prompt 2 Phase 1).
 *
 * Metric switcher (Checks run / Pass rate / Median duration / Declines), 7d/14d period,
 * Compare toggle (dashed previous period), right teal KPI card + Best/Hardest
 * day card, and Day-by-day table. State lives in URL search params.
 */

import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { VeylaToggle } from "../../components/ui/VeylaToggle";
import {
  VeylaTrendChart,
  type TrendUnit,
} from "../../components/ui/VeylaTrendChart";
import { deltaIsNoise, humanizeDuration } from "../../lib/format";
import { reportsService } from "./reportsService";
import type {
  ReportsAnalyticsMetric,
  ReportsAnalyticsPeriod,
  ReportsAnalyticsResponse,
} from "./types";
import styles from "./ReportsListScreen.module.css";

const METRICS: ReportsAnalyticsMetric[] = [
  "checks",
  "pass_rate",
  "median_time",
  "declined",
];
const PERIODS: ReportsAnalyticsPeriod[] = ["7d", "14d"];

function metricUnit(metric: ReportsAnalyticsMetric): TrendUnit {
  if (metric === "pass_rate") return "percent";
  if (metric === "median_time") return "duration";
  return "count";
}

function formatMetricValue(
  metric: ReportsAnalyticsMetric,
  val: number | null,
): string {
  if (val === null) return "—";
  if (metric === "pass_rate") return `${val}%`;
  if (metric === "median_time") return humanizeDuration(val);
  return String(val);
}

export function ReportsAnalyticsPanel(): ReactElement {
  const { t } = useTranslation(["reports", "common"]);
  const [searchParams, setSearchParams] = useSearchParams();

  const rawMetric = searchParams.get("metric");
  const metric: ReportsAnalyticsMetric = METRICS.includes(
    rawMetric as ReportsAnalyticsMetric,
  )
    ? (rawMetric as ReportsAnalyticsMetric)
    : "checks";

  const rawPeriod = searchParams.get("period");
  const period: ReportsAnalyticsPeriod = PERIODS.includes(
    rawPeriod as ReportsAnalyticsPeriod,
  )
    ? (rawPeriod as ReportsAnalyticsPeriod)
    : "14d";

  const compare = searchParams.get("compare") !== "false";

  const updateParams = (
    patch: Partial<{
      metric: ReportsAnalyticsMetric;
      period: ReportsAnalyticsPeriod;
      compare: boolean;
    }>,
  ): void => {
    const next = new URLSearchParams(searchParams);
    if (patch.metric !== undefined) next.set("metric", patch.metric);
    if (patch.period !== undefined) next.set("period", patch.period);
    if (patch.compare !== undefined) next.set("compare", String(patch.compare));
    setSearchParams(next);
  };

  const [data, setData] = useState<ReportsAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsService.getAnalytics({
        metric,
        period,
        compare,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.generic"));
    } finally {
      setLoading(false);
    }
  }, [metric, period, compare, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const unit = metricUnit(metric);

  const isAverageMetric = metric === "pass_rate" || metric === "median_time";
  const heroValue = data
    ? isAverageMetric && data.average !== null
      ? metric === "median_time"
        ? (data.average_label ?? humanizeDuration(data.average))
        : `${data.average}%`
      : formatMetricValue(metric, data.total)
    : "—";

  const daysNum = period === "7d" ? 7 : 14;
  const isEmpty =
    data !== null &&
    (isAverageMetric ? data.average === null : (data.total ?? 0) === 0);

  const deltaArrow =
    data?.delta_pct === null || data?.delta_pct === undefined
      ? null
      : data.delta_pct >= 0
        ? "↑"
        : "↓";

  const controlsBar = (
    <div className={styles.controlsRow}>
      <div
        className={styles.pillGroup}
        role="group"
        aria-label={t("reports:analytics.metric_aria")}
      >
        {METRICS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={metric === m}
            className={`${styles.metricPill} ${
              metric === m ? styles.metricPillActive : ""
            }`}
            onClick={() => updateParams({ metric: m })}
          >
            {t(`reports:analytics.metric_${m}`)}
          </button>
        ))}
      </div>

      <div
        className={styles.pillGroup}
        role="group"
        aria-label={t("reports:analytics.period_aria")}
      >
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={period === p}
            className={`${styles.metricPill} ${
              period === p ? styles.metricPillActive : ""
            }`}
            onClick={() => updateParams({ period: p })}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );

  // Naming a few tied days helps; naming thirteen fills the card.
  const tiedDays = (ties: { label: string }[]): string =>
    ties.length > 3
      ? t("reports:analytics.tied_many", { count: ties.length })
      : t("reports:analytics.tied_days", {
          days: ties.map((day) => day.label).join(", "),
        });

  return (
    <div className={styles.page} data-testid="reports-analytics">
      {error && (
        <>
          {controlsBar}
          <div role="alert" className={styles.errorCard}>
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void load()}
              className={styles.retryBtn}
            >
              {t("common:actions.retry")}
            </button>
          </div>
        </>
      )}

      {loading && !data && !error ? (
        <div className={styles.analyticsGrid} aria-busy="true">
          <div className={styles.skeletonBox} />
          <div className={styles.skeletonBox} />
        </div>
      ) : !error && data ? (
        <>
          <div className={styles.analyticsGrid}>
            <section className={styles.chartCard}>
              <div className={styles.chartHeaderRow}>
                <div>
                  <h2 className={styles.chartTitle}>
                    {t(`reports:analytics.metric_${metric}`)}
                  </h2>
                  <p className={styles.chartSub}>
                    {t("reports:analytics.chart_sub", { days: daysNum })}
                  </p>
                </div>
                {controlsBar}
              </div>

              <VeylaTrendChart
                series={data.series.map((p) => ({
                  label: p.label,
                  value: p.value,
                }))}
                previousSeries={data.previous_series.map((p) => ({
                  label: p.label,
                  value: p.value,
                }))}
                compare={compare}
                unit={unit}
                previousLabel={t("reports:analytics.legend_previous")}
                ariaLabel={t(`reports:analytics.metric_${metric}`)}
              />

              {isEmpty && (
                <p className={styles.emptyHint}>
                  {t("reports:analytics.empty_hint")}
                </p>
              )}

              <div className={styles.compareRow}>
                <VeylaToggle
                  checked={compare}
                  label={t("reports:analytics.compare_label")}
                  onChange={(next) => updateParams({ compare: next })}
                />
                <span className={styles.compareLabel}>
                  {t("reports:analytics.compare_label")}
                </span>
              </div>
            </section>

            <div className={styles.sideCol}>
              <section className={styles.tealKpiCard}>
                <span className={styles.tealKpiLabel}>
                  {isAverageMetric
                    ? t("reports:analytics.kpi_average", { days: daysNum })
                    : t("reports:analytics.kpi_total", { days: daysNum })}
                </span>
                <span className={styles.tealKpiValue}>
                  <bdi dir="ltr">{heroValue}</bdi>
                </span>
                <span className={styles.tealKpiDelta}>
                  {data.delta_pct !== null && deltaArrow ? (
                    <bdi dir="ltr">
                      {deltaIsNoise(data.delta_pct)
                        ? `${deltaArrow} ${formatMetricValue(
                            metric,
                            Math.abs(
                              Number(data.total ?? 0) -
                                Number(data.previous_total ?? 0),
                            ),
                          )} `
                        : `${deltaArrow} ${Math.abs(data.delta_pct)}% `}
                      {t("reports:analytics.vs_before", {
                        days: daysNum,
                        prev: formatMetricValue(metric, data.previous_total),
                      })}
                    </bdi>
                  ) : (
                    t("reports:analytics.vs_before_none", { days: daysNum })
                  )}
                </span>
              </section>

              <section className={styles.extremesCard}>
                <div className={styles.extremeRow}>
                  <div>
                    <div className={styles.extremeLabel}>
                      {t("reports:analytics.best_day")}
                    </div>
                    {data.best_day && (
                      <div className={styles.extremeDate}>
                        <bdi dir="ltr">{data.best_day.label}</bdi>
                      </div>
                    )}
                  </div>
                  <div className={styles.extremeVal}>
                    {data.best_day ? (
                      <bdi dir="ltr">
                        {formatMetricValue(metric, data.best_day.value)}
                        {data.best_day.ties && data.best_day.ties.length > 0
                          ? ` ${tiedDays(data.best_day.ties)}`
                          : ""}
                      </bdi>
                    ) : (
                      t("common:empty.no_data")
                    )}
                  </div>
                </div>

                <div className={styles.extremeRow}>
                  <div>
                    <div className={styles.extremeLabel}>
                      {t("reports:analytics.hardest_day")}
                    </div>
                    {data.hardest_day && (
                      <div className={styles.extremeDate}>
                        <bdi dir="ltr">{data.hardest_day.label}</bdi>
                      </div>
                    )}
                  </div>
                  <div className={styles.extremeVal}>
                    {data.hardest_day ? (
                      <bdi dir="ltr">
                        {formatMetricValue(metric, data.hardest_day.value)}
                        {data.hardest_day.ties &&
                        data.hardest_day.ties.length > 0
                          ? ` ${tiedDays(data.hardest_day.ties)}`
                          : ""}
                      </bdi>
                    ) : (
                      t("common:empty.no_data")
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section className={styles.dayTableCard}>
            <h2 className={styles.chartTitle}>
              {t("reports:analytics.day_by_day")}
            </h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_day")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_checks")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_passed")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_review")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_declined")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("reports:analytics.col_median")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.by_day.map((row) => (
                  <tr key={row.date} className={styles.tbodyRow}>
                    <td className={styles.td}>
                      <bdi dir="ltr">{row.label}</bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">{row.checks}</bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">
                        {row.passed_pct !== null ? `${row.passed_pct}%` : "—"}
                      </bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">{row.review}</bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">{row.declined}</bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">
                        {row.median_seconds !== null ? row.median_label : "—"}
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </div>
  );
}
