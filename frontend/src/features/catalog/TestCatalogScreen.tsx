import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import { ReferenceRangesManager } from "./ReferenceRangesManager";
import { CatalogDialog } from "./ui/CatalogDialog";
import {
  CatalogFilters,
  CatalogHeader,
  CatalogSearch,
  CatalogState,
  Notice,
  RefreshButton,
} from "./ui/CatalogFrame";
import { describeError } from "./ui/catalogErrors";
import {
  departmentChoices,
  departmentLabel,
  groupByDepartment,
  isSameDepartment,
} from "./ui/departments";
import { EMPTY_TEST_DRAFT, draftFromTest, type TestDraft } from "./ui/drafts";
import { focusPageTitle } from "./ui/focusPageTitle";
import { TestFormDialog } from "./ui/TestFormDialog";
import { TestTable } from "./ui/TestTable";
import { useCatalogSearch } from "./ui/useCatalogSearch";
import type { DiagnosticTest } from "./types";
import ui from "./ui/catalog.module.css";
import styles from "./TestCatalogScreen.module.css";

type HealthFilter = "all" | "missing_range" | "missing_critical" | "inactive";

const HEALTH_FILTERS: readonly HealthFilter[] = [
  "all",
  "missing_range",
  "missing_critical",
  "inactive",
];

const matchesHealth: Record<HealthFilter, (test: DiagnosticTest) => boolean> = {
  all: () => true,
  missing_range: (test) => !test.has_ranges,
  missing_critical: (test) =>
    Boolean(test.has_ranges) && !test.range_summary?.has_critical,
  inactive: (test) => !test.is_active,
};

type Popup =
  | { kind: "add" }
  | { kind: "added"; test: DiagnosticTest }
  | { kind: "edit"; test: DiagnosticTest }
  | { kind: "ranges"; test: DiagnosticTest };

/** Newer copies win; tests not seen before are added at the end. */
function mergeTests(
  known: DiagnosticTest[],
  fresh: DiagnosticTest[],
): DiagnosticTest[] {
  const byId = new Map(known.map((test) => [test.id, test]));
  for (const test of fresh) byId.set(test.id, test);
  return [...byId.values()];
}

interface TestCatalogScreenProps {
  onSwitchToPanels?: () => void;
  service?: typeof catalogService;
}

/**
 * The lab's test list, laid out like the printed rate list it replaces: one
 * section per department, each test with its normal range and its price.
 */
export function TestCatalogScreen({
  onSwitchToPanels,
  service = catalogService,
}: TestCatalogScreenProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const { text, setText, query, inputRef } = useCatalogSearch();

  const [tests, setTests] = useState<DiagnosticTest[]>([]);
  // Every test, from the last unfiltered read. It gives the department list
  // its counts and fills the page while a narrower read is on its way.
  const [allTests, setAllTests] = useState<DiagnosticTest[] | null>(null);
  const [department, setDepartment] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthFilter>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  // Outlives the popup: closing it by mistake does not lose a half-typed test.
  const [newTest, setNewTest] = useState<TestDraft>(EMPTY_TEST_DRAFT);
  const [editDraft, setEditDraft] = useState<TestDraft>(EMPTY_TEST_DRAFT);
  const latestRequest = useRef(0);

  const fetchTests = useCallback(async (): Promise<void> => {
    const request = ++latestRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const data = await service.listTests({
        q: query || undefined,
        category: department ?? undefined,
      });
      // A slower, older answer must not replace a newer one.
      if (request !== latestRequest.current) return;
      setTests(data);
      setAllTests((known) =>
        query || department ? known && mergeTests(known, data) : data,
      );
    } catch (failure) {
      if (request !== latestRequest.current) return;
      setError(describeError(failure, t, "settings:catalog.load_failed"));
    }
    setIsLoading(false);
  }, [department, query, service, t]);

  useEffect(() => {
    void fetchTests();
  }, [fetchTests]);

  const inScope = useMemo(() => {
    const words = text.trim().toLowerCase();
    const has = (value: string | null): boolean =>
      (value ?? "").toLowerCase().includes(words);
    const settled = !isLoading && !error;
    // The server searches names and codes; a department name typed here is
    // answered from the tests already read.
    const source =
      settled || !allTests
        ? words && allTests
          ? mergeTests(
              tests,
              allTests.filter((test) => has(test.category)),
            )
          : tests
        : allTests;
    return source.filter(
      (test) =>
        (department === null || isSameDepartment(test.category, department)) &&
        (!words || has(test.code) || has(test.name) || has(test.category)),
    );
  }, [allTests, department, error, isLoading, tests, text]);

  const visible = useMemo(
    () => inScope.filter(matchesHealth[health]),
    [health, inScope],
  );
  const groups = useMemo(() => groupByDepartment(visible), [visible]);
  const departments = useMemo(
    () => groupByDepartment(allTests ?? []),
    [allTests],
  );
  const choices = useMemo(() => departmentChoices(allTests ?? []), [allTests]);

  const hasLoaded = allTests !== null || !isLoading;
  const isNarrowed =
    text.trim() !== "" || department !== null || health !== "all";

  function clearFilters(): void {
    setText("");
    setDepartment(null);
    setHealth("all");
    inputRef.current?.focus();
  }

  const closePopup = (): void => setPopup(null);

  function emptyState(): JSX.Element {
    const allSet = !text.trim() && health !== "all" && inScope.length > 0;
    if (!isNarrowed) {
      return (
        <CatalogState
          title={t("settings:catalog.empty_title")}
          body={t("settings:catalog.empty_hint")}
          action={
            <button
              type="button"
              onClick={() => setPopup({ kind: "add" })}
              className={ui.primary}
            >
              {t("settings:catalog.add")}
            </button>
          }
        />
      );
    }
    return (
      <CatalogState
        title={t(
          allSet
            ? `settings:catalog.none_${health}_title`
            : "settings:catalog.no_match_title",
        )}
        body={t(
          allSet
            ? `settings:catalog.none_${health}_body`
            : "settings:catalog.no_match_body",
        )}
        action={
          <button type="button" onClick={clearFilters} className={ui.secondary}>
            {t("settings:catalog.show_all")}
          </button>
        }
      />
    );
  }

  return (
    <div className={ui.page}>
      <ResultsToastHost />
      <CatalogHeader
        section="tests"
        title={t("settings:catalog.title")}
        subtitle={t("settings:catalog.subtitle")}
        actionLabel={t("settings:catalog.add")}
        onAction={() => setPopup({ kind: "add" })}
        onSwitch={onSwitchToPanels}
      />

      {notice ? (
        <Notice
          onDismiss={() => {
            setNotice(null);
            focusPageTitle();
          }}
        >
          {notice}
        </Notice>
      ) : null}

      <div className={styles.columns}>
        <nav
          className={styles.index}
          aria-label={t("settings:catalog.departments")}
        >
          <h2 className={styles.indexTitle}>
            {t("settings:catalog.departments")}
          </h2>
          <ul className={styles.indexList}>
            {[
              {
                name: null,
                label: t("settings:catalog.all_departments"),
                count: allTests?.length,
              },
              ...departments
                .filter((group) => group.category !== null)
                .map((group) => ({
                  name: group.category,
                  label: departmentLabel(group.category, t),
                  count: group.tests.length,
                })),
            ].map((item) => (
              <li key={item.name ?? ""}>
                <button
                  type="button"
                  aria-pressed={department === item.name}
                  onClick={() => setDepartment(item.name)}
                  className={styles.indexItem}
                >
                  <span>{item.label}</span>{" "}
                  <span className={styles.indexCount}>{item.count ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section
          className={[ui.card, styles.listCard].join(" ")}
          aria-label={t("settings:catalog.list_aria")}
        >
          <div className={styles.toolbar}>
            <div className={styles.searchRow}>
              <CatalogSearch
                inputRef={inputRef}
                value={text}
                onChange={setText}
                label={t("settings:catalog.search_placeholder")}
              />
              {/* The department list, where there is no room beside the table. */}
              <select
                aria-label={t("settings:catalog.dept_label")}
                value={department ?? ""}
                onChange={(event) => setDepartment(event.target.value || null)}
                className={[ui.input, styles.indexSelect].join(" ")}
              >
                <option value="">
                  {t("settings:catalog.all_departments")}
                </option>
                {choices.own.map((name) => (
                  <option key={name} value={name}>
                    {departmentLabel(name, t)}
                  </option>
                ))}
              </select>
              <RefreshButton
                label={t("settings:catalog.refresh_title")}
                busy={isLoading}
                onClick={() => void fetchTests()}
              />
            </div>
            <CatalogFilters
              label={t("settings:catalog.filter_aria")}
              selected={health}
              onSelect={setHealth}
              options={HEALTH_FILTERS.map((id) => ({
                id,
                label: t(`settings:catalog.filter_${id}`),
                count: hasLoaded
                  ? inScope.filter(matchesHealth[id]).length
                  : null,
              }))}
            />
          </div>

          <p className={ui.srOnly} role="status">
            {isLoading
              ? t("settings:catalog.loading")
              : t("settings:catalog.shown", { count: visible.length })}
          </p>

          {error && visible.length > 0 ? (
            <div className={styles.inset}>
              <Notice onRetry={() => void fetchTests()}>{error}</Notice>
            </div>
          ) : null}

          {visible.length > 0 ? (
            <TestTable
              groups={groups}
              onRanges={(test) => setPopup({ kind: "ranges", test })}
              onEdit={(test) => {
                setEditDraft(draftFromTest(test));
                setPopup({ kind: "edit", test });
              }}
            />
          ) : error ? (
            <CatalogState
              error
              title={t("settings:catalog.load_failed")}
              body={error}
              action={
                <button
                  type="button"
                  onClick={() => void fetchTests()}
                  className={ui.primary}
                >
                  {t("common:actions.retry")}
                </button>
              }
            />
          ) : isLoading ? (
            <div className={styles.ghosts} aria-hidden="true">
              {Array.from({ length: 7 }, (_, row) => (
                <div key={row} className={styles.ghostRow}>
                  <span className={ui.ghost} />
                  <span className={ui.ghost} />
                  <span className={ui.ghost} />
                </div>
              ))}
            </div>
          ) : (
            emptyState()
          )}
        </section>
      </div>

      {popup?.kind === "add" || popup?.kind === "edit" ? (
        <TestFormDialog
          key={popup.kind}
          test={popup.kind === "edit" ? popup.test : undefined}
          draft={popup.kind === "edit" ? editDraft : newTest}
          onDraft={popup.kind === "edit" ? setEditDraft : setNewTest}
          suggestedDepartment={department}
          departments={choices}
          service={service}
          onClose={closePopup}
          onAdded={(test) => {
            setNewTest(EMPTY_TEST_DRAFT);
            setAllTests((known) => known && mergeTests(known, [test]));
            setPopup({ kind: "added", test });
            void fetchTests();
          }}
          onAddedWithoutPrice={(name) => {
            setNewTest(EMPTY_TEST_DRAFT);
            closePopup();
            setNotice(t("settings:catalog.added_without_price", { name }));
            void fetchTests();
          }}
          onUpdated={(test, message) => {
            setAllTests((known) => known && mergeTests(known, [test]));
            setTests((known) =>
              known.map((row) => (row.id === test.id ? test : row)),
            );
            closePopup();
            pushSuccessToast(message);
            void fetchTests();
          }}
          onPartlySaved={() => void fetchTests()}
        />
      ) : null}

      {popup?.kind === "added" ? (
        <CatalogDialog
          size="small"
          title={t("settings:catalog.added_title")}
          subtitle={
            <bdi dir="ltr">
              {popup.test.name} ({popup.test.code})
            </bdi>
          }
          onClose={closePopup}
          footer={
            <>
              <button
                type="button"
                onClick={closePopup}
                className={ui.secondary}
              >
                {t("settings:catalog.added_later")}
              </button>
              <button
                type="button"
                data-autofocus
                onClick={() => setPopup({ kind: "ranges", test: popup.test })}
                className={ui.primary}
              >
                {t("settings:catalog.added_set_range")}
              </button>
            </>
          }
        >
          <p className={styles.addedBody} role="status">
            {t("settings:catalog.added_body")}
          </p>
        </CatalogDialog>
      ) : null}

      {popup?.kind === "ranges" ? (
        <CatalogDialog
          size="large"
          title={t("settings:ranges.title")}
          subtitle={
            <bdi dir="ltr">
              {popup.test.name} ({popup.test.code})
            </bdi>
          }
          onClose={closePopup}
          closeLabel={t("settings:catalog.ranges_close_aria")}
        >
          <ReferenceRangesManager
            testId={popup.test.id}
            testCode={popup.test.code}
            testUnit={popup.test.unit}
            onRangesChanged={() => void fetchTests()}
            service={service}
          />
        </CatalogDialog>
      ) : null}
    </div>
  );
}

export default TestCatalogScreen;
