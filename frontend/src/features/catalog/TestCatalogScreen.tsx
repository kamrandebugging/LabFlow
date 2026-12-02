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
  AlertTriangle,
  Check,
  Plus,
  RefreshCw,
  Search,
  Tag,
  X,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import { ReferenceRangesManager } from "./ReferenceRangesManager";
import type { DiagnosticTest, TestCreateInput } from "./types";
import styles from "./TestCatalogScreen.module.css";

const CATEGORIES = [
  { value: "All", slug: "all" },
  { value: "Hematology", slug: "hematology" },
  { value: "Biochemistry", slug: "biochemistry" },
  { value: "Immunology", slug: "immunology" },
  { value: "Microbiology", slug: "microbiology" },
  { value: "Histopathology", slug: "histopathology" },
  { value: "Molecular", slug: "molecular" },
] as const;

type HealthFilter = "all" | "missing_range" | "missing_critical" | "inactive";

const HEALTH_FILTERS: readonly { value: HealthFilter; labelKey: string }[] = [
  { value: "all", labelKey: "settings:catalog.filter_all" },
  { value: "missing_range", labelKey: "settings:catalog.filter_missing_range" },
  {
    value: "missing_critical",
    labelKey: "settings:catalog.filter_missing_critical",
  },
  { value: "inactive", labelKey: "settings:catalog.filter_inactive" },
] as const;

const TABLE_COL_COUNT = 7;
const SEARCH_DEBOUNCE_MS = 300;

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
}

interface TestCatalogScreenProps {
  onSwitchToPanels?: () => void;
  service?: typeof catalogService;
}

export function TestCatalogScreen({
  onSwitchToPanels,
  service = catalogService,
}: TestCatalogScreenProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const [tests, setTests] = useState<DiagnosticTest[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add Test Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [rangesTest, setRangesTest] = useState<DiagnosticTest | null>(null);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("Hematology");
  const [newUnit, setNewUnit] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const addModalRef = useRef<HTMLDivElement>(null);
  const rangesModalRef = useRef<HTMLDivElement>(null);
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

  const fetchTests = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await service.listTests({
        q: debouncedSearch || undefined,
        category: selectedCategory === "All" ? undefined : selectedCategory,
      });
      setTests(data);
    } catch (err: unknown) {
      setError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:catalog.load_failed"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, selectedCategory, service, t]);

  useEffect(() => {
    void fetchTests();
  }, [fetchTests]);

  // Shared modal behavior: body scroll lock, Escape, focus trap, focus return
  const activeModal = isModalOpen ? "add" : rangesTest ? "ranges" : null;

  const closeActiveModal = useCallback(() => {
    if (isModalOpen) {
      setIsModalOpen(false);
    } else if (rangesTest) {
      setRangesTest(null);
    }
  }, [isModalOpen, rangesTest]);

  useEffect(() => {
    if (!activeModal) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const container =
      activeModal === "add" ? addModalRef.current : rangesModalRef.current;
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

  const filteredTests = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return tests.filter((test) => {
      if (q) {
        const matches =
          test.code.toLowerCase().includes(q) ||
          test.name.toLowerCase().includes(q) ||
          (test.category ?? "").toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (healthFilter === "missing_range") {
        return !test.has_ranges;
      }
      if (healthFilter === "missing_critical") {
        return Boolean(test.has_ranges) && !test.range_summary?.has_critical;
      }
      if (healthFilter === "inactive") {
        return !test.is_active;
      }
      return true;
    });
  }, [healthFilter, searchInput, tests]);

  const openAddModal = (trigger: HTMLElement) => {
    lastTriggerRef.current = trigger;
    setModalError(null);
    setIsModalOpen(true);
  };

  const openRangesModal = (test: DiagnosticTest, trigger: HTMLElement) => {
    lastTriggerRef.current = trigger;
    setRangesTest(test);
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!newCode.trim()) {
      setModalError(t("settings:catalog.error_code"));
      return;
    }
    if (!newName.trim()) {
      setModalError(t("settings:catalog.error_name"));
      return;
    }

    setIsSaving(true);
    try {
      const payload: TestCreateInput = {
        code: newCode.trim().toUpperCase(),
        name: newName.trim(),
        category: newCategory,
        unit: newUnit.trim() || null,
        initial_price: newPrice.trim() || undefined,
      };

      await service.createTest(payload);
      setIsModalOpen(false);
      setNewCode("");
      setNewName("");
      setNewUnit("");
      setNewPrice("");
      pushSuccessToast(t("settings:catalog.toast_created"));
      void fetchTests();
    } catch (err: unknown) {
      setModalError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:catalog.error_create"),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      {/* 1. Header & Section Switcher */}
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{t("settings:catalog.title")}</h1>
          <p className={styles.subtitle}>{t("settings:catalog.subtitle")}</p>
        </div>

        <div className={styles.switcher}>
          <button
            type="button"
            className={`${styles.switcherTab} ${styles.switcherTabActive}`}
          >
            {t("settings:catalog.tab_individual")}
          </button>
          <button
            type="button"
            onClick={onSwitchToPanels}
            className={styles.switcherTab}
          >
            {t("settings:catalog.tab_panels")}
          </button>
        </div>
      </header>

      {/* 2. Department Category Pills + Range/Status Health Filters */}
      <div className={styles.filtersRow}>
        <div
          className={styles.pillsBar}
          aria-label={t("settings:catalog.dept_filter_aria")}
        >
          {CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setSelectedCategory(cat.value)}
              className={[
                styles.pillBtn,
                selectedCategory === cat.value ? styles.pillBtnActive : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {t(`settings:catalog.categories.${cat.slug}`)}
            </button>
          ))}

          <span className={styles.filterDivider} aria-hidden="true" />

          {HEALTH_FILTERS.map((hf) => (
            <button
              key={hf.value}
              type="button"
              aria-pressed={healthFilter === hf.value}
              data-testid={`catalog-filter-${hf.value}`}
              onClick={() => setHealthFilter(hf.value)}
              className={[
                styles.pillBtn,
                healthFilter === hf.value ? styles.healthFilterBtnActive : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {t(hf.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Search Bar & Action Buttons */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("settings:catalog.search_placeholder")}
            aria-label={t("settings:catalog.search_placeholder")}
            className={styles.searchInput}
          />
        </div>

        <div className={styles.toolbarActions}>
          <button
            type="button"
            onClick={() => void fetchTests()}
            className={styles.iconBtn}
            title={t("settings:catalog.refresh_title")}
            aria-label={t("settings:catalog.refresh_title")}
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? styles.spinIcon : ""}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={(e) => openAddModal(e.currentTarget)}
            className={styles.primaryBtn}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:catalog.add")}</span>
          </button>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div role="alert" className={styles.errorCard}>
          <div className={styles.errorCardLeft}>
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchTests()}
            className={styles.retryLink}
          >
            {t("settings:catalog.retry")}
          </button>
        </div>
      )}

      {/* 4. Tests Data Table */}
      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table} data-testid="test-catalog-table">
            <thead className={styles.thead}>
              <tr>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_code")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_name")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_department")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_unit")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_range_summary")}
                </th>
                <th scope="col" className={styles.th}>
                  {t("settings:catalog.col_status")}
                </th>
                <th scope="col" className={`${styles.th} ${styles.thEnd}`}>
                  {t("settings:catalog.col_ranges")}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={TABLE_COL_COUNT} className={styles.emptyTd}>
                    <div className="inline-flex items-center gap-2">
                      <RefreshCw
                        className={`w-4 h-4 ${styles.spinIcon}`}
                        aria-hidden="true"
                      />
                      <span>{t("settings:catalog.loading")}</span>
                    </div>
                  </td>
                </tr>
              ) : filteredTests.length === 0 ? (
                <tr>
                  <td colSpan={TABLE_COL_COUNT} className={styles.emptyTd}>
                    <Tag className="w-8 h-8 mx-auto mb-2" aria-hidden="true" />
                    <p className={styles.emptyTitle}>
                      {t("settings:catalog.empty_title")}
                    </p>
                    <p className={styles.emptyHint}>
                      {searchInput || healthFilter !== "all"
                        ? t("settings:catalog.empty_search")
                        : t("settings:catalog.empty_hint")}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredTests.map((test) => {
                  const summary = test.range_summary;
                  const hasRanges = Boolean(test.has_ranges);
                  return (
                    <tr key={test.id} className={styles.tbodyRow}>
                      <td className={styles.td}>
                        <span className={styles.codeChip}>
                          <bdi dir="ltr">{test.code}</bdi>
                        </span>
                      </td>
                      <td className={styles.td}>
                        <strong>
                          <bdi dir="ltr">{test.name}</bdi>
                        </strong>
                      </td>
                      <td className={styles.td}>
                        <span className={styles.deptChip}>
                          {test.category || t("settings:catalog.general")}
                        </span>
                      </td>
                      <td className={`${styles.td} ${styles.unitMono}`}>
                        {test.unit ? <bdi dir="ltr">{test.unit}</bdi> : "—"}
                      </td>
                      <td className={styles.td}>
                        <div className={styles.rangeCell}>
                          {!hasRanges || !summary ? (
                            <span className={styles.warningPill}>
                              <AlertTriangle
                                className="w-3 h-3"
                                aria-hidden="true"
                              />
                              <span>{t("settings:catalog.no_range_pill")}</span>
                            </span>
                          ) : (
                            <>
                              <span className={styles.rangeSummaryText}>
                                <bdi dir="ltr">
                                  {summary.low ?? "–"} – {summary.high ?? "–"}{" "}
                                  {summary.unit}
                                </bdi>
                              </span>
                              {!summary.has_critical && (
                                <span className={styles.warningPill}>
                                  <AlertTriangle
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {t("settings:catalog.no_critical_pill")}
                                  </span>
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={[
                            styles.statusPill,
                            test.is_active
                              ? styles.statusActive
                              : styles.statusInactive,
                          ].join(" ")}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {test.is_active
                              ? t("common:status.active")
                              : t("common:status.inactive")}
                          </span>
                        </span>
                      </td>
                      <td className={`${styles.td} ${styles.tdEnd}`}>
                        <button
                          type="button"
                          onClick={(e) =>
                            openRangesModal(test, e.currentTarget)
                          }
                          className={styles.rangesBtn}
                        >
                          {t("settings:catalog.ranges_button")}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Add New Test Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-test-modal-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeActiveModal();
          }}
        >
          <div ref={addModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h2 id="add-test-modal-title" className={styles.modalTitle}>
                {t("settings:catalog.modal_title")}
              </h2>
              <button
                type="button"
                onClick={closeActiveModal}
                aria-label={t("common:actions.close")}
                className={styles.modalCloseBtn}
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateTest} className={styles.modalForm}>
              {modalError && (
                <div role="alert" className={styles.modalError}>
                  <AlertCircle
                    className="w-4 h-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{modalError}</span>
                </div>
              )}

              <div className={styles.formGrid2}>
                <div>
                  <label htmlFor="testCodeInput" className={styles.fieldLabel}>
                    {t("settings:catalog.code_label")}{" "}
                    <span className={styles.requiredMark}>*</span>
                  </label>
                  <input
                    id="testCodeInput"
                    type="text"
                    required
                    dir="ltr"
                    placeholder={t("settings:catalog.code_placeholder")}
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    className={`${styles.formInput} ${styles.formInputMono} ${styles.formInputUpper}`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="testCategorySelect"
                    className={styles.fieldLabel}
                  >
                    {t("settings:catalog.dept_label")}
                  </label>
                  <select
                    id="testCategorySelect"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className={styles.formInput}
                  >
                    {CATEGORIES.filter((c) => c.value !== "All").map((c) => (
                      <option key={c.value} value={c.value}>
                        {t(`settings:catalog.categories.${c.slug}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="testNameInput" className={styles.fieldLabel}>
                  {t("settings:catalog.name_label")}{" "}
                  <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="testNameInput"
                  type="text"
                  required
                  placeholder={t("settings:catalog.name_placeholder")}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.formGrid2}>
                <div>
                  <label htmlFor="testUnitInput" className={styles.fieldLabel}>
                    {t("settings:catalog.unit_label")}
                  </label>
                  <input
                    id="testUnitInput"
                    type="text"
                    dir="ltr"
                    placeholder={t("settings:catalog.unit_placeholder")}
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    className={`${styles.formInput} ${styles.formInputMono}`}
                  />
                </div>
                <div>
                  <label htmlFor="testPriceInput" className={styles.fieldLabel}>
                    {t("settings:catalog.price_label")}
                  </label>
                  <input
                    id="testPriceInput"
                    type="text"
                    dir="ltr"
                    placeholder={t("settings:catalog.price_placeholder")}
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className={`${styles.formInput} ${styles.formInputMono}`}
                  />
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
                    <RefreshCw
                      className={`w-4 h-4 ${styles.spinIcon}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{t("settings:catalog.save")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. Reference Ranges Modal (KAN-119) */}
      {rangesTest && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="ranges-modal-title"
          aria-label={t("settings:catalog.ranges_modal_aria", {
            code: rangesTest.code,
          })}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeActiveModal();
          }}
        >
          <div
            ref={rangesModalRef}
            className={`${styles.modalPanel} ${styles.modalPanelWide}`}
          >
            <div className={styles.modalHeader}>
              <h2 id="ranges-modal-title" className={styles.modalTitle}>
                <Trans
                  i18nKey="settings:catalog.ranges_modal_title"
                  values={{ code: rangesTest.code }}
                  components={{ bdi: <bdi dir="ltr" /> }}
                />
              </h2>
              <button
                type="button"
                onClick={closeActiveModal}
                className={styles.modalCloseBtn}
                aria-label={t("settings:catalog.ranges_close_aria")}
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className={styles.modalBody}>
              <ReferenceRangesManager
                testId={rangesTest.id}
                testCode={rangesTest.code}
                testUnit={rangesTest.unit}
                onRangesChanged={() => void fetchTests()}
                service={service}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default TestCatalogScreen;
