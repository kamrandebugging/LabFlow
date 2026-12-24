import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CreditCard,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { billingService } from "./billingService";
import { settingsService } from "../settings/settingsService";
import type { Branch } from "../settings/types";
import { useAuthStore } from "../auth/authStore";
import { useNavigate } from "react-router-dom";
import { formatMoney, statusLabel, formatInvoiceId } from "../../lib/format";
import { messageForError } from "../../lib/errors";
import type { InvoiceStatus, InvoiceSummary } from "./types";
import { SampleKpiRow, SampleQueueTabs } from "../samples/components";
import styles from "./InvoicesListScreen.module.css";

interface InvoicesListScreenProps {
  onNewInvoice?: () => void;
  /** Opens the invoice record drawer over the list. */
  onSelectInvoice?: (id: string) => void;
  service?: typeof billingService;
}

const STATUS_CLASS: Record<InvoiceStatus, string> = {
  draft: "statusUnknown",
  unpaid: "statusUnpaid",
  partial: "statusPartial",
  paid: "statusPaid",
  refunded: "statusRefunded",
  cancelled: "statusCancelled",
  voided: "statusCancelled",
};

const TABS = [
  { id: "all", status: "all", labelKey: "all_invoices" },
  { id: "paid", status: "paid", labelKey: "paid" },
  { id: "unpaid", status: "unpaid", labelKey: "unpaid" },
  { id: "partial", status: "partial", labelKey: "partial" },
] as const;

export function InvoicesListScreen({
  onNewInvoice,
  onSelectInvoice,
  service = billingService,
}: InvoicesListScreenProps): JSX.Element {
  const { t } = useTranslation(["billing", "common"]);
  const navigate = useNavigate();
  const role = useAuthStore((state) => state.user?.role);
  // Day Close is an Owner/Manager control only.
  const canCloseDay = role === "owner" || role === "manager";
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dailyTotal, setDailyTotal] = useState<string | null>(null);
  const [animateRows, setAnimateRows] = useState(false);
  const entrancePlayed = useRef(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputId = useId();
  const branchSelectId = useId();

  const activeTab = useMemo(
    () => TABS.find((t) => t.status === selectedStatus)?.id ?? "all",
    [selectedStatus],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    let active = true;
    void settingsService
      .getBranches()
      .then((rows) => {
        if (active && Array.isArray(rows)) setBranches(rows);
      })
      .catch(() => {
        // Branch filter degrades cleanly when directory is unavailable.
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchInvoices = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await service.listInvoices({
        status: selectedStatus === "all" ? undefined : selectedStatus,
        branchId: selectedBranch === "all" ? undefined : selectedBranch,
        q: debouncedQuery || undefined,
        cursor,
      });
      setInvoices(data.results);
      setNextCursor(data.next_cursor ?? null);
      setDailyTotal(data.daily_total ?? null);
    } catch (err: unknown) {
      // A failed filter must not leave the previous page's rows on screen.
      setInvoices([]);
      setNextCursor(null);
      setDailyTotal(null);
      setError(messageForError(err, t));
    } finally {
      setIsLoading(false);
    }
  }, [cursor, debouncedQuery, selectedBranch, selectedStatus, service, t]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  useEffect(() => {
    if (isLoading || entrancePlayed.current) return;
    entrancePlayed.current = true;
    setAnimateRows(true);
    const timer = window.setTimeout(() => setAnimateRows(false), 600);
    return () => window.clearTimeout(timer);
  }, [isLoading]);

  // "/" focuses the invoice search field. Local to this screen.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleStatusChange = (value: string) => {
    setSelectedStatus(value);
    setCursor(undefined);
    setCursorStack([]);
  };

  const handleBranchChange = (value: string) => {
    setSelectedBranch(value);
    setCursor(undefined);
    setCursorStack([]);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCursor(undefined);
    setCursorStack([]);
  };

  const handleTabSelect = (tabId: string) => {
    const tab = TABS.find((t) => t.id === tabId);
    if (tab) handleStatusChange(tab.status);
  };

  const handleNextPage = () => {
    if (!nextCursor) return;
    setCursorStack((prev) => [...prev, cursor ?? ""]);
    setCursor(nextCursor);
  };

  const handlePrevPage = () => {
    if (cursorStack.length === 0) return;
    const prevStack = cursorStack.slice(0, -1);
    const prevCursor = cursorStack[cursorStack.length - 1] || undefined;
    setCursorStack(prevStack);
    setCursor(prevCursor);
  };

  const statusPill = (status: InvoiceStatus) => (
    <span
      className={`${styles.statusBadge} ${
        styles[STATUS_CLASS[status]] ?? styles.statusUnknown
      }`}
    >
      {statusLabel("invoice", status, (key) => t(`common:${key}`))}
    </span>
  );

  const balanceOf = (inv: InvoiceSummary): number | null => {
    if (inv.balance !== undefined && inv.balance !== null) {
      return Number.parseFloat(inv.balance) || 0;
    }
    if (inv.status === "cancelled" || inv.status === "refunded") return 0;
    // The list payload does not always carry net_paid; only claim a balance
    // when the status says money is still due AND the server gave a paid
    // figure. Never infer a balance from the total alone.
    if (inv.status !== "partial" && inv.status !== "unpaid") return null;
    // Balance uses the server's net revenue (payments − refunds − credit
    // notes) so a reversal restores the amount still due.
    const total = Number.parseFloat(inv.total || "0");
    const paid = Number.parseFloat(inv.net_revenue ?? inv.net_paid ?? "0");
    if (!Number.isFinite(total) || !Number.isFinite(paid)) return null;
    return Math.max(0, total - paid);
  };

  const paidCount = invoices.filter((i) => i.status === "paid").length;
  const unpaidCount = invoices.filter((i) => i.status === "unpaid").length;
  const partialCount = invoices.filter((i) => i.status === "partial").length;
  const otherCount = invoices.filter(
    (i) =>
      i.status === "refunded" ||
      i.status === "cancelled" ||
      i.status === "voided",
  ).length;

  // Only the figure of the daily total is mono; the currency is not.
  const daily =
    dailyTotal !== null
      ? /^(\S+) (.+)$/.exec(formatMoney(dailyTotal, "en"))
      : null;

  const kpiItems = [
    {
      id: "daily_total",
      label: t("billing:kpi.daily_total"),
      prefix: daily?.[1],
      value: daily?.[2] ?? "—",
      valueClassName: daily ? styles.moneyMono : undefined,
      subtitle: t("billing:kpi.daily_total_sub"),
    },
    {
      id: "paid",
      label: t("billing:kpi.paid"),
      value: paidCount,
      subtitle: t("billing:kpi.paid_sub"),
    },
    {
      id: "outstanding",
      label: t("billing:kpi.outstanding"),
      value: unpaidCount + partialCount,
      subtitle: t("billing:kpi.outstanding_sub"),
    },
    {
      id: "other",
      label: t("billing:kpi.other"),
      value: otherCount,
      subtitle: t("billing:kpi.other_sub"),
    },
  ];

  const tabs = TABS.map((tab) => ({
    id: tab.id,
    label: t(`billing:tabs.${tab.labelKey}`),
    count:
      tab.id === "all"
        ? invoices.length
        : tab.id === "paid"
          ? paidCount
          : tab.id === "unpaid"
            ? unpaidCount
            : partialCount,
  }));

  return (
    <div className={styles.pageContainer}>
      {/* 1. Header Area */}
      <header className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>{t("common:nav.invoices")}</h1>
          <p className={styles.pageSubtitle}>{t("billing:list.subtitle")}</p>
        </div>
        <div className={styles.headerActions}>
          {canCloseDay ? (
            <button
              type="button"
              onClick={() => navigate("/billing/day-close")}
              className={styles.outlinePill}
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>{t("billing:list.day_close")}</span>
            </button>
          ) : null}
          {onNewInvoice ? (
            <button
              type="button"
              onClick={onNewInvoice}
              className={styles.primaryBlackPill}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t("billing:list.new_invoice")}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* 2. KPI Row */}
      <SampleKpiRow items={kpiItems} />

      {/* 3. Error Banner */}
      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--color-danger-tint)] border border-[color:var(--color-danger-border)] rounded-xl text-xs text-[color:var(--color-danger)] flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchInvoices()}
            aria-label={t("billing:shared.dismiss_error_aria")}
            className="text-[color:var(--color-danger)] hover:text-[color:var(--color-danger)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4. Queue Tabs */}
      <SampleQueueTabs
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={handleTabSelect}
      />

      {/* 5. Filters and Search */}
      <div className={styles.filterCard}>
        <div className={styles.filterGroup}>
          <div className={styles.searchBox}>
            <Search className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              id={searchInputId}
              type="search"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={t("billing:list.search_placeholder")}
              aria-label={t("billing:list.search_aria")}
              className={styles.searchInput}
              autoComplete="off"
            />
            <span className={styles.shortcutHint} aria-hidden="true">
              /
            </span>
          </div>

          <select
            id={branchSelectId}
            aria-label={t("billing:list.branch_filter_aria")}
            value={selectedBranch}
            onChange={(e) => handleBranchChange(e.target.value)}
            className={styles.selectDropdown}
          >
            <option value="all">{t("billing:list.all_branches")}</option>
            {branches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void fetchInvoices()}
            className={styles.outlinePill}
            title={t("billing:list.refresh_title")}
            aria-label={t("billing:list.refresh_title")}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* 6. Main Table Card */}
      <div className={styles.tableCard}>
        <div className={styles.tableContainer}>
          <table className={styles.table} data-testid="invoice-table">
            <thead className={styles.tableHead}>
              <tr>
                <th scope="col" className={styles.th}>
                  {t("billing:list.col_invoice")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("billing:list.col_patient")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("common:labels.date")}
                </th>
                <th scope="col" className={`${styles.th} ${styles.amountCol}`}>
                  {t("billing:list.col_total")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("common:labels.status")}
                </th>
                <th scope="col" className={styles.thRight}>
                  {t("billing:list.col_action")}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                [0, 1, 2, 3].map((row) => (
                  <tr key={row} className={styles.skeletonRow}>
                    <td colSpan={6} className="py-4 px-4">
                      <div className={styles.skeletonBar} />
                    </td>
                  </tr>
                ))
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className={styles.emptyCard}>
                      <div className={styles.emptyIconCircle}>
                        <Receipt className="w-6 h-6" aria-hidden="true" />
                      </div>
                      <h2 className={styles.emptyTitle}>
                        {searchQuery
                          ? t("billing:list.empty")
                          : t("billing:list.empty")}
                      </h2>
                      {onNewInvoice ? (
                        <button
                          type="button"
                          onClick={onNewInvoice}
                          className={styles.primaryBlackPill}
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>{t("billing:list.new_invoice")}</span>
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                invoices.map((inv, index) => {
                  const balance = balanceOf(inv);
                  return (
                    <tr
                      key={inv.id}
                      role="button"
                      tabIndex={0}
                      aria-label={inv.invoice_number || inv.id}
                      className={[
                        styles.tableRow,
                        animateRows ? styles.rowEnter : "",
                      ].join(" ")}
                      style={
                        animateRows
                          ? {
                              animationDelay: `${Math.min(index, 9) * 20}ms`,
                            }
                          : undefined
                      }
                      onClick={() => onSelectInvoice?.(inv.id)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") {
                          return;
                        }
                        event.preventDefault();
                        onSelectInvoice?.(inv.id);
                      }}
                    >
                      <td className={styles.td}>
                        <span dir="ltr" className={styles.mrn}>
                          {formatInvoiceId(inv)}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={styles.patientName}
                          style={{ whiteSpace: "nowrap" }}
                        >
                          {inv.patient_name || "—"}
                        </span>
                        <span className={styles.patientMeta}>
                          {inv.patient_mrn || "—"}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span className={styles.lastVisit}>
                          {new Date(inv.created_at).toLocaleDateString(
                            "en-GB",
                            {
                              timeZone: "Asia/Karachi",
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            },
                          )}
                        </span>
                      </td>
                      <td className={`${styles.td} ${styles.amountCol}`}>
                        <span
                          className={`${styles.totalAmount} ${styles.moneyMono}`}
                          dir="ltr"
                          style={{ whiteSpace: "nowrap" }}
                        >
                          {inv.total === null || inv.total === undefined
                            ? "—"
                            : formatMoney(Number(inv.total).toFixed(2), "en")}
                        </span>
                        {balance !== null && balance > 0 ? (
                          <span className={styles.balanceLine}>
                            {t("billing:detail.balance_due")}:{" "}
                            <span className={styles.moneyMono}>
                              {formatMoney(balance.toFixed(2), "en")}
                            </span>
                          </span>
                        ) : null}
                      </td>
                      <td className={styles.td}>{statusPill(inv.status)}</td>
                      <td className={styles.tdRight}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectInvoice?.(inv.id);
                          }}
                          className={styles.outlinePill}
                        >
                          <span>{t("billing:list.view")}</span>
                          <ArrowRight
                            className={styles.arrow}
                            aria-hidden="true"
                          />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer info */}
        {!isLoading ? (
          <footer className={styles.tableFooter}>
            <span className="inline-flex items-center gap-2">
              <CreditCard size={14} aria-hidden="true" />
              {t("billing:list.showing", { total: invoices.length })}
            </span>
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                aria-label={t("common:actions.previous")}
                onClick={handlePrevPage}
                disabled={cursorStack.length === 0}
                aria-disabled={cursorStack.length === 0}
                className={styles.pageButton}
              >
                ‹
              </button>
              <button
                type="button"
                aria-label={t("common:actions.next")}
                onClick={handleNextPage}
                disabled={!nextCursor}
                aria-disabled={!nextCursor}
                className={styles.pageButton}
              >
                ›
              </button>
            </span>
          </footer>
        ) : null}
      </div>
    </div>
  );
}

export default InvoicesListScreen;
