import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { messageForError } from "../../lib/errors";
import { formatClock, formatDate } from "../../lib/format";
import { Composer } from "./Composer";
import { newDraft } from "./draft";
import { Icon, Notice, Skeleton } from "./InboxParts";
import { cx, formatNumber, useConversationName } from "./inboxText";
import { inboxService, type ConversationAction } from "./inboxService";
import { CHAT_POLL_MS } from "./inboxTime";
import type { ChatMessage, Conversation, Draft } from "./types";
import styles from "./InboxScreen.module.css";

const LINK = "{{report_link}}";

interface Props {
  conversation: Conversation;
  limit: number;
  now: number;
  sendingBlocked: boolean;
  draft: Draft | undefined;
  onDraft: (update: (draft: Draft | undefined) => Draft) => void;
  onMore: () => void;
  onBack: () => void;
  onOpenPatient: () => void;
}

export function ChatPane({
  conversation,
  limit,
  now,
  sendingBlocked,
  draft,
  onDraft,
  onMore,
  onBack,
  onOpenPatient,
}: Props): JSX.Element {
  const { t } = useTranslation(["inbox", "common"]);
  const nameOf = useConversationName();
  const queryClient = useQueryClient();
  const { id } = conversation;

  const messages = useQuery({
    queryKey: ["inbox", "messages", id, limit],
    queryFn: ({ signal }) => inboxService.messages(id, limit, signal),
    refetchInterval: CHAT_POLL_MS,
    placeholderData: (previous) => previous,
  });

  const act = useMutation({
    mutationFn: (action: ConversationAction) => inboxService.act(id, action),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["inbox"] }),
  });

  // Reading the chat clears its badge, but only while someone can see it.
  const { mutate: markRead } = useMutation({
    mutationFn: () => inboxService.act(id, "read"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["inbox"] }),
  });
  useEffect(() => {
    if (conversation.unread_count === 0) return;
    const read = (): void => {
      if (document.visibilityState === "visible") markRead();
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [conversation.unread_count, markRead]);

  return (
    <section aria-label={t("chat.label")} className={styles.chat}>
      <header className={styles.chatHead}>
        <button
          type="button"
          className={cx(styles.iconButton, styles.onlyNarrow)}
          aria-label={t("chat.back")}
          onClick={onBack}
        >
          <Icon name="arrow_back" flip />
        </button>
        <div className={styles.chatWho}>
          <h2 tabIndex={-1} data-view-heading className={styles.chatName}>
            <bdi>{nameOf(conversation)}</bdi>
          </h2>
          <p className={styles.chatMeta}>
            {conversation.number ? (
              <bdi dir="ltr">{formatNumber(conversation.number)}</bdi>
            ) : (
              t("chat.number_hidden")
            )}
          </p>
        </div>
        <button
          type="button"
          className={cx(styles.iconButton, styles.onlyNoPanel)}
          aria-label={t("chat.open_patient")}
          title={t("chat.open_patient")}
          onClick={onOpenPatient}
        >
          <Icon name="badge" />
        </button>
      </header>

      <div className={styles.handler}>
        <p role="status">
          <Icon name={conversation.bot_paused ? "person" : "chat"} />
          {conversation.bot_paused
            ? conversation.taken_over_by
              ? t("chat.handled_by", { name: conversation.taken_over_by })
              : t("chat.handled_by_staff")
            : t("chat.bot_on")}
        </p>
        <div className={styles.handlerActions}>
          {conversation.awaiting_since ? (
            <button
              type="button"
              className={styles.textButton}
              disabled={act.isPending}
              onClick={() => act.mutate("mark-answered")}
            >
              {t("chat.mark_answered")}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.textButton}
            disabled={act.isPending}
            onClick={() =>
              act.mutate(conversation.bot_paused ? "hand-back" : "take-over")
            }
          >
            {t(conversation.bot_paused ? "chat.hand_back" : "chat.take_over")}
          </button>
        </div>
      </div>
      {act.isError ? (
        <p role="alert" className={styles.error}>
          {messageForError(act.error, t)}
        </p>
      ) : null}

      {messages.data ? (
        <Messages
          rows={messages.data.results}
          hasMore={messages.data.has_more}
          onMore={onMore}
          onReuse={(text) => onDraft(() => newDraft(text))}
        />
      ) : (
        <div className={styles.messages}>
          {messages.isError ? (
            <Notice icon="error" title={t("chat.failed")} />
          ) : (
            <Skeleton rows={4} />
          )}
        </div>
      )}

      <Composer
        conversation={conversation}
        now={now}
        blocked={sendingBlocked}
        draft={draft}
        onDraft={onDraft}
      />
    </section>
  );
}

function Messages({
  rows,
  hasMore,
  onMore,
  onReuse,
}: {
  rows: ChatMessage[];
  hasMore: boolean;
  onMore: () => void;
  onReuse: (text: string) => void;
}): JSX.Element {
  const { t } = useTranslation("inbox");
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const height = useRef(0);
  const lastId = rows[rows.length - 1]?.id;
  const firstId = rows[0]?.id;

  // Only messages that arrive while the chat is open animate in.
  const opened = useRef<Set<string> | null>(null);
  opened.current ??= new Set(rows.map((row) => row.id));
  const isNew = useMemo(() => {
    const seen = opened.current ?? new Set<string>();
    const firstSeen = rows.findIndex((row) => seen.has(row.id));
    return new Set(
      rows
        .slice(firstSeen === -1 ? 0 : firstSeen)
        .filter((row) => !seen.has(row.id))
        .map((row) => row.id),
    );
  }, [rows]);

  // Follow new messages unless staff scrolled up; hold still when older ones
  // are added above.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (pinned.current) element.scrollTop = element.scrollHeight;
    else element.scrollTop += element.scrollHeight - height.current;
    height.current = element.scrollHeight;
  }, [firstId]);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (pinned.current) element.scrollTop = element.scrollHeight;
    height.current = element.scrollHeight;
  }, [lastId]);

  return (
    <div
      ref={box}
      // Scrollable, so it must be reachable by keyboard.
      tabIndex={0}
      role="log"
      aria-label={t("chat.messages")}
      className={styles.messages}
      onScroll={(event) => {
        const el = event.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {hasMore ? (
        <button type="button" className={styles.more} onClick={onMore}>
          {t("chat.earlier")}
        </button>
      ) : null}
      {rows.map((row, index) => {
        const day = formatDate(row.occurred_at);
        const previous = rows[index - 1];
        return (
          <Fragment key={row.id}>
            {!previous || formatDate(previous.occurred_at) !== day ? (
              <p className={styles.day}>
                <bdi dir="ltr">{day}</bdi>
              </p>
            ) : null}
            <Bubble row={row} entering={isNew.has(row.id)} onReuse={onReuse} />
          </Fragment>
        );
      })}
    </div>
  );
}

function Bubble({
  row,
  entering,
  onReuse,
}: {
  row: ChatMessage;
  entering: boolean;
  onReuse: (text: string) => void;
}): JSX.Element {
  const { t } = useTranslation("inbox");
  const out = row.direction === "out";
  const failed = row.status === "failed";
  const isMedia = row.kind !== "text" && row.kind !== "template";
  return (
    <div
      className={cx(
        styles.bubbleRow,
        out && styles.bubbleOut,
        entering && styles.entering,
      )}
    >
      <div
        className={cx(
          styles.bubble,
          row.sender === "staff" && styles.bubbleStaff,
          failed && styles.bubbleFailed,
        )}
      >
        {out ? (
          <p className={styles.bubbleFrom}>
            {row.sender === "bot"
              ? t("chat.bot")
              : (row.staff_name ?? t("chat.staff"))}
          </p>
        ) : null}
        {isMedia ? (
          <p className={styles.media}>
            <Icon name="description" />
            {t(`chat.kind.${row.kind}`, t("chat.kind.other"))}
          </p>
        ) : null}
        {row.body ? (
          <p dir="auto" className={styles.bubbleBody}>
            {withLinkChip(row, t("chat.report_link"))}
          </p>
        ) : null}
        <p className={styles.bubbleMeta}>
          <time dateTime={row.occurred_at}>{formatClock(row.occurred_at)}</time>
          {row.status ? <span>{t(`chat.status.${row.status}`)}</span> : null}
        </p>
      </div>
      {failed ? (
        <p className={styles.failure}>
          {t(`chat.failure.${row.error_code}`, t("chat.failure.other"))}
          {row.sender === "staff" && row.kind === "text" ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => onReuse(row.body)}
            >
              {t("chat.write_again")}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/** The real link is secret and never stored, so staff see a label instead. */
function withLinkChip(row: ChatMessage, label: string): ReactNode {
  if (!row.has_report_link) return row.body;
  return row.body.split(LINK).map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? <span className={styles.linkChip}>{label}</span> : null}
      {part}
    </Fragment>
  ));
}
