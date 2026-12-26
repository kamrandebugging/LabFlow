import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import {
  CatalogFilters,
  CatalogHeader,
  CatalogSearch,
  CatalogState,
  Notice,
  RefreshButton,
} from "./ui/CatalogFrame";
import { describeError } from "./ui/catalogErrors";
import { CreatePanelDialog } from "./ui/CreatePanelDialog";
import { EMPTY_PANEL_DRAFT, type PanelDraft } from "./ui/drafts";
import { DeactivatePanelDialog } from "./ui/DeactivatePanelDialog";
import { focusPageTitle } from "./ui/focusPageTitle";
import { PanelRow } from "./ui/PanelRow";
import { useCatalogSearch } from "./ui/useCatalogSearch";
import type { DiagnosticPanel, DiagnosticTest } from "./types";
import ui from "./ui/catalog.module.css";
import styles from "./TestPanelsScreen.module.css";

type StatusFilter = "all" | "active" | "inactive";

const matchesStatus: Record<StatusFilter, (panel: DiagnosticPanel) => boolean> =
  {
    all: () => true,
    active: (panel) => panel.is_active,
    inactive: (panel) => !panel.is_active,
  };

/**
 * After a status change the pressed button is gone, and a filter can hide the
 * row too. Keeps the keyboard on the row, or on the page title without one.
 */
function focusRow(panelId: string): void {
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(
      `[data-panel-toggle="${panelId}"]`,
    );
    if (row) row.focus();
    else focusPageTitle();
  });
}

interface TestPanelsScreenProps {
  onSwitchToTests?: () => void;
  service?: typeof catalogService;
}

/** Tests sold together. Each row opens in place to show what is inside. */
export function TestPanelsScreen({
  onSwitchToTests,
  service = catalogService,
}: TestPanelsScreenProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const { text, setText, query, inputRef } = useCatalogSearch();

  const [panels, setPanels] = useState<DiagnosticPanel[]>([]);
  const [availableTests, setAvailableTests] = useState<DiagnosticTest[]>([]);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [deactivating, setDeactivating] = useState<DiagnosticPanel | null>(
    null,
  );
  // Outlives the popup: closing it by mistake does not lose the picked tests.
  const [draft, setDraft] = useState<PanelDraft>(EMPTY_PANEL_DRAFT);
  const latestRequest = useRef(0);

  const fetchPanelsAndTests = useCallback(async (): Promise<void> => {
    const request = ++latestRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const [panelsData, testsData] = await Promise.all([
        service.listPanels({ q: query || undefined }),
        service.listTests({ isActive: true }),
      ]);
      if (request !== latestRequest.current) return;
      setPanels(panelsData);
      setAvailableTests(testsData);
      setHasLoaded(true);
    } catch (failure) {
      if (request !== latestRequest.current) return;
      setError(describeError(failure, t, "settings:panels.load_failed"));
    }
    setIsLoading(false);
  }, [query, service, t]);

  useEffect(() => {
    void fetchPanelsAndTests();
  }, [fetchPanelsAndTests]);

  const inScope = useMemo(() => {
    const words = text.trim().toLowerCase();
    return panels.filter(
      (panel) =>
        !words ||
        panel.code.toLowerCase().includes(words) ||
        panel.name.toLowerCase().includes(words),
    );
  }, [panels, text]);
  const visible = useMemo(
    () => inScope.filter(matchesStatus[status]),
    [inScope, status],
  );

  const totals = useMemo(() => {
    const tests = panels.reduce(
      (sum, panel) => sum + (panel.test_ids?.length || 0),
      0,
    );
    return {
      tests,
      average: panels.length > 0 ? Math.round(tests / panels.length) : 0,
    };
  }, [panels]);

  /** Resolves to a message when it failed, so the popup can show it. */
  async function setActive(
    panel: DiagnosticPanel,
    isActive: boolean,
  ): Promise<string | null> {
    try {
      const updated = await service.updatePanel(panel.id, {
        is_active: isActive,
      });
      setPanels((known) =>
        known.map((row) =>
          row.id === panel.id ? { ...row, is_active: updated.is_active } : row,
        ),
      );
      pushSuccessToast(
        t(
          updated.is_active
            ? "settings:panels.toast_activated"
            : "settings:panels.toast_deactivated",
        ),
      );
      return null;
    } catch (failure) {
      return describeError(failure, t, "settings:panels.status_failed");
    }
  }

  const isNarrowed = text.trim() !== "" || status !== "all";

  return (
    <div className={ui.page}>
      <ResultsToastHost />
      <CatalogHeader
        section="panels"
        title={t("settings:panels.title")}
        subtitle={t("settings:panels.subtitle")}
        actionLabel={t("settings:panels.create")}
        onAction={() => setIsCreating(true)}
        onSwitch={onSwitchToTests}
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

      <section className={ui.card} aria-label={t("settings:panels.list_aria")}>
        <div className={styles.toolbar}>
          <div className={styles.searchRow}>
            <CatalogSearch
              inputRef={inputRef}
              value={text}
              onChange={setText}
              label={t("settings:panels.search_placeholder")}
            />
            <RefreshButton
              label={t("settings:panels.refresh_title")}
              busy={isLoading}
              onClick={() => void fetchPanelsAndTests()}
            />
          </div>
          <div className={styles.filterRow}>
            <CatalogFilters
              label={t("settings:catalog.filter_aria")}
              selected={status}
              onSelect={setStatus}
              options={(["all", "active", "inactive"] as const).map((id) => ({
                id,
                label: t(`settings:panels.filter_${id}`),
                count: hasLoaded
                  ? inScope.filter(matchesStatus[id]).length
                  : null,
              }))}
            />
            {panels.length > 0 ? (
              <p className={styles.totals}>
                {t("settings:panels.totals", {
                  tests: totals.tests,
                  average: totals.average,
                })}
              </p>
            ) : null}
          </div>
        </div>

        <p className={ui.srOnly} role="status">
          {isLoading
            ? t("settings:panels.loading")
            : t("settings:panels.shown", { count: visible.length })}
        </p>

        {error && hasLoaded ? (
          <div className={styles.inset}>
            <Notice onRetry={() => void fetchPanelsAndTests()}>{error}</Notice>
          </div>
        ) : null}

        {visible.length > 0 ? (
          <ul className={styles.list}>
            {visible.map((panel) => (
              <PanelRow
                key={panel.id}
                panel={panel}
                isOpen={openId === panel.id}
                onToggle={() =>
                  setOpenId(openId === panel.id ? null : panel.id)
                }
                onDeactivate={() => setDeactivating(panel)}
                onActivate={async () => {
                  const failure = await setActive(panel, true);
                  if (failure) setNotice(failure);
                  else focusRow(panel.id);
                }}
                onPrice={async (amount) => {
                  await service.setPanelPrice(panel.id, { amount });
                  setPanels((known) =>
                    known.map((row) =>
                      row.id === panel.id ? { ...row, price: amount } : row,
                    ),
                  );
                  pushSuccessToast(t("settings:panels.toast_price"));
                }}
              />
            ))}
          </ul>
        ) : !hasLoaded && error ? (
          <CatalogState
            error
            title={t("settings:panels.load_failed")}
            body={error}
            action={
              <button
                type="button"
                onClick={() => void fetchPanelsAndTests()}
                className={ui.primary}
              >
                {t("common:actions.retry")}
              </button>
            }
          />
        ) : !hasLoaded || (isLoading && !isNarrowed) ? (
          <div aria-hidden="true">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className={styles.ghostRow}>
                <span className={ui.ghost} />
                <span className={ui.ghost} />
              </div>
            ))}
          </div>
        ) : isNarrowed ? (
          <CatalogState
            title={t(
              text.trim()
                ? "settings:panels.no_match_title"
                : `settings:panels.none_${status}_title`,
            )}
            body={t(
              text.trim()
                ? "settings:panels.no_match_body"
                : `settings:panels.none_${status}_body`,
            )}
            action={
              <button
                type="button"
                onClick={() => {
                  setText("");
                  setStatus("all");
                  inputRef.current?.focus();
                }}
                className={ui.secondary}
              >
                {t("settings:panels.show_all")}
              </button>
            }
          />
        ) : (
          <CatalogState
            title={t("settings:panels.empty_title")}
            body={t("settings:panels.empty_body")}
            action={
              <button
                type="button"
                onClick={() => setIsCreating(true)}
                className={ui.primary}
              >
                {t("settings:panels.create")}
              </button>
            }
          />
        )}
      </section>

      {isCreating ? (
        <CreatePanelDialog
          draft={draft}
          onDraft={setDraft}
          tests={availableTests}
          testsLoading={!hasLoaded && isLoading}
          service={service}
          onClose={() => setIsCreating(false)}
          onCreated={(panel) => {
            setDraft(EMPTY_PANEL_DRAFT);
            setIsCreating(false);
            // Show the new panel open, whatever was being filtered.
            setText("");
            setStatus("all");
            setOpenId(panel.id);
            pushSuccessToast(t("settings:panels.toast_created"));
            void fetchPanelsAndTests();
          }}
          onCreatedWithoutPrice={(name) => {
            setDraft(EMPTY_PANEL_DRAFT);
            setIsCreating(false);
            setNotice(t("settings:panels.created_without_price", { name }));
            void fetchPanelsAndTests();
          }}
        />
      ) : null}

      {deactivating ? (
        <DeactivatePanelDialog
          panel={deactivating}
          onClose={() => setDeactivating(null)}
          onConfirm={async () => {
            const failure = await setActive(deactivating, false);
            if (!failure) {
              setDeactivating(null);
              focusRow(deactivating.id);
            }
            return failure;
          }}
        />
      ) : null}
    </div>
  );
}

export default TestPanelsScreen;
