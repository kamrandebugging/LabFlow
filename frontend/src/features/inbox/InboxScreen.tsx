/**
 * WhatsApp Inbox: conversations, one chat, and the patient behind it.
 *
 * The open chat lives in the address (?c=…&view=patient) so Back works on a
 * phone, where only one of the three columns is on screen. It is a query and
 * not a path because the shell replays its page transition on every new path.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { useAuthStore } from "../auth/authStore";
import { ChatPane } from "./ChatPane";
import { ConversationList } from "./ConversationList";
import { InboxSettingsDrawer } from "./InboxSettingsDrawer";
import { Icon, Notice, Skeleton } from "./InboxParts";
import { cx } from "./inboxText";
import { inboxService } from "./inboxService";
import { CHAT_POLL_MS, LIST_POLL_MS, useNow } from "./inboxTime";
import { PatientPanel } from "./PatientPanel";
import type { ConversationFilter } from "./types";
import styles from "./InboxScreen.module.css";

const PAGE = 50;

export function InboxScreen(): JSX.Element {
  const { t } = useTranslation("inbox");
  const role = useAuthStore((state) => state.user?.role);
  const canManage = role === "owner" || role === "manager";
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("c");
  const showPatient = params.get("view") === "patient";

  const now = useNow();
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 300);
  const [listLimit, setListLimit] = useState(PAGE);
  const [chatLimit, setChatLimit] = useState(PAGE);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);

  const settings = useQuery({
    queryKey: ["inbox", "settings"],
    queryFn: ({ signal }) => inboxService.settings(signal),
  });
  const list = useQuery({
    queryKey: ["inbox", "conversations", filter, query, listLimit],
    queryFn: ({ signal }) =>
      inboxService.conversations(
        { filter, q: query, limit: listLimit },
        signal,
      ),
    refetchInterval: LIST_POLL_MS,
    placeholderData: (previous) => previous,
  });
  const chat = useQuery({
    queryKey: ["inbox", "conversation", selectedId],
    queryFn: ({ signal }) =>
      inboxService.conversation(selectedId as string, signal),
    enabled: selectedId !== null,
    refetchInterval: CHAT_POLL_MS,
  });

  const open = (id: string): void => {
    setChatLimit(PAGE);
    // Opening from the list adds a step to go back to; switching does not.
    setParams({ c: id }, { replace: selectedId !== null });
  };
  const connection = settings.data;
  const blocked = !connection?.is_connected || !connection.is_enabled;

  return (
    <div className={styles.page}>
      <header
        className={cx(styles.header, selectedId && styles.headerWithChat)}
      >
        <div>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.subtitle}>{t("subtitle")}</p>
        </div>
        {canManage && connection ? (
          <button
            ref={settingsButton}
            type="button"
            className={styles.secondary}
            onClick={() => setSettingsOpen(true)}
          >
            <Icon name="tune" />
            {t("settings.open")}
          </button>
        ) : null}
      </header>

      {connection && blocked ? (
        <p role="status" className={styles.banner}>
          <Icon name="info" />
          {t(connection.is_connected ? "banner.off" : "banner.not_connected")}
        </p>
      ) : null}

      <div
        className={styles.columns}
        data-view={selectedId ? (showPatient ? "patient" : "chat") : "list"}
      >
        <ConversationList
          page={list.data}
          failed={list.isError}
          selectedId={selectedId}
          filter={filter}
          search={search}
          now={now}
          onFilter={(next) => {
            setFilter(next);
            setListLimit(PAGE);
          }}
          onSearch={setSearch}
          onSelect={open}
          onMore={() => setListLimit((limit) => limit + PAGE)}
        />

        {selectedId === null ? (
          <div className={cx(styles.chat, styles.nothingOpen)}>
            <Notice icon="chat" title={t("chat.none")} />
          </div>
        ) : chat.data ? (
          <>
            <ChatPane
              conversation={chat.data}
              limit={chatLimit}
              now={now}
              sendingBlocked={blocked}
              draft={drafts[selectedId] ?? ""}
              onDraft={(text) =>
                setDrafts((all) => ({ ...all, [selectedId]: text }))
              }
              onMore={() => setChatLimit((limit) => limit + PAGE)}
              onBack={() => setParams({}, { replace: true })}
              onOpenPatient={() =>
                setParams({ c: selectedId, view: "patient" })
              }
            />
            <PatientPanel
              conversationId={selectedId}
              onBack={() => setParams({ c: selectedId }, { replace: true })}
            />
          </>
        ) : (
          <div className={cx(styles.chat, styles.nothingOpen)}>
            {chat.isError ? (
              <Notice icon="error" title={t("chat.missing")}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => setParams({}, { replace: true })}
                >
                  {t("chat.back")}
                </button>
              </Notice>
            ) : (
              <Skeleton rows={4} />
            )}
          </div>
        )}
      </div>

      {settingsOpen && connection ? (
        <InboxSettingsDrawer
          settings={connection}
          triggerRef={settingsButton}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
}

function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
