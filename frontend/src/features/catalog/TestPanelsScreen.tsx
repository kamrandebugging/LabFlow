import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Square,
  Tag,
  X,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import { formatMoney } from "../../lib/format";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import type {
  DiagnosticPanel,
  DiagnosticTest,
  PanelCreateInput,
} from "./types";
import styles from "./TestPanelsScreen.module.css";

const SEARCH_DEBOUNCE_MS = 300;

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
}

interface PanelKpiCardProps {
  label: string;
  value: string | number;
  toneClass?: string;
}

function PanelKpiCard({
  label,
  value,
  toneClass = "",
}: PanelKpiCardProps): JSX.Element {
  return (
    <div className={styles.kpiCard}>
      <p className={styles.kpiLabel}>{label}</p>
      <p className={`${styles.kpiValue} ${toneClass}`.trim()}>
        <bdi dir="ltr">{value}</bdi>
      </p>
    </div>
  );
}

interface TestPanelsScreenProps {
  onSwitchToTests?: () => void;
  service?: typeof catalogService;
}

export function TestPanelsScreen({
  onSwitchToTests,
  service = catalogService,
}: TestPanelsScreenProps): JSX.Element {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const [panels, setPanels] = useState<DiagnosticPanel[]>([]);
  const [availableTests, setAvailableTests] = useState<DiagnosticTest[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "INACTIVE"
  >("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedPanelId, setExpandedPanelId] = useState<string | null>(null);

  // Create Panel Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmDeactivatePanel, setConfirmDeactivatePanel] =
    useState<DiagnosticPanel | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [newPrice, setNewPrice] = useState("");
  const [testSearchInModal, setTestSearchInModal] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const createModalRef = useRef<HTMLDivElement>(null);
  const confirmModalRef = useRef<HTMLDivElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  // Debounce search query (300 ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // '/' focuses search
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
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const fetchPanelsAndTests = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [panelsData, testsData] = await Promise.all([
        service.listPanels({ q: debouncedSearch || undefined }),
        service.listTests({ isActive: true }),
      ]);
      setPanels(panelsData);
      setAvailableTests(testsData);
    } catch (err: unknown) {
      setError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:panels.load_failed"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, service, t]);

  useEffect(() => {
    void fetchPanelsAndTests();
  }, [fetchPanelsAndTests]);

  const activeModal = isModalOpen
    ? "create"
    : confirmDeactivatePanel
      ? "confirm"
      : null;

  const closeActiveModal = useCallback(() => {
    if (isModalOpen) {
      setIsModalOpen(false);
    } else if (confirmDeactivatePanel) {
      setConfirmDeactivatePanel(null);
    }
  }, [confirmDeactivatePanel, isModalOpen]);

  useEffect(() => {
    if (!activeModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const container =
      activeModal === "create"
        ? createModalRef.current
        : confirmModalRef.current;
    if (container) {
      const focusables = getFocusableElements(container);
      focusables[0]?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeActiveModal();
        return;
      }
      if (e.key === "Tab" && container) {
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      lastTriggerRef.current?.focus();
    };
  }, [activeModal, closeActiveModal]);

  const filteredPanels = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return panels.filter((panel) => {
      if (statusFilter === "ACTIVE" && !panel.is_active) return false;
      if (statusFilter === "INACTIVE" && panel.is_active) return false;
      if (q) {
        return (
          panel.code.toLowerCase().includes(q) ||
          panel.name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [panels, searchInput, statusFilter]);

  const stats = useMemo(() => {
    const total = panels.length;
    const active = panels.filter((p) => p.is_active).length;
    const totalComponents = panels.reduce(
      (sum, p) => sum + (p.test_ids?.length || 0),
      0,
    );
    const avgComponents =
      total > 0 ? (totalComponents / total).toFixed(1) : "0";
    return { total, active, totalComponents, avgComponents };
  }, [panels]);

  const toggleTestSelection = (testId: string) => {
    setSelectedTestIds((prev) =>
      prev.includes(testId)
        ? prev.filter((id) => id !== testId)
        : [...prev, testId],
    );
  };

  const applyPanelStatusChange = async (panel: DiagnosticPanel) => {
    setIsUpdatingStatus(true);
    try {
      const updated = await service.updatePanel(panel.id, {
        is_active: !panel.is_active,
      });
      setPanels((prev) =>
        prev.map((p) =>
          p.id === panel.id ? { ...p, is_active: updated.is_active } : p,
        ),
      );
      setConfirmDeactivatePanel(null);
      pushSuccessToast(
        updated.is_active
          ? t("settings:panels.toast_activated")
          : t("settings:panels.toast_deactivated"),
      );
    } catch (err: unknown) {
      setError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:panels.status_failed"),
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleToggleButtonClick = (
    panel: DiagnosticPanel,
    trigger: HTMLElement,
  ) => {
    if (panel.is_active) {
      lastTriggerRef.current = trigger;
      setConfirmDeactivatePanel(panel);
    } else {
      void applyPanelStatusChange(panel);
    }
  };

  const handleCreatePanel = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const trimmedCode = newCode.trim().toUpperCase();
    const trimmedName = newName.trim();

    if (!trimmedCode) {
      setModalError(t("settings:panels.error_code"));
      return;
    }
    if (!trimmedName) {
      setModalError(t("settings:panels.error_name"));
      return;
    }
    if (selectedTestIds.length === 0) {
      setModalError(t("settings:panels.error_select"));
      return;
    }

    setIsSaving(true);
    try {
      const payload: PanelCreateInput = {
        code: trimmedCode,
        name: trimmedName,
        test_ids: selectedTestIds,
        initial_price: newPrice.trim() || undefined,
        is_active: true,
      };

      await service.createPanel(payload);
      setIsModalOpen(false);
      setNewCode("");
      setNewName("");
      setSelectedTestIds([]);
      setNewPrice("");
      setTestSearchInModal("");
      pushSuccessToast(t("settings:panels.toast_created"));
      void fetchPanelsAndTests();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      if (msg.includes("empty_panel") || code === "empty_panel") {
        setModalError(t("settings:panels.error_empty"));
      } else if (
        msg.includes("inactive_component") ||
        code === "inactive_component"
      ) {
        setModalError(t("settings:panels.error_inactive"));
      } else if (err && typeof err === "object" && "code" in err) {
        setModalError(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      } else {
        setModalError(t("settings:panels.error_create"));
      }
    } finally {
      setIsSaving(false);
    }
  };

  const modalFilteredTests = useMemo(() => {
    const q = testSearchInModal.toLowerCase().trim();
    if (!q) return availableTests;
    return availableTests.filter(
      (test) =>
        test.name.toLowerCase().includes(q) ||
        test.code.toLowerCase().includes(q) ||
        (test.category && test.category.toLowerCase().includes(q)),
    );
  }, [availableTests, testSearchInModal]);

  const selectAllVisible = () => {
    const visibleIds = modalFilteredTests.map((tItem) => tItem.id);
    setSelectedTestIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      {/* 1. Header & Navigation Switcher */}
      <header className={styles.header}>
        <div className={styles.headerTitleGroup}>
          <span className={styles.headerIconBox}>
            <Layers className="w-6 h-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className={styles.title}>{t("settings:panels.title")}</h1>
            <p className={styles.subtitle}>{t("settings:panels.subtitle")}</p>
          </div>
        </div>

        <div className={styles.headerActions}>
          <div className={styles.switcher}>
            <button
              type="button"
              onClick={onSwitchToTests}
              className={styles.switcherTab}
            >
              {t("settings:panels.tab_individual")}
            </button>
            <button
              type="button"
              className={`${styles.switcherTab} ${styles.switcherTabActive}`}
            >
              {t("settings:panels.tab_panels")}
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              lastTriggerRef.current = e.currentTarget;
              setModalError(null);
              setIsModalOpen(true);
            }}
            className={styles.primaryBtn}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:panels.create")}</span>
          </button>
        </div>
      </header>

      {/* 2. Metric KPI Cards (shared component) */}
      <div className={styles.kpiGrid}>
        <PanelKpiCard
          label={t("settings:panels.kpi_total")}
          value={stats.total}
        />
        <PanelKpiCard
          label={t("settings:panels.kpi_active")}
          value={stats.active}
          toneClass={styles.kpiValueSuccess}
        />
        <PanelKpiCard
          label={t("settings:panels.kpi_components")}
          value={stats.totalComponents}
          toneClass={styles.kpiValueAccent}
        />
        <PanelKpiCard
          label={t("settings:panels.kpi_avg")}
          value={stats.avgComponents}
        />
      </div>

      {/* 3. Search and Status Filters */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            placeholder={t("settings:panels.search_placeholder")}
            aria-label={t("settings:panels.search_placeholder")}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className={styles.searchInput}
          />
        </div>

        <div className={styles.toolbarRight}>
          <div className={styles.filterGroup}>
            {(["ALL", "ACTIVE", "INACTIVE"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setStatusFilter(filter)}
                className={[
                  styles.filterBtn,
                  statusFilter === filter ? styles.filterBtnActive : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {t(`settings:panels.filter_${filter.toLowerCase()}`)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void fetchPanelsAndTests()}
            disabled={isLoading}
            className={styles.iconBtn}
            title={t("settings:panels.refresh_title")}
            aria-label={t("settings:panels.refresh_title")}
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? styles.spinIcon : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div role="alert" className={styles.errorCard}>
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={t("common:actions.close")}
            className={styles.modalCloseBtn}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 4. Panels Data Table */}
      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead className={styles.thead}>
              <tr>
                <th scope="col" className={styles.th}>
                  {t("settings:panels.col_code")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:panels.col_name")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:panels.col_components")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:panels.col_price")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:panels.col_status")}
                </th>
                <th scope="col" className={`${styles.th} ${styles.thEnd}`}>
                  {t("settings:panels.col_actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className={styles.emptyTd}>
                    <RefreshCw
                      className={`w-6 h-6 mx-auto mb-2 ${styles.spinIcon}`}
                      aria-hidden="true"
                    />
                    {t("settings:panels.loading")}
                  </td>
                </tr>
              ) : filteredPanels.length === 0 ? (
                <tr>
                  <td colSpan={6} className={styles.emptyTd}>
                    {t("settings:panels.empty")}
                  </td>
                </tr>
              ) : (
                filteredPanels.map((panel) => {
                  const isExpanded = expandedPanelId === panel.id;
                  const testsCount =
                    panel.tests?.length || panel.test_ids?.length || 0;
                  const displayTests = panel.tests || [];

                  return (
                    <React.Fragment key={panel.id}>
                      <tr className={styles.tbodyRow}>
                        <td className={styles.td}>
                          <span className={styles.codeChip}>
                            <bdi dir="ltr">{panel.code}</bdi>
                          </span>
                        </td>
                        <td className={styles.td}>
                          <strong>
                            <bdi dir="ltr">{panel.name}</bdi>
                          </strong>
                        </td>
                        <td className={styles.td}>
                          <div className={styles.componentsWrap}>
                            {displayTests.slice(0, 3).map((test) => (
                              <span
                                key={test.id}
                                className={styles.componentChip}
                              >
                                <bdi dir="ltr">{test.name}</bdi>
                              </span>
                            ))}
                            {testsCount > 3 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPanelId(
                                    isExpanded ? null : panel.id,
                                  )
                                }
                                className={styles.moreBtn}
                              >
                                {t("settings:panels.more", {
                                  n: testsCount - 3,
                                })}
                                {isExpanded ? (
                                  <ChevronUp
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronDown
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className={`${styles.td} ${styles.priceMono}`}>
                          <bdi dir="ltr">
                            {panel.price
                              ? formatMoney(panel.price, lang)
                              : t("settings:panels.standard")}
                          </bdi>
                        </td>
                        <td className={styles.td}>
                          <span
                            className={[
                              styles.statusPill,
                              panel.is_active
                                ? styles.statusActive
                                : styles.statusInactive,
                            ].join(" ")}
                          >
                            <span
                              className={styles.statusDot}
                              aria-hidden="true"
                            />
                            <span>
                              {panel.is_active
                                ? t("common:status.active")
                                : t("common:status.inactive")}
                            </span>
                          </span>
                        </td>
                        <td className={`${styles.td} ${styles.tdEnd}`}>
                          <button
                            type="button"
                            onClick={(e) =>
                              handleToggleButtonClick(panel, e.currentTarget)
                            }
                            className={
                              panel.is_active
                                ? styles.dangerOutlineBtn
                                : styles.neutralActionBtn
                            }
                          >
                            {panel.is_active
                              ? t("settings:panels.deactivate")
                              : t("settings:panels.activate")}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded View for All Component Tests */}
                      {isExpanded && (
                        <tr className={styles.expandedRow}>
                          <td colSpan={6} className={styles.expandedTd}>
                            <div className={styles.expandedCard}>
                              <h4 className={styles.expandedTitle}>
                                <Tag
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <Trans
                                  i18nKey="settings:panels.expanded_title"
                                  values={{
                                    name: panel.name,
                                    n: displayTests.length,
                                  }}
                                  components={{ bdi: <bdi dir="ltr" /> }}
                                />
                              </h4>
                              <div className={styles.expandedGrid}>
                                {displayTests.map((test) => (
                                  <div
                                    key={test.id}
                                    className={styles.expandedItem}
                                  >
                                    <div className={styles.expandedItemTop}>
                                      <span className={styles.expandedItemCode}>
                                        <bdi dir="ltr">{test.code}</bdi>
                                      </span>
                                      <span className={styles.expandedItemCat}>
                                        {test.category ||
                                          t("settings:panels.general")}
                                      </span>
                                    </div>
                                    <div className={styles.expandedItemName}>
                                      <bdi dir="ltr">{test.name}</bdi>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Create Panel Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-panel-heading"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeActiveModal();
          }}
        >
          <div ref={createModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitleGroup}>
                <span className={styles.headerIconBox}>
                  <Layers className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 id="create-panel-heading" className={styles.modalTitle}>
                  {t("settings:panels.modal_title")}
                </h3>
              </div>
              <button
                type="button"
                aria-label={t("settings:panels.modal_close_aria")}
                onClick={closeActiveModal}
                className={styles.modalCloseBtn}
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {modalError && (
              <div role="alert" className={styles.modalError}>
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleCreatePanel} className={styles.modalForm}>
              <div className={styles.formGrid2}>
                <div>
                  <label htmlFor="panelCodeInput" className={styles.fieldLabel}>
                    {t("settings:panels.code_label")}
                  </label>
                  <input
                    id="panelCodeInput"
                    type="text"
                    required
                    dir="ltr"
                    placeholder={t("settings:panels.code_placeholder")}
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                    className={`${styles.formInput} ${styles.formInputMono} ${styles.formInputUpper}`}
                  />
                </div>

                <div>
                  <label htmlFor="panelNameInput" className={styles.fieldLabel}>
                    {t("settings:panels.name_label")}
                  </label>
                  <input
                    id="panelNameInput"
                    type="text"
                    required
                    placeholder={t("settings:panels.name_placeholder")}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className={styles.formInput}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="panelPriceInput" className={styles.fieldLabel}>
                  {t("settings:panels.price_label")}
                </label>
                <input
                  id="panelPriceInput"
                  type="text"
                  dir="ltr"
                  placeholder={t("settings:panels.price_placeholder")}
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className={`${styles.formInput} ${styles.formInputMono}`}
                />
              </div>

              {/* Component Test Selection */}
              <div>
                <div className={styles.pickerHeader}>
                  <label className={styles.fieldLabel}>
                    {t("settings:panels.select_tests", {
                      n: selectedTestIds.length,
                    })}
                  </label>
                  <div className={styles.pickerActions}>
                    {modalFilteredTests.length > 0 && (
                      <button
                        type="button"
                        onClick={selectAllVisible}
                        className={styles.pickerActionBtn}
                      >
                        {t("settings:panels.select_all_visible")}
                      </button>
                    )}
                    {selectedTestIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTestIds([])}
                        className={styles.pickerActionBtn}
                      >
                        {t("settings:panels.clear_selection")}
                      </button>
                    )}
                  </div>
                </div>

                <div className={styles.searchWrap}>
                  <Search className={styles.searchIcon} aria-hidden="true" />
                  <input
                    type="text"
                    placeholder={t("settings:panels.filter_tests_placeholder")}
                    value={testSearchInModal}
                    onChange={(e) => setTestSearchInModal(e.target.value)}
                    className={styles.searchInput}
                  />
                </div>

                <div className={styles.pickerList}>
                  {modalFilteredTests.length === 0 ? (
                    <div className={styles.emptyTd}>
                      {t("settings:panels.no_tests")}
                    </div>
                  ) : (
                    modalFilteredTests.map((test) => {
                      const isSelected = selectedTestIds.includes(test.id);
                      return (
                        <div
                          key={test.id}
                          role="checkbox"
                          aria-checked={isSelected}
                          tabIndex={0}
                          onClick={() => toggleTestSelection(test.id)}
                          onKeyDown={(e) => {
                            if (e.key === " " || e.key === "Enter") {
                              e.preventDefault();
                              toggleTestSelection(test.id);
                            }
                          }}
                          className={[
                            styles.pickerItem,
                            isSelected ? styles.pickerItemSelected : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <div className={styles.pickerItemLeft}>
                            {isSelected ? (
                              <CheckSquare
                                className="w-4 h-4"
                                aria-hidden="true"
                              />
                            ) : (
                              <Square className="w-4 h-4" aria-hidden="true" />
                            )}
                            <div>
                              <span className={styles.pickerItemCode}>
                                <bdi dir="ltr">{test.code}</bdi>
                              </span>
                              <span>
                                <bdi dir="ltr">{test.name}</bdi>
                              </span>
                            </div>
                          </div>
                          <span className={styles.expandedItemCat}>
                            {test.category || t("settings:panels.general")}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={closeActiveModal}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className={styles.primaryBtn}
                >
                  {isSaving ? (
                    <>
                      <RefreshCw
                        className={`w-4 h-4 ${styles.spinIcon}`}
                        aria-hidden="true"
                      />
                      <span>{t("settings:panels.creating")}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>{t("settings:panels.modal_title")}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. Destructive Deactivate Confirm Modal (never closes on backdrop click) */}
      {confirmDeactivatePanel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-panel-heading"
          className={styles.modalBackdrop}
        >
          <div
            ref={confirmModalRef}
            className={`${styles.modalPanel} ${styles.modalPanelSm}`}
          >
            <div className={styles.modalHeader}>
              <h3 id="deactivate-panel-heading" className={styles.modalTitle}>
                {t("settings:panels.deactivate_confirm_title")}
              </h3>
              <button
                type="button"
                aria-label={t("settings:panels.modal_close_aria")}
                onClick={closeActiveModal}
                className={styles.modalCloseBtn}
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className={styles.confirmBody}>
              <Trans
                i18nKey="settings:panels.deactivate_confirm_body"
                values={{
                  code: confirmDeactivatePanel.code,
                  name: confirmDeactivatePanel.name,
                }}
                components={{ bdi: <bdi dir="ltr" /> }}
              />
            </p>
            <div className={styles.modalFooter}>
              <button
                type="button"
                onClick={closeActiveModal}
                className={styles.neutralBtn}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() =>
                  void applyPanelStatusChange(confirmDeactivatePanel)
                }
                className={styles.dangerBtn}
              >
                {t("settings:panels.deactivate")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default TestPanelsScreen;
