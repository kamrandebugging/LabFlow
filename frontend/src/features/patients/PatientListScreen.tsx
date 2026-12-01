import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  Plus,
  RefreshCw,
  Search,
  User,
  X,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import { formatDate } from "../../lib/format";
import { patientService } from "./patientService";
import { settingsService } from "../settings/settingsService";
import { usePatientsDrawer } from "./patientsDrawerContext";
import { RegisterDrawerHost } from "./PatientDrawerHost";
import { calculatePatientAge } from "./patientAge";
import type { PatientSummary } from "./types";
import type { Branch } from "../settings/types";
import { SampleKpiRow, SampleQueueTabs } from "../samples/components";
import styles from "./PatientListScreen.module.css";

interface PatientListScreenProps {
  /**
   * Retained for host compatibility: when it is provided the user is allowed
   * to register a patient. The registration itself now happens in the Veyla
   * side drawer so the list keeps its scroll position, search query and
   * filters while a patient is being registered.
   */
  onNewPatient?: () => void;
  onSelectPatient?: (patientId: string) => void;
  service?: typeof patientService;
}

function isToday(dateString?: string | null): boolean {
  if (!dateString) return false;
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  return (
    d.getDate() === today.getDate() &&
    d.getMonth() === today.getMonth() &&
    d.getFullYear() === today.getFullYear()
  );
}

export const PatientListScreen: React.FC<PatientListScreenProps> = ({
  onNewPatient,
  onSelectPatient,
  service = patientService,
}) => {
  const { t } = useTranslation(["patients", "common"]);
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [activeTab, setActiveTab] = useState<string>("all_patients");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // First successful load only: rows fade + slide up once. Search and filter
  // swaps stay instant and never replay the stagger.
  const [animateRows, setAnimateRows] = useState(false);
  const entrancePlayed = useRef(false);

  // Veyla side drawers are owned by the tenant shell so exactly one panel
  // exists at a time, outside the animated page layers.
  const {
    hasProvider,
    openRegister,
    setRegisterTrigger,
    registerRevision,
    openDetail,
    setDetailTrigger,
  } = usePatientsDrawer();

  // Standalone render (no tenant shell): the same drawer is mounted locally so
  // the page still works on its own. The shell path never uses this.
  const [localRegisterOpen, setLocalRegisterOpen] = useState(false);
  const localTriggerRef = useRef<HTMLElement | null>(null);
  const usesLocalDrawer = !hasProvider;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const newPatientButtonRef = useRef<HTMLButtonElement | null>(null);
  const searchInputId = useId();
  const branchSelectId = useId();

  const fetchPatients = useCallback(
    async (query?: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await service.listPatients({
          q: query,
          branchId: selectedBranch === "all" ? undefined : selectedBranch,
        });
        setPatients(data);
      } catch (err: unknown) {
        setError(
          err && typeof err === "object" && ("code" in err || "status" in err)
            ? messageForError(err, t)
            : t("patients:list.errors.load"),
        );
      } finally {
        setIsLoading(false);
      }
    },
    [service, t, selectedBranch],
  );

  useEffect(() => {
    fetchPatients(searchQuery);
  }, [fetchPatients, searchQuery]);

  useEffect(() => {
    let active = true;
    void settingsService
      .getBranches(false)
      .then((list) => {
        if (active && Array.isArray(list)) setBranches(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Patient rows enter once, on the first load after mount.
  useEffect(() => {
    if (isLoading || entrancePlayed.current) return;
    entrancePlayed.current = true;
    setAnimateRows(true);
    const timer = window.setTimeout(() => setAnimateRows(false), 600);
    return () => window.clearTimeout(timer);
  }, [isLoading]);

  // Register the "New patient" button as the drawer's focus-return target.
  useEffect(() => {
    localTriggerRef.current = newPatientButtonRef.current;
    setRegisterTrigger(newPatientButtonRef.current);
  }, [setRegisterTrigger]);

  // A successful registration refreshes the list behind the drawer; its
  // scroll position, search query and filters are untouched.
  useEffect(() => {
    if (registerRevision === 0) return;
    void fetchPatients(searchQuery);
  }, [registerRevision, fetchPatients, searchQuery]);

  // "/" focuses the patient search field. Local to this screen.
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

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
  };

  const openRegisterDrawer = () => {
    if (usesLocalDrawer) {
      setLocalRegisterOpen(true);
      return;
    }
    openRegister();
  };

  // Opening a record keeps the list mounted behind the drawer: scroll
  // position, search query and filters are preserved.
  const openPatient = (patientId: string, trigger: HTMLElement | null) => {
    setDetailTrigger(trigger);
    openDetail(patientId);
    onSelectPatient?.(patientId);
  };

  const formatSex = (sex?: string) => {
    if (sex === "M") return t("patients:sex.male");
    if (sex === "F") return t("patients:sex.female");
    if (sex === "O") return t("patients:sex.other");
    return sex || t("patients:sex.unknown");
  };

  const sortedPatients = React.useMemo(() => {
    const list = [...patients];
    list.sort((a, b) => {
      const aTime = new Date(a.created_at).getTime();
      const bTime = new Date(b.created_at).getTime();
      return sortOrder === "newest" ? bTime - aTime : aTime - bTime;
    });
    return list;
  }, [patients, sortOrder]);

  const filteredPatients = React.useMemo(() => {
    if (activeTab === "with_visits") {
      return sortedPatients.filter((p) => p.last_visit);
    }
    if (activeTab === "cross_branch") {
      return sortedPatients.filter((p) => p.is_cross_branch);
    }
    return sortedPatients;
  }, [sortedPatients, activeTab]);

  const totalCount = patients.length;
  const newTodayCount = patients.filter((p) => isToday(p.created_at)).length;
  const withVisitsCount = patients.filter((p) => p.last_visit).length;
  const crossBranchCount = patients.filter((p) => p.is_cross_branch).length;

  const kpiItems = [
    {
      id: "total",
      label: t("patients:kpi.total_patients"),
      value: totalCount,
      subtitle: t("patients:kpi.total_sub"),
    },
    {
      id: "new_today",
      label: t("patients:kpi.new_today"),
      value: newTodayCount,
      subtitle: t("patients:kpi.new_today_sub"),
    },
    {
      id: "with_visits",
      label: t("patients:kpi.with_visits"),
      value: withVisitsCount,
      subtitle: t("patients:kpi.with_visits_sub"),
    },
    {
      id: "cross_branch",
      label: t("patients:kpi.cross_branch"),
      value: crossBranchCount,
      subtitle: t("patients:kpi.cross_branch_sub"),
    },
  ];

  const tabs = [
    {
      id: "all_patients",
      label: t("patients:tabs.all_patients"),
      count: totalCount,
    },
    {
      id: "with_visits",
      label: t("patients:tabs.with_visits"),
      count: withVisitsCount,
    },
    {
      id: "cross_branch",
      label: t("patients:tabs.cross_branch"),
      count: crossBranchCount,
    },
  ];

  return (
    <div className={styles.pageContainer}>
      {/* 1. Header Area */}
      <header className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>{t("common:nav.patients")}</h1>
          <p className={styles.pageSubtitle}>{t("patients:list.subtitle")}</p>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.syncBadge}>
            <CircleCheck className={styles.syncIcon} aria-hidden="true" />
            {t("patients:list.branch_sync_active")}
          </span>
          {onNewPatient ? (
            <button
              type="button"
              ref={newPatientButtonRef}
              onClick={openRegisterDrawer}
              className={styles.primaryBlackPill}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t("patients:list.new_patient")}</span>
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
          className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => fetchPatients(searchQuery)}
            aria-label={t("patients:list.retry")}
            className="text-red-500 hover:text-red-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4. Queue Tabs */}
      <SampleQueueTabs
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={(tabId) => {
          setActiveTab(tabId);
          setError(null);
        }}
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
              onChange={handleSearchChange}
              placeholder={t("patients:list.search_placeholder")}
              aria-label={t("patients:list.search_placeholder")}
              className={styles.searchInput}
              autoComplete="off"
            />
            <span className={styles.shortcutHint} aria-hidden="true">
              /
            </span>
          </div>

          <select
            id={branchSelectId}
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className={styles.selectDropdown}
            aria-label={t(
              "patients:list.branch_filter_aria",
              "Filter by branch",
            )}
          >
            <option value="all">
              {t("patients:list.all_branches", "All branches")}
            </option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={sortOrder}
            onChange={(e) =>
              setSortOrder(e.target.value as "newest" | "oldest")
            }
            className={styles.selectDropdown}
            aria-label={t("patients:list.sort_aria", "Sort order")}
          >
            <option value="newest">
              {t("patients:list.newest_first", "Newest first")}
            </option>
            <option value="oldest">
              {t("patients:list.oldest_first", "Oldest first")}
            </option>
          </select>

          <button
            type="button"
            onClick={() => fetchPatients(searchQuery)}
            className={styles.outlinePill}
            title={t("patients:list.refresh_aria")}
            aria-label={t("patients:list.refresh_aria")}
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
          <table className={styles.table} data-testid="patient-table">
            <thead className={styles.tableHead}>
              <tr>
                <th scope="col" className={styles.th}>
                  {t("patients:list.col_patient")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("patients:mrn")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("common:labels.phone")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("patients:list.col_branch")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("patients:list.col_last_visit")}
                </th>
                <th scope="col" className={styles.thRight}>
                  {t("common:labels.actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                /* Flat grey skeleton rows. Strictly no shimmer. */
                [0, 1, 2, 3].map((row) => (
                  <tr key={row} className={styles.skeletonRow}>
                    <td colSpan={6} className="py-4 px-4">
                      <div className={styles.skeletonBar} />
                    </td>
                  </tr>
                ))
              ) : filteredPatients.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className={styles.emptyCard}>
                      <div className={styles.emptyIconCircle}>
                        <User className="w-6 h-6" aria-hidden="true" />
                      </div>
                      <h2 className={styles.emptyTitle}>
                        {searchQuery
                          ? t("patients:list.empty_title")
                          : activeTab === "with_visits"
                            ? t(
                                "patients:list.no_visits_title",
                                "No patients with visits",
                              )
                            : activeTab === "cross_branch"
                              ? t(
                                  "patients:list.no_cross_branch_title",
                                  "No cross-branch patients",
                                )
                              : t("patients:list.empty_title")}
                      </h2>
                      <p className={styles.emptySubtitle}>
                        {searchQuery
                          ? t("patients:list.empty_search")
                          : onNewPatient
                            ? t("patients:list.empty_first")
                            : t("patients:list.empty_scope")}
                      </p>
                      {onNewPatient &&
                      activeTab === "all_patients" &&
                      !searchQuery ? (
                        <button
                          type="button"
                          onClick={openRegisterDrawer}
                          className={styles.primaryBlackPill}
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>{t("patients:register.title")}</span>
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredPatients.map((patient, index) => {
                  const age = calculatePatientAge(
                    patient.date_of_birth,
                    patient.year_of_birth,
                  );
                  return (
                    <tr
                      key={patient.id}
                      role="button"
                      tabIndex={0}
                      aria-label={patient.name}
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
                      onClick={(event) =>
                        openPatient(patient.id, event.currentTarget)
                      }
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") {
                          return;
                        }
                        event.preventDefault();
                        openPatient(patient.id, event.currentTarget);
                      }}
                    >
                      <td className={styles.td}>
                        <span className={styles.patientName}>
                          {patient.name}
                        </span>
                        <span className={styles.patientMeta}>
                          {age !== null
                            ? `${t("patients:list.age_years", { age })} · `
                            : ""}
                          {formatSex(patient.sex)}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span dir="ltr" className={styles.mrn}>
                          {patient.mrn}
                        </span>
                      </td>
                      <td className={styles.td}>
                        {patient.phone ? (
                          <bdi dir="ltr" className={styles.phone}>
                            {patient.phone}
                          </bdi>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={styles.td}>
                        {patient.is_cross_branch ? (
                          <span className={styles.branchBadge}>
                            <AlertTriangle
                              className={styles.branchIcon}
                              aria-hidden="true"
                            />
                            {t("patients:list.cross_branch")}
                          </span>
                        ) : (
                          patient.branch_name || "—"
                        )}
                      </td>
                      <td className={styles.td}>
                        <span className={styles.lastVisit}>
                          {patient.last_visit
                            ? formatDate(patient.last_visit)
                            : "—"}
                        </span>
                      </td>
                      <td className={styles.tdRight}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPatient(
                              patient.id,
                              e.currentTarget.closest("tr"),
                            );
                          }}
                          className={styles.outlinePill}
                        >
                          <span>{t("common:actions.view")}</span>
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
        <footer className={styles.tableFooter}>
          <span>
            {t("patients:list.showing", {
              total: filteredPatients.length,
              defaultValue: `Showing ${filteredPatients.length} patients`,
            })}
          </span>
          <span className="font-mono text-xs">
            {t("patients:list.iso_compliant", "ISO 15189 demographics vault")}
          </span>
        </footer>
      </div>

      {usesLocalDrawer ? (
        <RegisterDrawerHost
          open={localRegisterOpen}
          triggerRef={localTriggerRef}
          onClose={() => setLocalRegisterOpen(false)}
          onRegistered={() => void fetchPatients(searchQuery)}
        />
      ) : null}
    </div>
  );
};
export default PatientListScreen;
