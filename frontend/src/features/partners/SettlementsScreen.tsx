import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { formatDate, formatMoney, statusLabel } from "../../lib/format";
import {
  ControlsDetailDrawer,
  ControlsHeaderBand,
  ControlsKpiStrip,
  ControlsTimeline,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { PartnerApiError, partnersService } from "./partnersService";
import type {
  ReferralPartner,
  Settlement,
  SettlementExceptionsData,
  SettlementListResponse,
  SettlementStatus,
} from "./types";
import styles from "./SettlementsScreen.module.css";

export const SettlementsScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["settlements", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isAuthorized = user?.role === "owner" || user?.role === "manager";

  const initialPartnerId = searchParams.get("partner_id") || "";
  const initialPeriod = searchParams.get("period") || "";
  const initialStatus = (searchParams.get("status") || "ALL").toUpperCase();

  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [exceptions, setExceptions] = useState<SettlementExceptionsData | null>(
    null,
  );
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [partners, setPartners] = useState<ReferralPartner[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<string>(initialStatus);
  const [selectedPartnerId, setSelectedPartnerId] =
    useState<string>(initialPartnerId);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(initialPeriod);
  const [searchTerm, setSearchTerm] = useState<string>("");

  const [drawerSettlement, setDrawerSettlement] = useState<Settlement | null>(
    null,
  );
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const partnerMap = useMemo(() => {
    const map = new Map<string, string>();
    partners.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [partners]);

  const translateError = useCallback(
    (err: unknown): string =>
      messageForError(err, (key) =>
        key.includes(":") ? t(key) : t(`common:${key}`),
      ),
    [t],
  );

  useEffect(() => {
    if (!isAuthorized) return;
    let isMounted = true;
    partnersService
      .getPartners()
      .then((data) => {
        if (isMounted) setPartners(data);
      })
      .catch(() => {});

    partnersService
      .getSettlementExceptions()
      .then((data) => {
        if (isMounted) setExceptions(data);
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [isAuthorized]);

  const fetchSettlements = useCallback(
    async (cursor?: string): Promise<void> => {
      if (!isAuthorized) return;
      const isInitial = !cursor;
      if (isInitial) {
        setIsLoading(true);
        setErrorMsg(null);
      } else {
        setIsLoadingMore(true);
      }

      try {
        const statusParam =
          activeTab === "ALL" ? undefined : (activeTab as SettlementStatus);

        const response: SettlementListResponse =
          await partnersService.getSettlements({
            partner_id: selectedPartnerId || undefined,
            period: selectedPeriod || undefined,
            status: statusParam,
            cursor: cursor || undefined,
            limit: 50,
          });

        if (isInitial) {
          setSettlements(response.results);
        } else {
          setSettlements((prev) => [...prev, ...response.results]);
        }
        setNextCursor(response.next_cursor);
      } catch (err: unknown) {
        if (err instanceof PartnerApiError) {
          setErrorMsg(translateError(err));
        } else {
          setErrorMsg(t("settlements:errors.load_failed"));
        }
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [
      activeTab,
      selectedPartnerId,
      selectedPeriod,
      isAuthorized,
      translateError,
      t,
    ],
  );

  useEffect(() => {
    void fetchSettlements();
  }, [fetchSettlements]);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    const newParams = new URLSearchParams(searchParams);
    if (tab === "ALL") {
      newParams.delete("status");
    } else {
      newParams.set("status", tab);
    }
    setSearchParams(newParams);
  };

  const handlePartnerChange = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    const newParams = new URLSearchParams(searchParams);
    if (partnerId) {
      newParams.set("partner_id", partnerId);
    } else {
      newParams.delete("partner_id");
    }
    setSearchParams(newParams);
  };

  const handlePeriodChange = (period: string) => {
    setSelectedPeriod(period);
    const newParams = new URLSearchParams(searchParams);
    if (period) {
      newParams.set("period", period);
    } else {
      newParams.delete("period");
    }
    setSearchParams(newParams);
  };

  const resetFilters = () => {
    setActiveTab("ALL");
    setSelectedPartnerId("");
    setSelectedPeriod("");
    setSearchTerm("");
    setSearchParams(new URLSearchParams());
  };

  const handleExportCsv = () => {
    if (settlements.length === 0) return;
    const headers = [
      "Settlement ID",
      "Partner Name",
      "Partner ID",
      "Period",
      "Total (PKR)",
      "Status",
      "Created At",
      "Approved At",
    ];

    const rows = settlements.map((s) => [
      s.id,
      `"${(partnerMap.get(s.referral_partner_id) || s.referral_partner_id).replace(/"/g, '""')}"`,
      s.referral_partner_id,
      s.period,
      s.total,
      s.status,
      s.created_at,
      s.approved_at || "",
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `settlements-${activeTab.toLowerCase()}-${Date.now()}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredSettlements = useMemo(() => {
    if (!searchTerm.trim()) return settlements;
    const term = searchTerm.toLowerCase();
    return settlements.filter((s) => {
      const partnerName = partnerMap.get(s.referral_partner_id) || "";
      return (
        s.id.toLowerCase().includes(term) ||
        s.period.toLowerCase().includes(term) ||
        partnerName.toLowerCase().includes(term) ||
        s.referral_partner_id.toLowerCase().includes(term)
      );
    });
  }, [settlements, searchTerm, partnerMap]);

  const totalSettlementAmount = useMemo(() => {
    const sum = settlements.reduce(
      (acc, s) => acc + parseFloat(s.total || "0"),
      0,
    );
    return sum.toFixed(2);
  }, [settlements]);

  const statusTabLabel = (tab: string): string =>
    tab === "ALL"
      ? t("common:labels.all")
      : t(`common:status.settlement.${tab.toLowerCase()}`);

  const kpiItems: KpiItem[] = useMemo(() => {
    const paidCount = settlements.filter((s) => s.status === "PAID").length;
    const pendingCount = exceptions?.drafts_awaiting_approval ?? 0;
    return [
      {
        key: "loaded_total",
        label: t("settlements:summary.loaded_total"),
        value: formatMoney(totalSettlementAmount, lang),
        hint: t("settlements:summary.batches", {
          batches: settlements.length,
        }),
      },
      {
        key: "pending_approvals",
        label: t("settlements:summary.pending_approvals"),
        value: pendingCount,
        tone: pendingCount > 0 ? "warning" : "default",
      },
      {
        key: "paid_count",
        label: t("common:status.settlement.paid"),
        value: paidCount,
        tone: "success",
      },
      {
        key: "active_filter",
        label: t("settlements:summary.selected_filter"),
        value: statusTabLabel(activeTab),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab,
    exceptions?.drafts_awaiting_approval,
    lang,
    settlements,
    t,
    totalSettlementAmount,
  ]);

  const getStatusTone = (status: SettlementStatus): string => {
    switch (status) {
      case "PAID":
        return styles.toneSuccess ?? "";
      case "APPROVED":
        return styles.toneInfo ?? "";
      case "SENT":
      case "DRAFT":
        return styles.toneWarning ?? "";
      case "CANCELLED":
        return styles.toneDanger ?? "";
      default:
        return styles.toneNeutral ?? "";
    }
  };

  if (!isAuthorized) {
    return (
      <div className={styles.accessScreen}>
        <div className={styles.accessCard}>
          <AlertTriangle className="w-8 h-8" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold">
            {t("settlements:access.title")}
          </h2>
          <p className="m-0 text-sm">{t("settlements:access.body")}</p>
          <Link to="/partners" className={styles.primaryBtn}>
            {t("settlements:access.back_to_partners")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <ControlsHeaderBand
        backLink={
          <Link to="/partners" className={styles.backLink}>
            <span>{t("settlements:page.partners_breadcrumb")}</span>
          </Link>
        }
        title={t("common:nav.settlements")}
        subtitle={t("settlements:page.subtitle")}
        summary={t("settlements:summary.batches", {
          batches: settlements.length,
        })}
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={settlements.length === 0}
            className={styles.neutralBtn}
          >
            <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
            <span>{t("settlements:actions.export_csv")}</span>
          </button>
        }
      />

      {exceptions &&
        (exceptions.drafts_awaiting_approval > 0 ||
          exceptions.failed_deliveries > 0) && (
          <div className={styles.warningCard}>
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <div>
                <strong>{t("settlements:exceptions.title")}</strong>
                <div>
                  {exceptions.drafts_awaiting_approval}{" "}
                  {t("settlements:exceptions.drafts_awaiting")}
                  {exceptions.failed_deliveries > 0
                    ? ` · ${exceptions.failed_deliveries} ${t("settlements:exceptions.failed")}`
                    : ""}
                </div>
              </div>
            </div>
          </div>
        )}

      <ControlsKpiStrip items={kpiItems} />

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchSettlements()}
            className={styles.neutralBtn}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      <div className={styles.toolbar}>
        <div className={styles.toolbarTop}>
          <div className={styles.tabsGroup}>
            {(
              ["ALL", "DRAFT", "APPROVED", "SENT", "PAID", "CANCELLED"] as const
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => handleTabChange(tab)}
                className={`${styles.tabBtn} ${activeTab === tab ? styles.tabBtnActive : ""}`}
              >
                {statusTabLabel(tab)}
              </button>
            ))}
          </div>

          {(activeTab !== "ALL" ||
            selectedPartnerId ||
            selectedPeriod ||
            searchTerm) && (
            <button
              type="button"
              onClick={resetFilters}
              className={styles.neutralBtn}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("common:actions.clear")}</span>
            </button>
          )}
        </div>

        <div className={styles.filtersRow}>
          <div className={styles.searchWrap}>
            <Search className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t("settlements:filters.search_placeholder")}
              aria-label={t("settlements:filters.search_placeholder")}
              className={styles.searchInput}
            />
          </div>

          <select
            value={selectedPartnerId}
            aria-label={t("settlements:filters.all_partners")}
            onChange={(e) => handlePartnerChange(e.target.value)}
            className={styles.selectInput}
          >
            <option value="">{t("settlements:filters.all_partners")}</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            type="month"
            value={selectedPeriod}
            aria-label={t("settlements:table.period")}
            onChange={(e) => handlePeriodChange(e.target.value)}
            className={styles.selectInput}
          />
        </div>
      </div>

      <div className={styles.tableCard}>
        {isLoading ? (
          <div className={styles.stateBox}>
            <span>{t("common:empty.loading")}</span>
          </div>
        ) : filteredSettlements.length === 0 ? (
          <div className={styles.stateBox}>
            <Wallet className="w-8 h-8" aria-hidden="true" />
            <span>{t("settlements:states.empty")}</span>
          </div>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead className={styles.thead}>
                <tr>
                  <th className={styles.th}>{t("settlements:table.period")}</th>
                  <th className={styles.th}>
                    {t("settlements:table.partner")}
                  </th>
                  <th className={styles.th}>{t("common:labels.status")}</th>
                  <th className={`${styles.th} ${styles.thEnd}`}>
                    {t("settlements:table.total")}
                  </th>
                  <th className={`${styles.th} ${styles.thEnd}`}>
                    {t("common:labels.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredSettlements.map((settlement) => {
                  const partnerLabel =
                    partnerMap.get(settlement.referral_partner_id) ||
                    t("settlements:unknown_partner");
                  return (
                    <tr
                      key={settlement.id}
                      className={styles.tbodyRow}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a,button"))
                          return;
                        drawerTriggerRef.current = e.currentTarget;
                        setDrawerSettlement(settlement);
                      }}
                    >
                      <td className={styles.td}>
                        <span className={styles.periodChip}>
                          <bdi dir="ltr">{settlement.period}</bdi>
                        </span>
                      </td>
                      <td className={styles.td}>
                        <strong>
                          <bdi dir="ltr">{partnerLabel}</bdi>
                        </strong>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={`${styles.statusPill} ${getStatusTone(settlement.status)}`}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {statusLabel(
                              "settlement",
                              settlement.status.toLowerCase(),
                              (key) => t(`common:${key}`),
                            )}
                          </span>
                        </span>
                      </td>
                      <td
                        className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                      >
                        <bdi dir="ltr">
                          {formatMoney(settlement.total, lang)}
                        </bdi>
                      </td>
                      <td className={`${styles.td} ${styles.tdEnd}`}>
                        <Link
                          to={`/settlements/${settlement.id}`}
                          className={styles.neutralBtn}
                        >
                          <span>{t("common:actions.view")}</span>
                          <ArrowRight
                            className="w-3.5 h-3.5 rtl:rotate-180"
                            aria-hidden="true"
                          />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor && !isLoading && (
          <div className={styles.loadMoreWrap}>
            <button
              type="button"
              onClick={() => void fetchSettlements(nextCursor)}
              disabled={isLoadingMore}
              className={styles.neutralBtn}
            >
              {isLoadingMore
                ? t("common:empty.loading")
                : t("settlements:actions.load_more")}
            </button>
          </div>
        )}
      </div>

      <ControlsDetailDrawer
        isOpen={Boolean(drawerSettlement)}
        onClose={() => setDrawerSettlement(null)}
        title={
          drawerSettlement ? <bdi dir="ltr">{drawerSettlement.period}</bdi> : ""
        }
        subtitle={
          drawerSettlement
            ? partnerMap.get(drawerSettlement.referral_partner_id) ||
              t("settlements:unknown_partner")
            : undefined
        }
        closeAriaLabel={t("common:actions.close")}
        triggerRef={drawerTriggerRef}
        footer={
          drawerSettlement && (
            <Link
              to={`/settlements/${drawerSettlement.id}`}
              className={styles.primaryBtn}
            >
              <span>{t("settlements:actions.open_full_detail")}</span>
              <ArrowRight
                className="w-3.5 h-3.5 rtl:rotate-180"
                aria-hidden="true"
              />
            </Link>
          )
        }
      >
        {drawerSettlement && (
          <>
            <div className={styles.drawerFacts}>
              <div>
                <p className={styles.drawerLabel}>
                  {t("settlements:table.total")}
                </p>
                <p className={`${styles.drawerValue} ${styles.moneyMono}`}>
                  <bdi dir="ltr">
                    {formatMoney(drawerSettlement.total, lang)}
                  </bdi>
                </p>
              </div>
              <div>
                <p className={styles.drawerLabel}>
                  {t("common:labels.status")}
                </p>
                <p className={styles.drawerValue}>
                  {statusLabel(
                    "settlement",
                    drawerSettlement.status.toLowerCase(),
                    (key) => t(`common:${key}`),
                  )}
                </p>
              </div>
            </div>
            <ControlsTimeline
              steps={[
                {
                  key: "created",
                  label: t("settlements:timeline.created"),
                  timestamp: formatDate(drawerSettlement.created_at),
                  done: true,
                },
                {
                  key: "approved",
                  label: t("settlements:timeline.approved"),
                  timestamp: drawerSettlement.approved_at
                    ? formatDate(drawerSettlement.approved_at)
                    : null,
                  done: Boolean(drawerSettlement.approved_at),
                },
                {
                  key: "paid",
                  label: t("settlements:timeline.paid"),
                  timestamp:
                    drawerSettlement.status === "PAID"
                      ? formatDate(drawerSettlement.updated_at)
                      : null,
                  done: drawerSettlement.status === "PAID",
                },
              ]}
              pendingLabel={t("settlements:timeline.not_yet")}
            />
          </>
        )}
      </ControlsDetailDrawer>
    </div>
  );
};
export default SettlementsScreen;
