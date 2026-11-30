/**
 * Screen 21: Technician Worklist (/worklist).
 * Polished Samples-style UI: KPI row, status tabs, filter card, table card.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  RefreshCw,
  AlertCircle,
  Layers,
  Search,
  Activity,
  Clock,
} from "lucide-react";
import { resultsService } from "./resultsService";
import type { WorklistItem } from "./types";
import { settingsService } from "../settings/settingsService";
import type { Branch } from "../settings/types";
import { sampleService } from "../samples/sampleService";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import {
  SampleKpiRow,
  SampleQueueTabs,
} from "../samples/components";
import styles from "./WorklistScreen.module.css";

const STATUS_TABS = [
  { id: "all", status: "all", labelKey: "tab_all" },
  { id: "awaiting_receipt", status: "awaiting_receipt", labelKey: "tab_awaiting_receipt" },
  { id: "pending_entry", status: "pending_entry", labelKey: "tab_pending_entry" },
  { id: "in_process", status: "in_process", labelKey: "tab_in_process" },
  { id: "rejected", status: "rejected", labelKey: "tab_rejected" },
] as const;

export function WorklistScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const branchFilterId = useId();
  const testFilterId = useId();
  const searchInputId = useId();

  const [items, setItems] = useState<WorklistItem[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receivingId, setReceivingId] = useState<string | null>(null);

  // Filters
  const [branchFilter, setBranchFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [testFilter, setTestFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  const loadData = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const data = await resultsService.getWorklist({
        statusFilter,
      });
      setItems(data);
    } catch (err) {
      setErrorMessage(describeError(err, "results:worklist.load_error"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleReceive = async (sampleId: string) => {
    try {
      setReceivingId(sampleId);
      setErrorMessage(null);
      await sampleService.receiveSample(sampleId);
      await loadData();
    } catch (err) {
      setErrorMessage(describeError(err, "results:worklist.receive_error"));
    } finally {
      setReceivingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    void settingsService
      .getBranches(false)
      .then((list) => {
        if (active && Array.isArray(list)) {
          setBranches(list);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // "/" focuses the worklist search field.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Client-side filtering
  const testOptions = Array.from(
    new Set(items.flatMap((item) => item.tests).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const filteredItems = items.filter((item) => {
    if (branchFilter !== "all" && item.branch_id !== branchFilter) return false;
    if (testFilter !== "all") {
      const match = item.tests.some((testName) =>
        testName.toLowerCase().includes(testFilter.toLowerCase()),
      );
      if (!match) return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchAccession = item.accession_id.toLowerCase().includes(q);
      const matchName = item.patient_name.toLowerCase().includes(q);
      const matchMrn = item.patient_mrn.toLowerCase().includes(q);
      const matchTest = item.tests.some((testName) =>
        testName.toLowerCase().includes(q),
      );
      if (!matchAccession && !matchName && !matchMrn && !matchTest)
        return false;
    }
    return true;
  });

  // KPI counts derived from the full list.
  const totalCount = items.length;
  const awaitingReceiptCount = items.filter(
    (i) => i.status === "awaiting_receipt",
  ).length;
  const pendingEntryCount = items.filter(
    (i) => i.status === "pending_entry" || i.status === "ready",
  ).length;
  const inProcessCount = items.filter((i) => i.status === "in_process").length;
  const longWaitCount = items.filter((i) => {
    const hours = parseInt(i.waiting_time, 10);
    return i.waiting_time.includes("h") && hours >= 2;
  }).length;

  const kpiItems = useMemo(
    () => [
      {
        id: "total",
        label: t("results:worklist.kpi_total"),
        value: totalCount,
        subtitle: t("results:worklist.kpi_total_sub"),
      },
      {
        id: "awaiting_receipt",
        label: t("results:worklist.kpi_awaiting_receipt"),
        value: awaitingReceiptCount,
        subtitle: t("results:worklist.kpi_awaiting_receipt_sub"),
      },
      {
        id: "pending_entry",
        label: t("results:worklist.kpi_pending_entry"),
        value: pendingEntryCount,
        subtitle: t("results:worklist.kpi_pending_entry_sub"),
      },
      {
        id: "long_wait",
        label: t("results:worklist.kpi_long_wait"),
        value: longWaitCount,
        subtitle: t("results:worklist.kpi_long_wait_sub"),
      },
    ],
    [
      totalCount,
      awaitingReceiptCount,
      pendingEntryCount,
      longWaitCount,
      t,
    ],
  );

  const tabs = STATUS_TABS.map((tab) => ({
    id: tab.id,
    label: t(`results:worklist.${tab.labelKey}`),
    count:
      tab.id === "all"
        ? items.length
        : tab.id === "awaiting_receipt"
          ? awaitingReceiptCount
          : tab.id === "pending_entry"
            ? pendingEntryCount
            : tab.id === "in_process"
              ? inProcessCount
              : items.filter((i) => i.status === "rejected").length,
  }));

  const activeTab =
    STATUS_TABS.find((tab) => tab.status === statusFilter)?.id ?? "all";

  const handleTabSelect = (tabId: string) => {
    const tab = STATUS_TABS.find((t) => t.id === tabId);
    if (tab) setStatusFilter(tab.status);
    setErrorMessage(null);
  };

  const handleRefresh = () => {
    void loadData();
  };

  const statusPill = (status: WorklistItem["status"]) => {
    let className = styles.statusBadge;
    let label = "";
    switch (status) {
      case "awaiting_receipt":
        className += ` ${styles.statusAwaitingReceipt}`;
        label = t("results:worklist.badge_awaiting_receipt");
        break;
      case "pending_entry":
      case "ready":
        className += ` ${styles.statusPendingEntry}`;
        label = t("results:worklist.badge_pending_entry");
        break;
      case "in_process":
        className += ` ${styles.statusInProcess}`;
        label = t("common:status.sample.in_process");
        break;
      case "rejected":
        className += ` ${styles.statusRejected}`;
        label = t("results:worklist.status_rejected");
        break;
      default:
        label = status;
    }
    return (
      <span className={className}>
        <span className={styles.statusDot} />
        <span>{label}</span>
      </span>
    );
  };

  return (
    <div className={styles.pageContainer}>
      {/* 1. Header Area */}
      <header className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>{t("results:worklist.title")}</h1>
          <p className={styles.pageSubtitle}>{t("results:worklist.subtitle")}</p>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.telemetryBadge}>
            <span className={styles.telemetryDot} />
            <span>{t("results:worklist.live_telemetry")}</span>
          </span>
        </div>
      </header>

      {/* 2. KPI Row */}
      <SampleKpiRow items={kpiItems} />

      {/* 3. Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className={styles.outlinePill}
          >
            {t("results:retry")}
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("results:worklist.search_placeholder")}
              aria-label={t("results:worklist.search_placeholder")}
              className={styles.searchInput}
              autoComplete="off"
            />
            <span className={styles.shortcutHint} aria-hidden="true">
              /
            </span>
          </div>

          <select
            id={branchFilterId}
            aria-label={t("results:worklist.branch_filter_aria")}
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className={styles.selectDropdown}
          >
            <option value="all">{t("results:worklist.all_branches")}</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </select>

          <select
            id={testFilterId}
            aria-label={t("results:worklist.test_filter_aria")}
            value={testFilter}
            onChange={(e) => setTestFilter(e.target.value)}
            className={styles.selectDropdown}
          >
            <option value="all">{t("results:worklist.all_tests")}</option>
            {testOptions.map((testName) => (
              <option key={testName} value={testName}>
                {testName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRefresh}
            className={styles.outlinePill}
            title={t("results:worklist.refresh_title")}
            aria-label={t("results:worklist.refresh_title")}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* 6. Main Table Card */}
      <div className={styles.tableCard}>
        {loading ? (
          <div className={styles.loadingPanel}>
            <RefreshCw className={styles.loadingSpinner} aria-hidden="true" />
            <span className="text-sm font-medium">
              {t("results:worklist.loading")}
            </span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className={styles.emptyCard}>
            <div className={styles.emptyIconCircle}>
              <Layers className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2 className={styles.emptyTitle}>
              {searchQuery
                ? t("results:worklist.empty_search_title")
                : t("results:worklist.empty_title")}
            </h2>
            <p className={styles.emptySubtitle}>
              {searchQuery
                ? t("results:worklist.empty_search_body")
                : t("results:worklist.empty_body")}
            </p>
          </div>
        ) : (
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead className={styles.tableHead}>
                <tr>
                  <th className={styles.th} scope="col">
                    {t("results:columns.accession")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.patient")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.test")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.collected")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.waiting")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("common:labels.status")}
                  </th>
                  <th className={styles.thRight} scope="col">
                    {t("results:columns.action")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const isLongWaiting =
                    item.waiting_time.includes("h") &&
                    parseInt(item.waiting_time, 10) >= 2;

                  return (
                    <tr key={item.sample_id} className={styles.tableRow}>
                      <td className={styles.td}>
                        <bdi dir="ltr" className={styles.accessionLink}>
                          {item.accession_id}
                        </bdi>
                      </td>
                      <td className={styles.td}>
                        <div className={styles.patientName}>
                          <bdi dir="ltr">{item.patient_name}</bdi>
                        </div>
                        <div className={styles.patientMrn}>
                          <bdi dir="ltr">{item.patient_mrn}</bdi>
                        </div>
                      </td>
                      <td className={styles.td}>
                        {item.tests.length > 0 ? (
                          item.tests.map((testName, idx) => (
                            <span key={idx} className={styles.testChip}>
                              <bdi dir="ltr">{testName}</bdi>
                            </span>
                          ))
                        ) : (
                          <span className={styles.testChip}>—</span>
                        )}
                      </td>
                      <td className={styles.td}>
                        <span className="font-mono text-xs text-slate-500">
                          {item.collected_at ? (
                            <bdi dir="ltr">
                              {new Date(item.collected_at).toLocaleTimeString(
                                [],
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hour12: false,
                                },
                              )}
                            </bdi>
                          ) : (
                            "—"
                          )}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={[
                            styles.waitingPill,
                            isLongWaiting ? styles.waitingPillLong : "",
                          ].join(" ")}
                        >
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <bdi dir="ltr">{item.waiting_time}</bdi>
                        </span>
                      </td>
                      <td className={styles.td}>{statusPill(item.status)}</td>
                      <td className={styles.tdRight}>
                        {item.status === "rejected" ? (
                          <span className={styles.noAction}>—</span>
                        ) : item.status === "awaiting_receipt" ? (
                          <button
                            type="button"
                            onClick={() => handleReceive(item.sample_id)}
                            disabled={receivingId === item.sample_id}
                            className={styles.receiveButton}
                          >
                            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {receivingId === item.sample_id
                                ? t("results:worklist.receiving")
                                : t("results:worklist.receive_sample")}
                            </span>
                          </button>
                        ) : (
                          <Link
                            to={`/results/entry/${item.sample_id}`}
                            className={styles.actionLink}
                          >
                            <span>{t("results:worklist.enter_results")}</span>
                            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer info */}
        {!loading ? (
          <footer className={styles.tableFooter}>
            <span>
              {t("results:worklist.showing", {
                shown: filteredItems.length,
                total: items.length,
              })}
            </span>
            <span className="font-mono text-xs">
              {t("results:worklist.queue_version")}
            </span>
          </footer>
        ) : null}
      </div>
    </div>
  );
}

export default WorklistScreen;
