import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { messageForError } from "../../lib/errors";
import { Icon } from "./InboxParts";
import { cx, useDurationText } from "./inboxText";
import { newDraft } from "./draft";
import { inboxService } from "./inboxService";
import { windowState } from "./inboxTime";
import { TemplatePicker } from "./TemplatePicker";
import type { Conversation, Draft, OutgoingMessage } from "./types";
import styles from "./InboxScreen.module.css";

const MAX_LENGTH = 4096;

interface Props {
  conversation: Conversation;
  now: number;
  /** WhatsApp is off or not connected: nothing can be sent at all. */
  blocked: boolean;
  draft: Draft | undefined;
  onDraft: (update: (draft: Draft | undefined) => Draft) => void;
}

export function Composer({
  conversation,
  now,
  blocked,
  draft,
  onDraft,
}: Props): JSX.Element {
  const { t } = useTranslation(["inbox", "common"]);
  const durationText = useDurationText();
  const queryClient = useQueryClient();
  const input = useRef<HTMLTextAreaElement>(null);
  const templateButton = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const window = windowState(conversation, now);
  const canType = window.kind !== "closed" && !blocked;

  const text = draft?.text ?? "";
  // A template has its own key, renewed when the choice or a blank changes.
  const templateSend = useRef({ message: "", key: "" });

  const quickReplies = useQuery({
    queryKey: ["inbox", "quick-replies"],
    queryFn: ({ signal }) => inboxService.quickReplies(signal),
  });

  const send = useMutation({
    mutationFn: ({ key, message }: { key: string; message: OutgoingMessage }) =>
      inboxService.send(conversation.id, key, message),
    onSuccess: (_, sent) => {
      templateSend.current = { message: "", key: "" };
      setPicking(false);
      if ("body" in sent.message) {
        // Keep anything typed since; only the sent words go.
        onDraft((now) =>
          now && now.key !== sent.key ? now : { text: "", key: "" },
        );
      }
    },
    // Also on failure: "window closed" means our copy is out of date.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["inbox"] }),
  });

  // Grow with the text, up to the CSS max-height.
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [text]);

  const edit = (next: string): void => {
    if (!send.isPending) send.reset();
    onDraft(() => newDraft(next));
  };

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    const body = text.trim();
    if (!draft || !body || !canType || send.isPending) return;
    send.mutate({ key: draft.key, message: { body } });
  };

  return (
    <form className={styles.composer} onSubmit={submit}>
      {blocked ? null : window.kind === "closed" ? (
        <p className={cx(styles.window, styles.windowClosed)}>
          <Icon name="lock_clock" />
          {t("composer.closed")}
        </p>
      ) : window.kind === "closing" ? (
        <p className={cx(styles.window, styles.windowClosing)}>
          <Icon name="schedule" />
          {t("composer.closing", { time: durationText(window.left) })}
        </p>
      ) : null}

      {canType && quickReplies.data?.results.length ? (
        <div
          role="group"
          aria-label={t("composer.quick_replies")}
          className={styles.quickReplies}
        >
          {quickReplies.data.results.map((reply) => (
            <button
              key={reply.id}
              type="button"
              dir="auto"
              title={reply.body}
              onClick={() => {
                edit(text.trim() ? `${text.trim()} ${reply.body}` : reply.body);
                input.current?.focus();
              }}
            >
              {reply.title}
            </button>
          ))}
        </div>
      ) : null}

      {send.isError && !picking ? (
        <p role="alert" className={styles.error}>
          {messageForError(send.error, t)}
        </p>
      ) : null}

      <div className={styles.composerRow}>
        <button
          ref={templateButton}
          type="button"
          className={cx(
            styles.templateButton,
            window.kind === "closed" && !blocked && styles.templatePrimary,
          )}
          disabled={blocked}
          onClick={() => {
            send.reset();
            setPicking(true);
          }}
        >
          <Icon name="description" />
          <span>{t("composer.templates")}</span>
        </button>
        <textarea
          ref={input}
          rows={1}
          dir="auto"
          value={text}
          maxLength={MAX_LENGTH}
          disabled={!canType}
          aria-label={t("composer.label")}
          placeholder={t(
            blocked
              ? "composer.placeholder_blocked"
              : canType
                ? "composer.placeholder"
                : "composer.placeholder_closed",
          )}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <button
          type="submit"
          className={styles.sendButton}
          aria-label={t("composer.send")}
          disabled={!canType || !text.trim() || send.isPending}
        >
          <Icon name="arrow_upward" />
        </button>
      </div>

      {picking ? (
        <TemplatePicker
          triggerRef={templateButton}
          busy={send.isPending}
          error={send.isError ? messageForError(send.error, t) : null}
          onClose={() => setPicking(false)}
          onSend={(templateId, params) => {
            const message = { template_id: templateId, params };
            const same = JSON.stringify(message);
            if (templateSend.current.message !== same) {
              templateSend.current = {
                message: same,
                key: crypto.randomUUID(),
              };
            }
            send.mutate({ key: templateSend.current.key, message });
          }}
        />
      ) : null}
    </form>
  );
}
