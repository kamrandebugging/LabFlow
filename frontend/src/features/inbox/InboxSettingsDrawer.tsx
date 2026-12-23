import { useState, type FormEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { VeylaToggle } from "../../components/ui/VeylaToggle";
import { messageForError } from "../../lib/errors";
import { VeylaDrawer } from "../patients/VeylaDrawer";
import { Icon } from "./InboxParts";
import { inboxService } from "./inboxService";
import type { InboxSettings, ReplyLanguage } from "./types";
import styles from "./InboxScreen.module.css";

const LANGUAGES: ReplyLanguage[] = ["en", "ur", "roman_ur"];

/** Owner and Manager: switch WhatsApp on, set timings, keep quick replies. */
export function InboxSettingsDrawer({
  settings,
  triggerRef,
  onClose,
}: {
  settings: InboxSettings;
  triggerRef: RefObject<HTMLElement>;
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation(["inbox", "common"]);
  const queryClient = useQueryClient();
  const [timingsEn, setTimingsEn] = useState(settings.timings_en);
  const [timingsUr, setTimingsUr] = useState(settings.timings_ur);
  const save = useMutation({
    mutationFn: inboxService.saveSettings,
    onSuccess: (next) => queryClient.setQueryData(["inbox", "settings"], next),
  });
  return createPortal(
    <VeylaDrawer
      open
      width="narrow"
      title={t("settings.title")}
      subtitle={settings.display_number || t("settings.not_connected")}
      triggerRef={triggerRef}
      onClose={onClose}
    >
      <div className={styles.drawerStack}>
        <div className={styles.optIn}>
          <div>
            <p className={styles.optInTitle}>{t("settings.enabled")}</p>
            <p className={styles.hint}>
              {t(
                settings.is_connected
                  ? "settings.enabled_hint"
                  : "settings.connect_hint",
              )}
            </p>
          </div>
          <VeylaToggle
            checked={settings.is_enabled}
            disabled={!settings.is_connected || save.isPending}
            label={t("settings.enabled")}
            onChange={(next) => save.mutate({ is_enabled: next })}
          />
        </div>

        <form
          className={styles.drawerStack}
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ timings_en: timingsEn, timings_ur: timingsUr });
          }}
        >
          <h3 className={styles.sectionTitle}>{t("settings.timings")}</h3>
          <p className={styles.hint}>{t("settings.timings_hint")}</p>
          <label className={styles.field}>
            <span>{t("settings.timings_en")}</span>
            <input
              dir="ltr"
              value={timingsEn}
              maxLength={300}
              onChange={(event) => setTimingsEn(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span>{t("settings.timings_ur")}</span>
            <input
              dir="rtl"
              value={timingsUr}
              maxLength={300}
              onChange={(event) => setTimingsUr(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className={styles.primary}
            disabled={save.isPending}
          >
            {t("common:actions.save")}
          </button>
          {save.isError ? (
            <p role="alert" className={styles.error}>
              {messageForError(save.error, t)}
            </p>
          ) : save.isSuccess ? (
            <p role="status" className={styles.hint}>
              {t("settings.saved")}
            </p>
          ) : null}
        </form>

        <QuickReplies />
      </div>
    </VeylaDrawer>,
    document.body,
  );
}

function QuickReplies(): JSX.Element {
  const { t } = useTranslation(["inbox", "common"]);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [language, setLanguage] = useState<ReplyLanguage>("en");
  const replies = useQuery({
    queryKey: ["inbox", "quick-replies"],
    queryFn: ({ signal }) => inboxService.quickReplies(signal),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["inbox", "quick-replies"] });
  const add = useMutation({
    mutationFn: inboxService.addQuickReply,
    onSuccess: () => {
      setTitle("");
      setBody("");
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: inboxService.deleteQuickReply,
    onSuccess: refresh,
  });
  const error = add.error ?? remove.error;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (title.trim() && body.trim())
      add.mutate({ title: title.trim(), body: body.trim(), language });
  };

  return (
    <section className={styles.drawerStack}>
      <h3 className={styles.sectionTitle}>{t("settings.quick_replies")}</h3>
      {replies.data?.results.length === 0 ? (
        <p className={styles.hint}>{t("settings.no_quick_replies")}</p>
      ) : null}
      <ul className={styles.savedReplies}>
        {replies.data?.results.map((reply) => (
          <li key={reply.id}>
            <div dir="auto">
              <strong>{reply.title}</strong>
              <p>{reply.body}</p>
            </div>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t("settings.delete_reply", { title: reply.title })}
              disabled={remove.isPending}
              onClick={() => remove.mutate(reply.id)}
            >
              <Icon name="delete" />
            </button>
          </li>
        ))}
      </ul>
      <form className={styles.drawerStack} onSubmit={submit}>
        <label className={styles.field}>
          <span>{t("settings.reply_title")}</span>
          <input
            dir="auto"
            value={title}
            maxLength={60}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t("settings.reply_body")}</span>
          <textarea
            dir="auto"
            rows={3}
            value={body}
            maxLength={1000}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t("settings.reply_language")}</span>
          <select
            value={language}
            onChange={(event) =>
              setLanguage(event.target.value as ReplyLanguage)
            }
          >
            {LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {t(`settings.language_${value}`)}
              </option>
            ))}
          </select>
        </label>
        {error ? (
          <p role="alert" className={styles.error}>
            {messageForError(error, t)}
          </p>
        ) : null}
        <button
          type="submit"
          className={styles.secondary}
          disabled={!title.trim() || !body.trim() || add.isPending}
        >
          {t("settings.add_reply")}
        </button>
      </form>
    </section>
  );
}
