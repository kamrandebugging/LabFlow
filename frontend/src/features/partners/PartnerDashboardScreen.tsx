import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Layers,
  Receipt,
  ShieldAlert,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { formatDate, formatMoney, statusLabel } from "../../lib/format";
import { initialsFrom } from "../../lib/initials";
import { partnerRef, settlementRef } from "../../lib/refs";
import { PartnerApiError, partnersService } from "./partnersService";
import type {
  PartnerDashboardData,
  ReferralPartner,
  ShareLedgerEntry,
} from "./types";
import styles from "./PartnerDashboardScreen.module.css";

interface KpiSpec {
  key: string;
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone: "default" | "success" | "warning";
}

function dueDateForPeriod(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return "—";
  const y = Number(match[1]);
  const m = Number(match[2]);
  const due =
    m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return formatDate(due);
}

export const PartnerDashboardScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["partners", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [partner, setPartner] = useState<ReferralPartner | null>(null);
  const [ledger, setLedger] = useState<ShareLedgerEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchDashboard = useCallback(async (): Promise<void> => {
    if (!id || !isOwner) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [dash, detail] = await Promise.all([
        partnersService.getPartnerDashboard(id),
        partnersService.getPartner(id).catch(() => null),
      ]);
      const led = await partnersService
        .getShareLedger({ partner_id: dash.partner_id, limit: 12 })
        .then((r) => r.results)
        .catch(() => []);
      setDashboard(dash);
      setPartner(detail);
      setLedger(led);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof PartnerApiError
          ? messageForError(err, t)
          : t("partners:errors.load_dashboard"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [id, isOwner, t]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  // G-21: a real monthly series from the ledger's own dates (never invented).
  const monthly = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of ledger) {
      const month = row.created_at.slice(0, 7);
      map.set(month, (map.get(month) ?? 0) + Number(row.amount));
    }
    const rows = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const max = Math.max(...rows.map(([, v]) => v), 1);
    return rows.map(([month, total]) => ({
      month,
      total,
      pct: (total / max) * 100,
    }));
  }, [ledger]);

  const kpis: KpiSpec[] = useMemo(() => {
    if (!dashboard) return [];
    const paid = Number(dashboard.ytd_paid ?? "0");
    const inSettlement = Number(dashboard.in_progress_total ?? "0");
    const pending = Number(dashboard.pending_total);
    return [
      {
        key: "earned",
        label: t("partners:dashboard.ytd_earned"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.ytd_earned, lang)}
          </span>
        ),
        hint: t("partners:dashboard.ytd_earned_hint"),
        tone: "default",
      },
      {
        // G-26: "settled" now means PAID — a draft is never settled money.
        key: "paid",
        label: t("partners:dashboard.paid_ytd"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.ytd_paid ?? "0.00", lang)}
          </span>
        ),
        hint: t("partners:dashboard.paid_hint"),
        tone: paid > 0 ? "success" : "default",
      },
      {
        key: "in_settlement",
        label: t("partners:dashboard.in_settlement"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.in_progress_total ?? "0.00", lang)}
          </span>
        ),
        hint: t("partners:dashboard.in_settlement_hint"),
        tone: "default",
      },
      {
        key: "pending",
        label: t("partners:dashboard.pending_total"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.pending_total, lang)}
          </span>
        ),
        hint: t("partners:dashboard.pending_hint"),
        // G-21: never colour a zero amber.
        tone: pending > 0 ? "warning" : "default",
      },
      {
        key: "late",
        label: t("partners:dashboard.late_count"),
        value: <bdi dir="ltr">{dashboard.late_entries}</bdi>,
        hint: t("partners:dashboard.late_count_hint"),
        tone:
          dashboard.late_entries > 0 || inSettlement > 0
            ? "warning"
            : "default",
      },
    ];
  }, [dashboard, lang, t]);

  if (!isOwner) {
    return (
      <div className={styles.accessScreen}>
        <div className={styles.accessCard}>
          <ShieldAlert className="w-8 h-8" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold">
            {t("partners:dashboard.restricted_title")}
          </h2>
          <p className="m-0 text-sm">
            {t("partners:dashboard.restricted_body")}
          </p>
          <Link to={`/partners/${id || ""}`} className={styles.primaryBtn}>
            <ArrowLeft
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("partners:dashboard.back_to_partner")}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-testid="partner-dashboard">
      <header className={styles.headerRow}>
        <div className={styles.identity}>
          <div className={styles.avatar} aria-hidden="true">
            {initialsFrom(dashboard?.partner_name ?? partner?.name ?? "?")}
          </div>
          <div>
            <h1 className={styles.title}>
              <bdi dir="ltr">{dashboard?.partner_name ?? "…"}</bdi>
            </h1>
            <p className={styles.sub}>
              {partner ? partner.organisation || t("partners:list.no_org") : ""}
            </p>
            <div className={styles.pills}>
              {partner?.share_percent != null && (
                <span className={styles.sharePill}>
                  <bdi dir="ltr">{`${partner.share_percent}%`}</bdi>
                </span>
              )}
              {partner && (
                <span
                  className={`${styles.statusPill} ${
                    partner.is_active
                      ? styles.statusActive
                      : styles.statusPaused
                  }`}
                >
                  {partner.is_active
                    ? t("partners:list.status_active")
                    : t("partners:list.status_paused")}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className={styles.headerActions}>
          <Link to="/partners" className={styles.backLink}>
            <ArrowLeft
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("partners:nav.partners")}</span>
          </Link>
          <Link
            to={`/partners/${id ? partnerRef({ id, name: dashboard?.partner_name ?? id }) : ""}/rules`}
            className={styles.primaryBtn}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t("partners:nav.rules")}</span>
          </Link>
          <Link
            to={`/partners/ledger?partner_id=${partner?.id ?? id}`}
            className={styles.primaryBtn}
          >
            <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t("partners:dashboard.ledger_entries")}</span>
          </Link>
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
          <button
            type="button"
            className={styles.backLink}
            onClick={() => void fetchDashboard()}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.stateBox}>{t("common:empty.loading")}</div>
      ) : dashboard ? (
        <>
          <section
            className={styles.kpiGrid}
            aria-label={t("partners:dashboard.title_prefix")}
          >
            {kpis.map((kpi) => (
              <div
                key={kpi.key}
                className={`${styles.kpiCard} ${
                  kpi.tone === "success"
                    ? styles.kpiSuccess
                    : kpi.tone === "warning"
                      ? styles.kpiWarning
                      : ""
                }`}
              >
                <span className={styles.kpiLabel}>{kpi.label}</span>
                <span className={styles.kpiValue}>{kpi.value}</span>
                {kpi.hint && <span className={styles.kpiHint}>{kpi.hint}</span>}
              </div>
            ))}
          </section>

          <div className={styles.midGrid}>
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>
                {t("partners:dashboard.referrals_title")}
              </h2>
              <dl className={styles.factRow}>
                <div>
                  <dt>{t("partners:list.referrals_month")}</dt>
                  <dd>
                    <bdi dir="ltr">{partner?.referrals_this_month ?? 0}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>{t("partners:list.referrals_all")}</dt>
                  <dd>
                    <bdi dir="ltr">{partner?.referrals_all_time ?? 0}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>{t("partners:list.earned_all_time")}</dt>
                  <dd>
                    <bdi dir="ltr" className={styles.moneyMono}>
                      {formatMoney(
                        partner?.total_share_earned_pkr ?? "0.00",
                        lang,
                      )}
                    </bdi>
                  </dd>
                </div>
              </dl>
              <ol className={styles.timeline}>
                <li className={styles.timelineDone}>
                  <span className={styles.timelineDot} aria-hidden="true" />
                  <div>
                    <p>{t("partners:list.tl_added")}</p>
                    <p className={styles.metaLine}>
                      <bdi dir="ltr">
                        {partner ? formatDate(partner.created_at) : "—"}
                      </bdi>
                    </p>
                  </div>
                </li>
                <li
                  className={
                    partner?.first_referral_at
                      ? styles.timelineDone
                      : styles.timelinePending
                  }
                >
                  <span className={styles.timelineDot} aria-hidden="true" />
                  <div>
                    <p>{t("partners:list.tl_first_referral")}</p>
                    <p className={styles.metaLine}>
                      {partner?.first_referral_at ? (
                        <bdi dir="ltr">
                          {formatDate(partner.first_referral_at)}
                        </bdi>
                      ) : (
                        t("common:empty.not_yet")
                      )}
                    </p>
                  </div>
                </li>
                <li
                  className={
                    partner?.last_payment_at
                      ? styles.timelineDone
                      : styles.timelinePending
                  }
                >
                  <span className={styles.timelineDot} aria-hidden="true" />
                  <div>
                    <p>{t("partners:list.tl_last_payment")}</p>
                    <p className={styles.metaLine}>
                      {partner?.last_payment_at ? (
                        <bdi dir="ltr">
                          {formatDate(partner.last_payment_at)}
                        </bdi>
                      ) : (
                        t("common:empty.not_yet")
                      )}
                    </p>
                  </div>
                </li>
              </ol>
            </section>

            <section className={styles.card}>
              <h2 className={styles.cardTitle}>
                {t("partners:dashboard.earned_chart_title")}
              </h2>
              {monthly.length === 0 ? (
                <p className={styles.metaLine}>
                  {t("partners:list.ledger_empty")}{" "}
                  {t("partners:list.ledger_empty_hint")}
                </p>
              ) : (
                <ul className={styles.bars} aria-hidden="false">
                  {monthly.map((m) => (
                    <li key={m.month} className={styles.barRow}>
                      <span className={styles.barLabel}>
                        <bdi dir="ltr">{formatDate(`${m.month}-01`)}</bdi>
                      </span>
                      <span className={styles.barTrack}>
                        <span
                          className={styles.barFill}
                          style={{ inlineSize: `${Math.max(m.pct, 4)}%` }}
                        />
                      </span>
                      <span className={styles.barValue}>
                        <bdi dir="ltr">
                          {formatMoney(m.total.toFixed(2), lang)}
                        </bdi>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>
                {t("partners:shared.recent_settlements")}
              </h2>
              <Link
                to={`/settlements?partner_id=${partner?.id ?? id}`}
                className={styles.backLink}
              >
                <span>
                  {t("partners:dashboard.settlements_count", {
                    count: dashboard.last_6_settlements.length,
                  })}
                </span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            {dashboard.last_6_settlements.length === 0 ? (
              <div className={styles.stateBox}>
                {t("partners:dashboard.empty")}
              </div>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead className={styles.thead}>
                    <tr>
                      <th className={styles.th}>
                        {t("partners:dashboard.batch")}
                      </th>
                      <th className={styles.th}>
                        {t("partners:shared.period")}
                      </th>
                      <th className={styles.th}>{t("common:labels.status")}</th>
                      <th className={styles.th}>
                        {t("partners:dashboard.due_date")}
                      </th>
                      <th className={`${styles.th} ${styles.thEnd}`}>
                        {t("common:labels.amount")}
                      </th>
                      <th className={`${styles.th} ${styles.thEnd}`}>
                        {t("common:labels.actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.last_6_settlements.map((s) => (
                      <tr key={s.id} className={styles.tbodyRow}>
                        <td className={styles.td}>
                          <bdi dir="ltr">
                            {settlementRef(s, dashboard.partner_name)}
                          </bdi>
                        </td>
                        <td className={styles.td}>
                          <bdi dir="ltr">{formatDate(`${s.period}-01`)}</bdi>
                        </td>
                        <td className={styles.td}>
                          <span className={styles.statusPill}>
                            {statusLabel(
                              "settlement",
                              s.status.toLowerCase(),
                              (key) => t(`common:${key}`),
                            )}
                          </span>
                        </td>
                        <td className={styles.td}>
                          <bdi dir="ltr">{dueDateForPeriod(s.period)}</bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                        >
                          <bdi dir="ltr">{formatMoney(s.total, lang)}</bdi>
                        </td>
                        <td className={`${styles.td} ${styles.tdEnd}`}>
                          <Link
                            to={`/settlements/${s.id}`}
                            className={styles.neutralBtn}
                          >
                            {t("common:actions.view")}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>
                {t("partners:dashboard.recent_ledger")}
              </h2>
              <Link
                to={`/partners/ledger?partner_id=${partner?.id ?? id}`}
                className={styles.backLink}
              >
                <span>{t("partners:dashboard.ledger_entries")}</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
            {ledger.length === 0 ? (
              <p className={styles.metaLine}>
                {t("partners:list.ledger_empty")}{" "}
                {t("partners:list.ledger_empty_hint")}
              </p>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead className={styles.thead}>
                    <tr>
                      <th className={styles.th}>
                        {t("partners:list.col_date")}
                      </th>
                      <th className={styles.th}>
                        {t("partners:list.col_reference")}
                      </th>
                      <th className={`${styles.th} ${styles.thEnd}`}>
                        {t("partners:list.col_amount")}
                      </th>
                      <th className={styles.th}>
                        {t("partners:list.col_status")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => (
                      <tr key={row.id} className={styles.tbodyRow}>
                        <td className={styles.td}>
                          <bdi dir="ltr">{formatDate(row.created_at)}</bdi>
                        </td>
                        <td className={styles.td}>
                          <bdi dir="ltr">{`PAY-${row.payment_id.slice(0, 8)}`}</bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                        >
                          <bdi dir="ltr">{formatMoney(row.amount, lang)}</bdi>
                        </td>
                        <td className={styles.td}>
                          {row.settlement ? (
                            <bdi dir="ltr">
                              {`${statusLabel(
                                "settlement",
                                row.settlement.status.toLowerCase(),
                                (key) => t(`common:${key}`),
                              )} · ${row.settlement.period}`}
                            </bdi>
                          ) : (
                            t("partners:list.unsettled")
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
};

export default PartnerDashboardScreen;
