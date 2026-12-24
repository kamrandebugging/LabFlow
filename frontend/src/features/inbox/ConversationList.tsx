import { useTranslation } from "react-i18next";

import { formatClock, formatDate } from "../../lib/format";
import { Icon, Notice, Skeleton } from "./InboxParts";
import { cx, useConversationName, useDurationText } from "./inboxText";
import { waitingFor, windowState } from "./inboxTime";
import type { Conversation, ConversationFilter, Page } from "./types";
import styles from "./InboxScreen.module.css";

const FILTERS: ConversationFilter[] = ["all", "unread", "waiting"];

interface Props {
  page: Page<Conversation> | undefined;
  failed: boolean;
  selectedId: string | null;
  filter: ConversationFilter;
  search: string;
  now: number;
  onFilter: (filter: ConversationFilter) => void;
  onSearch: (search: string) => void;
  onSelect: (id: string) => void;
  onMore: () => void;
}

export function ConversationList({
  page,
  failed,
  selectedId,
  filter,
  search,
  now,
  onFilter,
  onSearch,
  onSelect,
  onMore,
}: Props): JSX.Element {
  const { t } = useTranslation("inbox");
  const narrowed = filter !== "all" || search.trim() !== "";
  return (
    <section aria-label={t("list.label")} className={styles.list}>
      <div className={styles.listTools}>
        <label className={styles.search}>
          <Icon name="search" />
          <span className="sr-only">{t("list.search")}</span>
          <input
            type="search"
            dir="auto"
            value={search}
            placeholder={t("list.search")}
            onChange={(event) => onSearch(event.target.value)}
          />
        </label>
        <div
          role="group"
          aria-label={t("list.filter")}
          className={styles.filters}
        >
          {FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => onFilter(value)}
            >
              {t(`list.filter_${value}`)}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.listScroll}>
        {page === undefined ? (
          failed ? (
            <Notice icon="error" title={t("list.failed")} />
          ) : (
            <Skeleton rows={6} />
          )
        ) : page.results.length === 0 ? (
          <Notice
            icon="forum"
            title={t(narrowed ? "list.no_match" : "list.empty")}
          />
        ) : (
          <ul className={styles.rows}>
            {page.results.map((row) => (
              <li key={row.id}>
                <Row
                  row={row}
                  now={now}
                  selected={row.id === selectedId}
                  onSelect={onSelect}
                />
              </li>
            ))}
          </ul>
        )}
        {page?.has_more ? (
          <button type="button" className={styles.more} onClick={onMore}>
            {t("list.more")}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Row({
  row,
  now,
  selected,
  onSelect,
}: {
  row: Conversation;
  now: number;
  selected: boolean;
  onSelect: (id: string) => void;
}): JSX.Element {
  const { t } = useTranslation("inbox");
  const nameOf = useConversationName();
  const durationText = useDurationText();
  const waiting = waitingFor(row, now);
  const window = windowState(row, now);
  return (
    <button
      type="button"
      data-conversation={row.id}
      aria-current={selected ? "true" : undefined}
      className={cx(styles.row, selected && styles.rowSelected)}
      onClick={() => onSelect(row.id)}
    >
      <span className={styles.rowTop}>
        <bdi className={styles.rowName}>{nameOf(row)}</bdi>
        <time
          dir="ltr"
          className={styles.rowTime}
          dateTime={row.last_message_at ?? ""}
        >
          {rowTime(row.last_message_at, now)}
        </time>
      </span>
      <span className={styles.rowTop}>
        <Preview row={row} />
        {row.unread_count > 0 ? (
          // The key restarts the pop when the number changes.
          <span key={row.unread_count} className={styles.unread}>
            <span aria-hidden="true">{row.unread_count}</span>
            <span className="sr-only">
              {t("list.unread", { count: row.unread_count })}
            </span>
          </span>
        ) : null}
      </span>
      {waiting || window.kind === "closing" ? (
        <span className={styles.rowTags}>
          {waiting ? (
            <span className={cx(styles.tag, styles.tagWaiting)}>
              {t("list.waiting", { time: durationText(waiting) })}
            </span>
          ) : null}
          {window.kind === "closing" ? (
            <span className={styles.tag}>
              {t("list.closing", { time: durationText(window.left) })}
            </span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

function Preview({ row }: { row: Conversation }): JSX.Element {
  const { t } = useTranslation("inbox");
  const { sender, kind, body } = row.last_message;
  const words = body.replace(/\s*\{\{report_link\}\}\s*/g, " ").trim();
  const isMedia = kind !== "text" && kind !== "template";
  return (
    <span className={styles.rowPreview}>
      {sender === "bot" || sender === "staff" ? (
        <span className={styles.rowSender}>{t(`list.from_${sender}`)}</span>
      ) : null}
      {/* Its own direction, so the cut always falls at the end of the words. */}
      <span dir="auto" className={styles.rowWords}>
        {words || (isMedia ? t(`chat.kind.${kind}`, t("chat.kind.other")) : "")}
      </span>
    </span>
  );
}

/** Today: the time. Before today: the date. */
function rowTime(value: string | null, now: number): string {
  if (!value) return "";
  const recent = now - Date.parse(value) < 24 * 60 * 60 * 1000;
  return recent ? formatClock(value) : formatDate(value).slice(0, 6);
}
