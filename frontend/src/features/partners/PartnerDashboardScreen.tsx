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
import { formatMoney, statusLabel } from "../../lib/format";
import {
  ControlsHeaderBand,
  ControlsKpiStrip,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { PartnerApiError, partnersService } from "./partnersService";
import type { PartnerDashboardData } from "./types";
import styles from "./PartnerDashboardScreen.module.css";

export const PartnerDashboardScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["partners", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchDashboard = useCallback(async (): Promise<void> => {
    if (!id || !isOwner) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await partnersService.getPartnerDashboard(id);
      setDashboard(data);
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

  const kpiItems: KpiItem[] = useMemo(() => {
    if (!dashboard) return [];
    return [
      {
        key: "earned",
        label: t("partners:detail.earned_ytd"),
        value: formatMoney(dashboard.ytd_earned, lang),
      },
      {
        key: "settled",
        label: t("partners:detail.settled_ytd"),
        value: formatMoney(dashboard.ytd_settled, lang),
        tone: "success",
      },
      {
        key: "pending",
        label: t("partners:detail.pending"),
        value: formatMoney(dashboard.pending_total, lang),
        tone: "warning",
      },
      {
        key: "late_entries",
        label: t("partners:dashboard.late_entries"),
        value: <bdi dir="ltr">{dashboard.late_entries}</bdi>,
        hint: t("partners:dashboard.late_entries_hint"),
        tone: dashboard.late_entries > 0 ? "warning" : "default",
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
    <div className={styles.page}>
      <ControlsHeaderBand
        backLink={
          <Link to={`/partners/${id}`} className={styles.backLink}>
            <ArrowLeft
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("partners:nav.partner")}</span>
          </Link>
        }
        title={
          <>
            {t("partners:dashboard.title_prefix")}
            {" — "}
            <bdi dir="ltr">{dashboard?.partner_name || "..."}</bdi>
          </>
        }
        subtitle={t("partners:dashboard.subtitle")}
        actions={
          <>
            <Link to={`/partners/${id}/rules`} className={styles.neutralBtn}>
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("partners:nav.rules")}</span>
            </Link>
            <Link
              to={`/partners/ledger?partner_id=${id}`}
              className={styles.neutralBtn}
            >
              <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("partners:dashboard.ledger_entries")}</span>
            </Link>
          </>
        }
      />

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className={styles.stateBox}>{t("common:empty.loading")}</div>
      ) : dashboard ? (
        <>
          <ControlsKpiStrip items={kpiItems} />

          <section className={styles.tableCard}>
            <div className={styles.cardHeader}>
              <h2 className="m-0 text-base font-bold">
                {t("partners:shared.recent_settlements")}
              </h2>
              <Link
                to={`/settlements?partner_id=${id}`}
                className={styles.backLink}
              >
                <span>{t("common:nav.settlements")}</span>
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
                        {t("partners:shared.period")}
                      </th>
                      <th className={styles.th}>{t("common:labels.status")}</th>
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
                          <bdi dir="ltr">{s.period}</bdi>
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
        </>
      ) : null}
    </div>
  );
};
export default PartnerDashboardScreen;
