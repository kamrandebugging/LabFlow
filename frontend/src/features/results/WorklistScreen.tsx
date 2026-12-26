/**
 * Screen 21: Technician Worklist (/worklist).
 *
 * Built around the bench routine: scan a tube or take the longest-waiting one
 * (focus card), see how old the queue is (specimen rack), then work the lanes.
 * The queue is fetched in full and every filter is applied here, so counts
 * always describe the whole queue and switching views never refetches.
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Columns3,
  Layers,
  List,
  RefreshCw,
  ScanBarcode,
  Search,
  X,
} from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { useAuthStore } from "../auth/authStore";
import { SampleQueueTabs } from "../samples/components";
import { sampleService } from "../samples/sampleService";
import { settingsService } from "../settings/settingsService";
import type { Branch } from "../settings/types";
import { ResultsToastHost } from "./ResultsToastHost";
import { pushSuccessToast } from "./resultsNotifications";
import { resultsService } from "./resultsService";
import type { WorklistItem } from "./types";
import { DeskNotice } from "./ui/DeskNotice";
import desk from "./ui/desk.module.css";
import { useNow } from "./ui/wait";
import { FocusCard } from "./worklist/FocusCard";
import { SpecimenRack } from "./worklist/SpecimenRack";
import { WorkBoard } from "./worklist/WorkBoard";
import { WorklistTable } from "./worklist/WorklistTable";
import {
  WAIT_BANDS,
  WORK_STAGES,
  findByAccession,
  matchesFilters,
  pickNextUp,
  stageOf,
  type Stage,
  type WaitBandId,
} from "./worklist/worklistModel";
import { formatClock } from "./worklistFormat";
import styles from "./WorklistScreen.module.css";

type QueueView = "board" | "list";
type StageFilter = Stage | "all";

const VIEW_KEY = "labflow.worklist.view";
const TABS: readonly StageFilter[] = ["all", ...WORK_STAGES, "rejected"];

function savedView(): QueueView {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

export function WorklistScreen(): JSX.Element {
  // Receiving is bench work: the server refuses a Pathologist (sample-receive).
  const canReceive =
    useAuthStore((state) => state.user?.role) !== "pathologist";
  const { t } = useTranslation(["results", "common"]);
  const now = useNow();

  const [items, setItems] = useState<WorklistItem[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receivingIds, setReceivingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [view, setView] = useState<QueueView>(savedView);

  // Filters live in the address so coming back from Result Entry restores
  // them. The search text does not: it can hold a patient's name.
  const [params, setParams] = useSearchParams();
  const branch = params.get("branch") ?? "all";
  const test = params.get("test") ?? "all";
  const stage = TABS.find((id) => id === params.get("stage")) ?? "all";
  const band =
    WAIT_BANDS.find((entry) => entry.id === params.get("wait"))?.id ?? "all";
  const [query, setQuery] = useState("");
  const [scannedId, setScannedId] = useState<string | null>(null);
  const [scanMissed, setScanMissed] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const setFilter = (name: string, value: string): void =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  const loadData = async (): Promise<void> => {
    setLoading(true);
    setErrorMessage(null);
    try {
      setItems(await resultsService.getWorklist());
      setLoadedAt(Date.now());
    } catch (err) {
      setErrorMessage(describeError(err, "results:worklist.load_error"));
    } finally {
      setLoading(false);
    }
  };

  // Load once on mount. Filters, search and view changes never refetch.
  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // "/" jumps to the scan field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const tag = document.activeElement?.tagName ?? "";
      if (event.key !== "/" || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleReceive = async (item: WorklistItem): Promise<void> => {
    const id = item.sample_id;
    setReceivingIds((ids) => new Set(ids).add(id));
    setErrorMessage(null);
    try {
      await sampleService.receiveSample(id);
      pushSuccessToast(
        t("results:worklist.received_toast", { accession: item.accession_id }),
      );
      await loadData();
    } catch (err) {
      setErrorMessage(describeError(err, "results:worklist.receive_error"));
    } finally {
      setReceivingIds((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  };

  /**
   * Scanners type the accession and press Enter. An exact match moves that
   * sample into the focus card; focus and selection stay in the field so the
   * next scan replaces this one. Nothing is received or opened by a scan.
   */
  const handleScan = (event: FormEvent): void => {
    event.preventDefault();
    const code = query.trim();
    if (!code) return;
    const match = findByAccession(items, code);
    setScannedId(match?.sample_id ?? null);
    setScanMissed(!match && visible.length === 0 ? code : null);
    searchRef.current?.select();
  };

  const clearScan = (): void => {
    setQuery("");
    setScannedId(null);
    setScanMissed(null);
    searchRef.current?.focus();
  };

  const clearFilters = (): void => {
    clearScan();
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const name of ["branch", "test", "wait"]) next.delete(name);
        return next;
      },
      { replace: true },
    );
  };

  const changeView = (next: QueueView): void => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // A blocked store only means the choice is not remembered.
    }
  };

  const testOptions = useMemo(
    () =>
      [...new Set(items.flatMap((item) => item.tests).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [items],
  );

  const totals = useMemo(() => {
    const count: Record<Stage, number> = {
      awaiting_receipt: 0,
      pending_entry: 0,
      in_process: 0,
      rejected: 0,
    };
    for (const item of items) count[stageOf(item)] += 1;
    return count;
  }, [items]);

  const visible = items.filter((item) =>
    matchesFilters(item, { branch, test, band, query }, now),
  );
  const listed =
    stage === "all" ? visible : visible.filter((i) => stageOf(i) === stage);
  const shown = view === "list" ? listed : visible;

  const scanned = items.find((item) => item.sample_id === scannedId);
  const focused = scanned ?? pickNextUp(items, canReceive);

  const hasFilters =
    query.trim() !== "" || branch !== "all" || test !== "all" || band !== "all";
  const firstLoad = loading && loadedAt === null;
  const neverLoaded = loadedAt === null;

  return (
    <div className={desk.page}>
      <header className={desk.header}>
        <div>
          <h1 className={desk.title}>{t("results:worklist.title")}</h1>
          <p className={desk.subtitle}>{t("results:worklist.subtitle")}</p>
        </div>
        <div className={desk.headerActions}>
          {loadedAt !== null ? (
            <span className={styles.updated}>
              {t("results:worklist.updated_at")}{" "}
              <bdi dir="ltr">{formatClock(loadedAt)}</bdi>
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label={t("results:worklist.refresh_title")}
            className={desk.secondary}
          >
            <RefreshCw
              className={[desk.icon, loading ? desk.spin : ""].join(" ")}
              aria-hidden="true"
            />
            <span>{t("results:worklist.refresh")}</span>
          </button>
        </div>
      </header>

      {errorMessage ? (
        <div
          role="alert"
          className={[styles.banner, styles.errorBanner].join(" ")}
        >
          <AlertCircle className={desk.icon} aria-hidden="true" />
          <span className={styles.bannerText}>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className={desk.danger}
          >
            {t("results:retry")}
          </button>
        </div>
      ) : null}

      {firstLoad ? <WorklistSkeleton /> : null}

      {neverLoaded ? null : items.length === 0 ? (
        <DeskNotice
          level="h2"
          icon={<Layers />}
          title={t("results:worklist.empty_title")}
          body={t("results:worklist.empty_body")}
        />
      ) : (
        <>
          <div className={styles.overview}>
            <FocusCard
              item={focused}
              scanned={scanned !== undefined}
              onClearScan={clearScan}
              now={now}
              canReceive={canReceive}
              receiving={
                focused !== undefined && receivingIds.has(focused.sample_id)
              }
              onReceive={(item) => void handleReceive(item)}
            />
            <SpecimenRack
              items={items}
              now={now}
              activeBand={band}
              onSelectBand={(next: WaitBandId | "all") =>
                setFilter("wait", next)
              }
            />
          </div>

          <div className={styles.toolbar}>
            <form
              role="search"
              onSubmit={handleScan}
              className={styles.scanForm}
            >
              <ScanBarcode className={styles.scanIcon} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                name="worklist-search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setScanMissed(null);
                }}
                placeholder={t("results:worklist.scan_placeholder")}
                aria-label={t("results:worklist.scan_placeholder")}
                aria-describedby="worklist-scan-note"
                className={[desk.input, styles.scanInput].join(" ")}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
              <kbd className={styles.shortcut} aria-hidden="true">
                /
              </kbd>
            </form>

            <select
              aria-label={t("results:worklist.branch_filter_aria")}
              value={branch}
              onChange={(event) => setFilter("branch", event.target.value)}
              className={desk.select}
            >
              <option value="all">{t("results:worklist.all_branches")}</option>
              {branches.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("results:worklist.test_filter_aria")}
              value={test}
              onChange={(event) => setFilter("test", event.target.value)}
              className={desk.select}
            >
              <option value="all">{t("results:worklist.all_tests")}</option>
              {testOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className={desk.quiet}
              >
                <X className={desk.icon} aria-hidden="true" />
                <span>{t("results:worklist.clear_filters")}</span>
              </button>
            ) : null}

            <div
              className={styles.viewSwitch}
              role="group"
              aria-label={t("results:worklist.view_aria")}
            >
              {(["board", "list"] as const).map((id) => {
                const Icon = id === "board" ? Columns3 : List;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={view === id}
                    onClick={() => changeView(id)}
                    className={styles.viewButton}
                  >
                    <Icon className={desk.icon} aria-hidden="true" />
                    <span>{t(`results:worklist.view_${id}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p
            id="worklist-scan-note"
            aria-live="polite"
            className={scanMissed ? styles.scanMissed : desk.srOnly}
          >
            {scanMissed
              ? t("results:worklist.scan_missed", { code: scanMissed })
              : t("results:worklist.scan_hint")}
          </p>

          {view === "list" ? (
            <SampleQueueTabs
              tabs={TABS.map((id) => ({
                id,
                label: t(`results:worklist.tab_${id}`),
                count: id === "all" ? items.length : totals[id],
              }))}
              activeTab={stage}
              onSelectTab={(id) => setFilter("stage", id)}
            />
          ) : null}

          {shown.length === 0 ? (
            <DeskNotice
              level="h2"
              icon={<Search />}
              title={
                query.trim()
                  ? t("results:worklist.empty_search_title")
                  : t("results:worklist.empty_filtered_title")
              }
              body={
                query.trim()
                  ? t("results:worklist.empty_search_body")
                  : t("results:worklist.empty_filtered_body")
              }
            />
          ) : view === "list" ? (
            <div className={desk.card}>
              <WorklistTable
                items={listed}
                now={now}
                canReceive={canReceive}
                receivingIds={receivingIds}
                onReceive={(item) => void handleReceive(item)}
              />
              <p className={styles.tableFoot}>
                {t("results:worklist.showing", {
                  shown: listed.length,
                  total: items.length,
                })}
              </p>
            </div>
          ) : (
            <WorkBoard
              items={visible}
              totals={totals}
              now={now}
              canReceive={canReceive}
              receivingIds={receivingIds}
              onReceive={(item) => void handleReceive(item)}
            />
          )}
        </>
      )}

      <ResultsToastHost />
    </div>
  );
}

/** Flat placeholders in the shape of the page, so nothing jumps on load. */
function WorklistSkeleton(): JSX.Element {
  const { t } = useTranslation("results");
  return (
    <div role="status" className={styles.skeletonPage}>
      <span className={desk.srOnly}>{t("results:worklist.loading")}</span>
      <div className={styles.overview} aria-hidden="true">
        <span className={[desk.skeleton, styles.skeletonHero].join(" ")} />
        <span className={[desk.skeleton, styles.skeletonHero].join(" ")} />
      </div>
      <div className={styles.board} aria-hidden="true">
        {WORK_STAGES.map((id) => (
          <span
            key={id}
            className={[desk.skeleton, styles.skeletonLane].join(" ")}
          />
        ))}
      </div>
    </div>
  );
}

export default WorklistScreen;
