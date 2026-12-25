/**
 * Screen 30: Exceptions triage desk (/exceptions).
 *
 * Reads like a bench queue: the rack says how bad and how old, the tabs say
 * how many of each kind, the rows say who, what, where and the next step.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, RefreshCw, Search } from "lucide-react";
import {
  SeverityRack,
  TriageEmpty,
  TriageError,
  TriageGroupHeader,
  TriageList,
  TriageRow,
  TriageSkeleton,
  TriageTabs,
  type RackLane,
} from "../../components/ui/triage";
import control from "../../components/ui/triage/control.module.css";
import { messageForError } from "../../lib/errors";
import { canAccessPath } from "../auth/access";
import { useAuthStore } from "../auth/authStore";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushErrorToast } from "../results/resultsNotifications";
import desk from "../results/ui/desk.module.css";
import { formatWait, minutesSince, useNow } from "../results/ui/wait";
import {
  KIND,
  TRIAGE_ORDER,
  TRIAGE_TONES,
  inTriageOrder,
  matchesSearch,
} from "./exceptionModel";
import { refreshExceptions, useExceptionsFeed } from "./exceptionsFeed";
import { describeException } from "./exceptionView";
import type { ExceptionItem, ExceptionKind } from "./types";
import styles from "./ExceptionsScreen.module.css";

type Filter = "all" | ExceptionKind;
const PANEL_ID = "exceptions-panel";

function ExceptionRow({
  item,
  now,
}: {
  item: ExceptionItem;
  now: number;
}): JSX.Element {
  const { t } = useTranslation(["reports", "common"]);
  const role = useAuthStore((state) => state.user?.role);
  const view = describeException(item, t);
  const { tone } = KIND[item.kind];
  const isService = item.kind === "integration_off";
  /* Only the services screen is closed to some roles that see this list. */
  const canOpen = !isService || canAccessPath(role, view.href);

  return (
    <TriageRow
      testId={`exception-row-${item.kind}`}
      tone={tone}
      minutes={minutesSince(item.created_at, now)}
      title={view.title}
      titleNote={view.titleNote}
      subject={view.subject}
      subjectNote={view.subjectNote}
      place={isService ? undefined : <bdi dir="ltr">{item.reference_code}</bdi>}
      placeNote={item.branch_name ? <bdi>{item.branch_name}</bdi> : undefined}
      action={
        canOpen ? (
          <Link
            to={view.href}
            className={[
              tone === "critical" ? desk.primary : desk.secondary,
              control.control,
              styles.action,
            ].join(" ")}
          >
            <span>{view.actionLabel}</span>
            <ArrowRight
              className={[desk.icon, "rtl:rotate-180"].join(" ")}
              aria-hidden="true"
            />
          </Link>
        ) : (
          <span className={styles.askOwner}>
            {t("reports:triage.ask_owner")}
          </span>
        )
      }
    />
  );
}

export function ExceptionsScreen(): JSX.Element {
  const { t } = useTranslation(["reports", "common"]);
  const { data, status, error, checkedAt } = useExceptionsFeed();
  const now = useNow();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const loading = status === "loading";
  const describeError = (err: unknown): string =>
    messageForError(err, (key) => t(`common:${key}`));

  useEffect(() => {
    void refreshExceptions();
  }, []);

  /* "/" focuses search when not already typing. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")
      )
        return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* With a list on screen a failed refresh is a toast; the list stays. */
  const refresh = async (): Promise<void> => {
    const next = await refreshExceptions();
    if (next.status === "error" && next.data)
      pushErrorToast(describeError(next.error));
  };

  const ordered = useMemo(() => inTriageOrder(data?.results ?? []), [data]);
  const groups = useMemo(() => {
    const visible = ordered.filter(
      (item) =>
        (filter === "all" || item.kind === filter) &&
        matchesSearch(item, query),
    );
    return TRIAGE_ORDER.map((kind) => ({
      kind,
      items: visible.filter((item) => item.kind === kind),
    })).filter((group) => group.items.length > 0);
  }, [ordered, filter, query]);

  const searching = query.trim() !== "";
  const clearFilters = (): void => {
    setFilter("all");
    setQuery("");
    searchRef.current?.focus();
  };

  const lanes: RackLane[] = TRIAGE_TONES.map((tone) => {
    const items = ordered
      .filter((item) => KIND[item.kind].tone === tone)
      .map((item) => ({
        id: item.id,
        minutes: minutesSince(item.created_at, now),
      }))
      .sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1));
    const longest = items[0]?.minutes ?? null;
    return {
      tone,
      items,
      label: t(`reports:triage.tone.${tone}`),
      total: TRIAGE_ORDER.filter((kind) => KIND[kind].tone === tone).reduce(
        (sum, kind) => sum + (data?.counts[kind] ?? 0),
        0,
      ),
      summary:
        items.length === 0
          ? t("reports:triage.none_open")
          : longest === null
            ? t("reports:triage.no_time")
            : t("reports:triage.longest", {
                wait: `\u2066${formatWait(longest)}\u2069`,
              }),
    };
  });

  const checked = checkedAt
    ? new Date(checkedAt).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Karachi",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const total = data?.counts.total ?? 0;

  return (
    <div className={desk.page}>
      <ResultsToastHost />

      <header className={desk.header}>
        <div>
          <h1 className={desk.title}>{t("reports:exceptions.title")}</h1>
          <p className={[desk.subtitle, styles.subtitle].join(" ")}>
            {t("reports:exceptions.subtitle")}
          </p>
        </div>
        <div className={desk.headerActions}>
          {checked ? (
            <span className={styles.checked}>
              {t("reports:exceptions.last_checked_at")}{" "}
              <bdi dir="ltr">{checked}</bdi>
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className={[desk.secondary, control.control].join(" ")}
          >
            <RefreshCw className={desk.icon} aria-hidden="true" />
            {t("common:actions.refresh")}
          </button>
        </div>
      </header>

      {!data ? (
        <div className={desk.card}>
          {status === "error" ? (
            <TriageError
              message={describeError(error)}
              onRetry={() => void refreshExceptions()}
            />
          ) : (
            <TriageSkeleton />
          )}
        </div>
      ) : total === 0 ? (
        <div className={desk.card}>
          <TriageEmpty
            testId="exceptions-empty-state"
            title={t("reports:exceptions.empty_title")}
            body={t("reports:exceptions.empty_body")}
          />
        </div>
      ) : (
        <>
          <SeverityRack lanes={lanes} label={t("reports:triage.rack_label")} />

          <div className={styles.toolbar}>
            <div className={styles.search}>
              <Search className={styles.searchIcon} aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                name="exceptions-search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("reports:exceptions.search_placeholder")}
                aria-label={t("reports:exceptions.search_placeholder")}
                className={[
                  desk.input,
                  control.control,
                  styles.searchInput,
                ].join(" ")}
              />
            </div>
            <TriageTabs<Filter>
              label={t("reports:exceptions.triage_strip_aria")}
              panelId={PANEL_ID}
              value={filter}
              onChange={setFilter}
              tabs={[
                { id: "all", label: t("reports:triage.all"), count: total },
                ...TRIAGE_ORDER.filter(
                  (kind) => data.counts[kind] !== undefined,
                ).map((kind) => ({
                  id: kind,
                  label: t(`reports:exceptions.strip_${KIND[kind].key}`),
                  count: data.counts[kind] ?? 0,
                })),
              ]}
            />
          </div>

          <div
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={`${PANEL_ID}-tab-${filter}`}
            className={styles.groups}
          >
            {searching ? (
              <p role="status" className={styles.found}>
                {t("reports:exceptions.showing_count", {
                  shown: groups.reduce((n, group) => n + group.items.length, 0),
                  total,
                })}
              </p>
            ) : null}
            {groups.length === 0 ? (
              <div className={desk.card}>
                <TriageEmpty
                  title={
                    searching
                      ? t("reports:exceptions.filtered_empty_title")
                      : t("reports:triage.kind_empty_title")
                  }
                  body={
                    searching
                      ? t("reports:exceptions.filtered_empty_body")
                      : t("reports:triage.kind_empty_body")
                  }
                  action={
                    <button
                      type="button"
                      onClick={clearFilters}
                      className={[desk.secondary, control.control].join(" ")}
                    >
                      {searching
                        ? t("reports:exceptions.clear_filters")
                        : t("reports:triage.show_all")}
                    </button>
                  }
                />
              </div>
            ) : (
              groups.map(({ kind, items }) => (
                <section
                  key={kind}
                  className={styles.group}
                  aria-labelledby={`group-${kind}`}
                  data-testid={`exception-group-${kind}`}
                >
                  <TriageGroupHeader
                    id={`group-${kind}`}
                    icon={KIND[kind].icon}
                    title={t(`reports:exceptions.${KIND[kind].key}_title`)}
                    help={t(`reports:exceptions.${KIND[kind].key}_subtitle`)}
                  />
                  <TriageList labelledBy={`group-${kind}`}>
                    {items.map((item) => (
                      <ExceptionRow key={item.id} item={item} now={now} />
                    ))}
                  </TriageList>
                </section>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
export default ExceptionsScreen;
