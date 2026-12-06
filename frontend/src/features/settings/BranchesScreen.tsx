/**
 * Branches (locked Veyla design, Admin Foundation Screen 4).
 *
 * Fixes D3 (removes leaked {{active}} / "1 branches" summary line) and D4
 * (replaces broken bottom protocol card with a 1-line collapsible banner).
 * Cards view is default; detail drawer opens on card/row click; close modal
 * enforces destructive contract (backdrop click never closes) + required reason.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Building2,
  ChevronDown,
  Info,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Search,
  Table2,
  X,
} from "lucide-react";

import { useAuthStore } from "../auth/authStore";
import { useModalContract } from "../controls/modalContract";
import { SaveButton, type SaveButtonState } from "../../components/ui/SaveButton";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { SettingsApiError, settingsService } from "./settingsService";
import type { Branch, BranchOpenWorkDetails, PlanLimitDetails } from "./types";
import styles from "./BranchesScreen.module.css";

const BRANCH_CODE_RE = /^[A-Z0-9]{3}$/;
const TABLE_COL_COUNT = 6;

type FilterTab = "all" | "open" | "closed" | "collection";
type ViewMode = "cards" | "table";

function renderStat(val: number | null | undefined): string {
  return val === null || val === undefined ? "—" : String(val);
}

export const BranchesScreen: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [includeClosed, setIncludeClosed] = useState(false);

  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [protocolOpen, setProtocolOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [closingBranch, setClosingBranch] = useState<Branch | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const addBtnRef = useRef<HTMLButtonElement | null>(null);

  const fetchBranches = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await settingsService.getBranches(
        isOwner ? includeClosed : false,
      );
      setBranches(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t("settings:branches.load_error_title"),
      );
    } finally {
      setLoading(false);
    }
  }, [includeClosed, isOwner, t]);

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "/") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-branch-menu]")) setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  const counts = useMemo(() => {
    const open = branches.filter((b) => b.deleted_at === null);
    const closed = branches.filter((b) => b.deleted_at !== null);
    const testing = open.filter((b) => !b.is_collection_centre);
    const collection = open.filter((b) => b.is_collection_centre);
    return {
      total: branches.length,
      open: open.length,
      closed: closed.length,
      testing: testing.length,
      collection: collection.length,
    };
  }, [branches]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branches.filter((b) => {
      if (filterTab === "open" && b.deleted_at !== null) return false;
      if (filterTab === "closed" && b.deleted_at === null) return false;
      if (filterTab === "collection" && !b.is_collection_centre) return false;
      if (!q) return true;
      return (
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        (b.address ?? "").toLowerCase().includes(q)
      );
    });
  }, [branches, filterTab, searchQuery]);

  const handleReopen = async (branch: Branch): Promise<void> => {
    try {
      const updated = await settingsService.reopenBranch(branch.id);
      setBranches((prev) =>
        prev.map((b) => (b.id === updated.id ? updated : b)),
      );
      if (selectedBranch?.id === updated.id) setSelectedBranch(updated);
      pushSuccessToast(t("settings:branches.toast_reopened"));
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>{t("settings:branches.title")}</h1>
          <p className={styles.pageSubtitle}>
            {t("settings:branches.subtitle")}
          </p>
        </div>

        {isOwner && (
          <button
            ref={addBtnRef}
            type="button"
            className={styles.primaryBtn}
            onClick={() => setIsAddOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            <span>{t("settings:branches.add")}</span>
          </button>
        )}
      </header>

      <section
        className={styles.kpiGrid}
        aria-label={t("settings:branches.title")}
      >
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("settings:branches.metric_total")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.total}</bdi>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("settings:branches.metric_testing")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.testing}</bdi>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("settings:branches.metric_collection")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.collection}</bdi>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("settings:branches.metric_closed")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.closed}</bdi>
          </span>
        </div>
      </section>

      <div className={styles.toolbar}>
        <div className={styles.filterPills} role="tablist">
          {(
            [
              {
                id: "all",
                label: t("settings:branches.tab_all", { n: counts.total }),
              },
              {
                id: "open",
                label: t("settings:branches.tab_open", { n: counts.open }),
              },
              {
                id: "closed",
                label: t("settings:branches.tab_closed", { n: counts.closed }),
              },
              {
                id: "collection",
                label: t("settings:branches.tab_collection", {
                  n: counts.collection,
                }),
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filterTab === item.id}
              className={`${styles.filterPill} ${
                filterTab === item.id ? styles.filterPillActive : ""
              }`}
              onClick={() => setFilterTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className={styles.toolbarRight}>
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon}>
              <Search size={15} aria-hidden="true" />
            </span>
            <input
              ref={searchRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("settings:branches.search_placeholder")}
              aria-label={t("settings:branches.search_placeholder")}
              className={styles.searchInput}
            />
          </div>

          {isOwner && (
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={includeClosed}
                onChange={(e) => setIncludeClosed(e.target.checked)}
              />
              <span>{t("settings:branches.include_closed")}</span>
            </label>
          )}

          <div
            className={styles.viewSeg}
            role="group"
            aria-label={t("settings:branches.view_switcher_aria")}
          >
            <button
              type="button"
              aria-pressed={viewMode === "cards"}
              className={`${styles.viewBtn} ${
                viewMode === "cards" ? styles.viewBtnActive : ""
              }`}
              onClick={() => setViewMode("cards")}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>{t("settings:branches.view_cards")}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "table"}
              className={`${styles.viewBtn} ${
                viewMode === "table" ? styles.viewBtnActive : ""
              }`}
              onClick={() => setViewMode("table")}
            >
              <Table2 size={14} aria-hidden="true" />
              <span>{t("settings:branches.view_table")}</span>
            </button>
          </div>
        </div>
      </div>

      <div className={styles.protocolBanner}>
        <button
          type="button"
          className={styles.protocolTrigger}
          aria-expanded={protocolOpen}
          onClick={() => setProtocolOpen((v) => !v)}
        >
          <span className={styles.protocolTriggerLeft}>
            <Info size={15} aria-hidden="true" />
            <span>{t("settings:branches.protocol_toggle")}</span>
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            style={{
              transform: protocolOpen ? "rotate(180deg)" : undefined,
            }}
          />
        </button>
        {protocolOpen && (
          <p className={styles.protocolText}>
            {t("settings:branches.protocol_short")}
          </p>
        )}
      </div>

      {loadError && (
        <div className={styles.errorBox} role="alert">
          {loadError}
        </div>
      )}

      {loading && branches.length === 0 ? (
        viewMode === "table" ? (
          <div className={styles.tableCard}>
            <table className={styles.table}>
              <tbody>
                <tr>
                  <td colSpan={TABLE_COL_COUNT}>{t("common:empty.loading")}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.cardsGrid} aria-busy="true">
            <div className={styles.skeletonCard} />
            <div className={styles.skeletonCard} />
            <div className={styles.skeletonCard} />
          </div>
        )
      ) : filtered.length === 0 ? (
        <section className={styles.emptyCard}>
          <Building2 size={28} aria-hidden="true" />
          <h2 className={styles.emptyTitle}>
            {t("settings:branches.empty_title")}
          </h2>
          <p className={styles.emptyBody}>
            {searchQuery.trim()
              ? t("settings:branches.empty_search", { query: searchQuery })
              : t("settings:branches.empty_none")}
          </p>
          {isOwner && branches.length === 0 && (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => setIsAddOpen(true)}
            >
              <Plus size={16} aria-hidden="true" />
              <span>{t("settings:branches.add_first")}</span>
            </button>
          )}
        </section>
      ) : viewMode === "cards" ? (
        <div className={styles.cardsGrid}>
          {filtered.map((branch) => {
            const isClosed = branch.deleted_at !== null;
            return (
              <article
                key={branch.id}
                className={styles.branchCard}
                onClick={() => setSelectedBranch(branch)}
              >
                <div className={styles.cardTop}>
                  <div>
                    <div className={styles.branchCode}>
                      <bdi dir="ltr">{branch.code}</bdi>
                    </div>
                    <h2 className={styles.branchName}>{branch.name}</h2>
                  </div>

                  {isOwner && (
                    <div
                      className={styles.menuWrap}
                      data-branch-menu
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className={styles.menuBtn}
                        aria-label={`${branch.code} ${t("common:labels.actions")}`}
                        aria-expanded={openMenuId === branch.id}
                        onClick={() =>
                          setOpenMenuId((cur) =>
                            cur === branch.id ? null : branch.id,
                          )
                        }
                      >
                        <MoreHorizontal size={18} aria-hidden="true" />
                      </button>
                      {openMenuId === branch.id && (
                        <div className={styles.menuDropdown} role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className={styles.menuItem}
                            onClick={() => {
                              setOpenMenuId(null);
                              setEditingBranch(branch);
                            }}
                          >
                            {t("settings:branches.edit")}
                          </button>
                          {isClosed ? (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.menuItem}
                              onClick={() => {
                                setOpenMenuId(null);
                                void handleReopen(branch);
                              }}
                            >
                              {t("settings:branches.reopen")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              role="menuitem"
                              className={`${styles.menuItem} ${styles.menuItemDanger}`}
                              onClick={() => {
                                setOpenMenuId(null);
                                setClosingBranch(branch);
                              }}
                            >
                              {t("settings:branches.close")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className={styles.chipsRow}>
                  <span className={styles.typeChip}>
                    {branch.is_collection_centre
                      ? t("settings:branches.badge_collection")
                      : t("settings:branches.badge_testing")}
                  </span>
                  <span
                    className={`${styles.statusPill} ${
                      isClosed ? styles.statusClosed : styles.statusOpen
                    }`}
                  >
                    <span className={styles.statusDot} aria-hidden="true" />
                    <span>
                      {isClosed
                        ? t("settings:branches.status_closed")
                        : t("settings:branches.status_open")}
                    </span>
                  </span>
                </div>

                {branch.address ? (
                  <p className={styles.addressLine}>{branch.address}</p>
                ) : (
                  <p className={styles.addressMuted}>
                    {t("settings:branches.no_address")}
                    {isOwner
                      ? ` · ${t("settings:branches.address_edit_hint")}`
                      : ""}
                  </p>
                )}

                <div className={styles.cardStats}>
                  <div className={styles.statItem}>
                    <span className={styles.statLabel}>
                      {t("settings:branches.samples_today")}
                    </span>
                    <span className={styles.statValue}>
                      <bdi dir="ltr">{renderStat(branch.samples_today)}</bdi>
                    </span>
                  </div>
                  <div className={styles.statItem}>
                    <span className={styles.statLabel}>
                      {t("settings:branches.staff_count")}
                    </span>
                    <span className={styles.statValue}>
                      <bdi dir="ltr">{renderStat(branch.staff_count)}</bdi>
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className={styles.tableCard}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("settings:branches.col_code")}</th>
                <th scope="col">{t("settings:branches.col_name")}</th>
                <th scope="col">{t("settings:branches.col_type")}</th>
                <th scope="col">{t("settings:branches.col_status")}</th>
                <th scope="col">{t("settings:branches.col_samples_today")}</th>
                <th scope="col">{t("settings:branches.col_actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={TABLE_COL_COUNT}>
                    {t("settings:branches.empty_title")}
                  </td>
                </tr>
              ) : (
                filtered.map((branch) => {
                  const isClosed = branch.deleted_at !== null;
                  return (
                    <tr
                      key={branch.id}
                      className={styles.tableRow}
                      onClick={() => setSelectedBranch(branch)}
                    >
                      <td className={styles.monoCode}>
                        <bdi dir="ltr">{branch.code}</bdi>
                      </td>
                      <td>{branch.name}</td>
                      <td>
                        {branch.is_collection_centre
                          ? t("settings:branches.badge_collection")
                          : t("settings:branches.badge_testing")}
                      </td>
                      <td>
                        <span
                          className={`${styles.statusPill} ${
                            isClosed ? styles.statusClosed : styles.statusOpen
                          }`}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {isClosed
                              ? t("settings:branches.status_closed")
                              : t("settings:branches.status_open")}
                          </span>
                        </span>
                      </td>
                      <td>
                        <bdi dir="ltr">{renderStat(branch.samples_today)}</bdi>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {isOwner ? (
                          <div className={styles.rowActions}>
                            <button
                              type="button"
                              className={styles.neutralBtn}
                              onClick={() => setEditingBranch(branch)}
                            >
                              {t("settings:branches.edit")}
                            </button>
                            {isClosed ? (
                              <button
                                type="button"
                                className={styles.neutralBtn}
                                onClick={() => void handleReopen(branch)}
                              >
                                {t("settings:branches.reopen")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.dangerOutlineBtn}
                                onClick={() => setClosingBranch(branch)}
                              >
                                {t("settings:branches.close")}
                              </button>
                            )}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {selectedBranch && (
        <BranchDetailDrawer
          branch={selectedBranch}
          isOwner={isOwner}
          onClose={() => setSelectedBranch(null)}
          onEdit={() => {
            const b = selectedBranch;
            setSelectedBranch(null);
            setEditingBranch(b);
          }}
          onReopen={() => void handleReopen(selectedBranch)}
        />
      )}

      {(isAddOpen || editingBranch) && (
        <BranchFormModal
          branch={editingBranch}
          exampleCode={branches[0]?.code || "HQ1"}
          onClose={() => {
            setIsAddOpen(false);
            setEditingBranch(null);
          }}
          triggerRef={editingBranch ? undefined : addBtnRef}
          onSaved={(saved, created) => {
            setIsAddOpen(false);
            setEditingBranch(null);
            setBranches((prev) =>
              created
                ? [...prev, saved]
                : prev.map((b) => (b.id === saved.id ? saved : b)),
            );
            pushSuccessToast(
              created
                ? t("settings:branches.toast_created")
                : t("settings:branches.toast_updated"),
            );
          }}
        />
      )}

      {closingBranch && (
        <CloseBranchModal
          branch={closingBranch}
          onClose={() => setClosingBranch(null)}
          onClosed={(updated) => {
            setClosingBranch(null);
            setBranches((prev) =>
              includeClosed
                ? prev.map((b) => (b.id === updated.id ? updated : b))
                : prev.filter((b) => b.id !== updated.id),
            );
            pushSuccessToast(t("settings:branches.toast_closed"));
          }}
        />
      )}
    </div>
  );
};

function BranchDetailDrawer({
  branch,
  isOwner,
  onClose,
  onEdit,
  onReopen,
}: {
  branch: Branch;
  isOwner: boolean;
  onClose: () => void;
  onEdit: () => void;
  onReopen: () => void;
}): React.ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef);
  const isClosed = branch.deleted_at !== null;

  return (
    <div
      className={styles.drawerBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${branch.code} ${branch.name}`}
        className={styles.drawerPanel}
      >
        <div className={styles.drawerHeader}>
          <div>
            <div className={styles.branchCode}>
              <bdi dir="ltr">{branch.code}</bdi>
            </div>
            <h2 className={styles.modalTitle}>{branch.name}</h2>
          </div>
          <button
            type="button"
            className={styles.modalCloseBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.chipsRow}>
          <span className={styles.typeChip}>
            {branch.is_collection_centre
              ? t("settings:branches.badge_collection")
              : t("settings:branches.badge_testing")}
          </span>
          <span
            className={`${styles.statusPill} ${
              isClosed ? styles.statusClosed : styles.statusOpen
            }`}
          >
            <span className={styles.statusDot} aria-hidden="true" />
            <span>
              {isClosed
                ? t("settings:branches.status_closed")
                : t("settings:branches.status_open")}
            </span>
          </span>
        </div>

        <div className={styles.drawerFieldList}>
          <div>
            <div className={styles.drawerFieldLabel}>
              {t("settings:branches.address_label")}
            </div>
            <p className={styles.drawerFieldVal}>
              {branch.address || t("settings:branches.not_recorded")}
            </p>
          </div>
          <div>
            <div className={styles.drawerFieldLabel}>
              {t("settings:branches.phone_label")}
            </div>
            <p className={styles.drawerFieldVal}>
              {branch.phone ? (
                <bdi dir="ltr">{branch.phone}</bdi>
              ) : (
                t("settings:branches.not_recorded")
              )}
            </p>
          </div>
          <div>
            <div className={styles.drawerFieldLabel}>
              {t("settings:branches.samples_today")}
            </div>
            <p className={styles.drawerFieldVal}>
              <bdi dir="ltr">{renderStat(branch.samples_today)}</bdi>
            </p>
          </div>
          <div>
            <div className={styles.drawerFieldLabel}>
              {t("settings:branches.staff_count")}
            </div>
            <p className={styles.drawerFieldVal}>
              <bdi dir="ltr">{renderStat(branch.staff_count)}</bdi>
            </p>
            <p className={styles.helpText}>
              {t("settings:branches.staff_roster_hint")}
            </p>
          </div>
        </div>

        <div className={styles.drawerSection}>
          <div className={styles.drawerFieldLabel}>
            {t("settings:branches.policy_title")}
          </div>
          <p className={styles.protocolText}>
            <Trans
              i18nKey="settings:branches.policy_body"
              values={{ example: branch.code || "HQ1" }}
              components={{
                code: <code dir="ltr" className={styles.monoCode} />,
              }}
            />
          </p>
        </div>

        {isOwner && (
          <div className={styles.modalActions}>
            <button
              type="button"
              className={styles.neutralBtn}
              onClick={onEdit}
            >
              {t("settings:branches.edit")}
            </button>
            {isClosed && (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={onReopen}
              >
                {t("settings:branches.reopen")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function BranchFormModal({
  branch,
  exampleCode,
  onClose,
  onSaved,
  triggerRef,
}: {
  branch: Branch | null;
  exampleCode: string;
  onClose: () => void;
  onSaved: (branch: Branch, created: boolean) => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}): React.ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const isEdit = branch !== null;
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef, triggerRef);

  const [code, setCode] = useState(branch?.code ?? "");
  const [name, setName] = useState(branch?.name ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [isCollection, setIsCollection] = useState(
    branch?.is_collection_centre ?? false,
  );
  const [saveState, setSaveState] = useState<SaveButtonState>("idle");
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanCode || !cleanName) {
      setError(t("settings:branches.error_required"));
      return;
    }
    if (!BRANCH_CODE_RE.test(cleanCode)) {
      setError(
        isEdit
          ? t("settings:branches.error_invalid_code_edit")
          : t("settings:branches.error_invalid_code_add", {
              example: exampleCode,
            }),
      );
      return;
    }

    if (savedTimerRef.current !== null) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setSaveState("saving");
    try {
      if (isEdit && branch) {
        const updated = await settingsService.updateBranch(branch.id, {
          code: cleanCode,
          name: cleanName,
          address: address.trim() || null,
          phone: phone.trim() || null,
          is_collection_centre: isCollection,
        });
        setSaveState("saved");
        savedTimerRef.current = setTimeout(() => {
          setSaveState("idle");
        }, 1600);
        onSaved(updated, false);
      } else {
        const created = await settingsService.createBranch({
          code: cleanCode,
          name: cleanName,
          address: address.trim() || null,
          phone: phone.trim() || null,
          is_collection_centre: isCollection,
        });
        setSaveState("saved");
        savedTimerRef.current = setTimeout(() => {
          setSaveState("idle");
        }, 1600);
        onSaved(created, true);
      }
    } catch (err) {
      setSaveState("idle");
      if (err instanceof SettingsApiError) {
        if (err.code === "plan_limit_reached") {
          const det = err.details as PlanLimitDetails | null;
          setError(
            det?.plan_limit !== undefined
              ? t("settings:branches.error_plan_limit", {
                  limit: det.plan_limit,
                  current: det.current_count ?? "?",
                })
              : err.message,
          );
        } else if (err.code === "branch_code_immutable") {
          setError(t("settings:branches.error_code_immutable"));
        } else if (err.code === "duplicate_branch_code") {
          setError(
            t("settings:branches.error_duplicate_code", { code: cleanCode }),
          );
        } else {
          setError(err.message);
        }
      } else {
        setError(t("common:errors.generic"));
      }
    }
  };

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          isEdit && branch
            ? t("settings:branches.modal_edit_title", { name: branch.name })
            : t("settings:branches.modal_add_title")
        }
        className={styles.modalPanel}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>
            {isEdit && branch
              ? t("settings:branches.modal_edit_title", { name: branch.name })
              : t("settings:branches.modal_add_title")}
          </h2>
          <button
            type="button"
            className={styles.modalCloseBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={styles.formStack}>
          <div>
            <label htmlFor="branch-code" className={styles.fieldLabel}>
              {isEdit
                ? t("settings:branches.code_label_edit")
                : t("settings:branches.code_label_add")}
            </label>
            <input
              id="branch-code"
              type="text"
              maxLength={3}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t("settings:branches.code_placeholder", {
                example: exampleCode,
              })}
              className={`${styles.fieldInput} ${styles.fieldInputMono}`}
            />
            <p className={styles.helpText}>
              {isEdit
                ? t("settings:branches.code_note_edit")
                : t("settings:branches.code_help", { example: exampleCode })}
            </p>
          </div>

          <div>
            <label htmlFor="branch-name" className={styles.fieldLabel}>
              {t("settings:branches.name_label")}
            </label>
            <input
              id="branch-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("settings:branches.name_placeholder")}
              className={styles.fieldInput}
            />
          </div>

          <div>
            <label htmlFor="branch-address" className={styles.fieldLabel}>
              {t("settings:branches.address_label")}
            </label>
            <input
              id="branch-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("settings:branches.address_placeholder")}
              className={styles.fieldInput}
            />
          </div>

          <div>
            <label htmlFor="branch-phone" className={styles.fieldLabel}>
              {t("settings:branches.phone_label")}
            </label>
            <input
              id="branch-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("settings:branches.phone_placeholder")}
              className={styles.fieldInput}
            />
          </div>

          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={isCollection}
              onChange={(e) => setIsCollection(e.target.checked)}
            />
            <span>{t("settings:branches.is_collection")}</span>
          </label>

          {error && (
            <div className={styles.errorBox} role="alert">
              {error}
            </div>
          )}

          <div className={styles.modalActions}>
            <button
              type="button"
              className={styles.neutralBtn}
              onClick={onClose}
            >
              {t("common:actions.cancel")}
            </button>
            <SaveButton
              type="submit"
              state={saveState}
              label={
                isEdit
                  ? t("settings:branches.save_changes")
                  : t("settings:branches.create")
              }
              savingLabel={t("common:actions.saving")}
              savedLabel={t("common:actions.saved")}
            />
          </div>
        </form>
      </div>
    </div>
  );
}

function CloseBranchModal({
  branch,
  onClose,
  onClosed,
}: {
  branch: Branch;
  onClose: () => void;
  onClosed: (branch: Branch) => void;
}): React.ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  // Destructive modal contract: Escape/X/Cancel close, backdrop NEVER closes.
  useModalContract(true, onClose, panelRef);

  const [reason, setReason] = useState("");
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<BranchOpenWorkDetails | null>(null);

  const handleConfirm = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setBlockers(null);
    if (!reason.trim()) {
      setError(t("settings:branches.close_reason_required"));
      return;
    }
    setClosing(true);
    try {
      const updated = await settingsService.closeBranch(
        branch.id,
        reason.trim(),
      );
      onClosed(updated);
    } catch (err) {
      if (err instanceof SettingsApiError) {
        if (err.code === "branch_has_open_work") {
          setError(t("settings:branches.error_open_work"));
          setBlockers((err.details as BranchOpenWorkDetails) ?? null);
        } else {
          setError(err.message);
        }
      } else {
        setError(t("common:errors.generic"));
      }
    } finally {
      setClosing(false);
    }
  };

  return (
    <div className={styles.modalBackdrop}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("settings:branches.modal_close_title", {
          name: branch.name,
          code: branch.code,
        })}
        className={styles.modalPanel}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>
            {t("settings:branches.modal_close_title", {
              name: branch.name,
              code: branch.code,
            })}
          </h2>
          <button
            type="button"
            className={styles.modalCloseBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className={styles.formStack}>
          <p className={styles.helpText}>{t("settings:branches.close_help")}</p>

          <div>
            <label htmlFor="close-branch-reason" className={styles.fieldLabel}>
              {t("settings:branches.close_reason_label")}
            </label>
            <textarea
              id="close-branch-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("settings:branches.close_reason_placeholder")}
              className={styles.fieldTextarea}
            />
          </div>

          {error && (
            <div className={styles.errorBox} role="alert">
              {error}
            </div>
          )}

          {blockers && (
            <div className={styles.blockerBox}>
              <strong>{t("settings:branches.blocker_title")}</strong>
              <ul>
                {typeof blockers.samples_held === "number" && (
                  <li>
                    <bdi dir="ltr">{blockers.samples_held}</bdi>{" "}
                    {t("settings:branches.blocker_samples")}
                  </li>
                )}
                {typeof blockers.open_transfers_in === "number" && (
                  <li>
                    <bdi dir="ltr">{blockers.open_transfers_in}</bdi>{" "}
                    {t("settings:branches.blocker_in")}
                  </li>
                )}
                {typeof blockers.open_transfers_out === "number" && (
                  <li>
                    <bdi dir="ltr">{blockers.open_transfers_out}</bdi>{" "}
                    {t("settings:branches.blocker_out")}
                  </li>
                )}
              </ul>
              <p className={styles.helpText}>
                {t("settings:branches.blocker_hint")}
              </p>
            </div>
          )}

          <div className={styles.modalActions}>
            <button
              type="button"
              className={styles.neutralBtn}
              onClick={onClose}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={closing}
              className={styles.dangerBtn}
            >
              {closing
                ? t("settings:branches.closing")
                : t("settings:branches.confirm_close")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
