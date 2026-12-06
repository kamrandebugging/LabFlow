/**
 * Help — locked Veyla design (Admin Foundation, Screen 2).
 *
 * ONE page, three tabs (Guides · Contact us · What's new), role-filtered:
 * each role sees only its own guides, its own contact topics, and its own
 * changelog entries. Guides are bundled i18n content covering ONLY flows
 * that exist in this repo; Contact us creates real SupportTickets; What's
 * new reads real ChangelogEntry rows seeded from real merged commits.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, MessageSquare, Search, Send } from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { messageForError } from "../../lib/errors";
import { formatDate } from "../../lib/format";
import { GUIDE_GROUPS, topicsForRole, visibleGuides } from "./guides";
import {
  supportService,
  type ChangelogItem,
  type SupportTicketDetail,
  type SupportTicketSummary,
} from "./supportService";
import styles from "./HelpScreen.module.css";

const HELP_TABS = ["guides", "contact", "whatsnew"] as const;
type HelpTab = (typeof HELP_TABS)[number];

export const HelpScreen: React.FC = () => {
  const { t } = useTranslation(["help", "common"]);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: HelpTab = (HELP_TABS as readonly string[]).includes(rawTab ?? "")
    ? (rawTab as HelpTab)
    : "guides";

  const selectTab = (next: HelpTab): void => {
    const p = new URLSearchParams(searchParams);
    p.set("tab", next);
    setSearchParams(p);
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />
      <header>
        <h1 className={styles.pageTitle}>{t("help:title")}</h1>
        <p className={styles.pageSubtitle}>{t("help:subtitle")}</p>
      </header>

      <nav className={styles.tabRow} aria-label={t("help:tabs_aria")}>
        {HELP_TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            className={`${styles.tab} ${tab === item ? styles.tabActive : ""}`}
            onClick={() => selectTab(item)}
          >
            {t(`help:tab_${item}`)}
          </button>
        ))}
      </nav>

      {tab === "guides" ? <GuidesTab role={user?.role} /> : null}
      {tab === "contact" ? <ContactTab role={user?.role} /> : null}
      {tab === "whatsnew" ? <WhatsNewTab navigate={navigate} /> : null}
    </div>
  );
};

/* ------------------------------------------------------------------ guides */

const GuidesTab: React.FC<{ role: string | undefined }> = ({ role }) => {
  const { t } = useTranslation(["help", "common"]);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement | null>(null);

  // "/" focuses the guide search, matching the app's existing shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "/") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visible = useMemo(() => {
    const guides = visibleGuides(role);
    const q = query.trim().toLowerCase();
    if (!q) return guides;
    return guides.filter((g) => {
      const question = t(`help:guides.${g.id}.q`);
      const answer = t(`help:guides.${g.id}.a`);
      return (
        question.toLowerCase().includes(q) || answer.toLowerCase().includes(q)
      );
    });
  }, [role, query, t]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof visible>();
    for (const group of GUIDE_GROUPS) {
      const items = visible.filter((g) => g.group === group);
      if (items.length) map.set(group, items);
    }
    return map;
  }, [visible]);

  const firstQuestion = useMemo(() => {
    for (const items of grouped.values()) {
      const first = items[0];
      if (first) return first.id;
    }
    return null;
  }, [grouped]);

  const [openId, setOpenId] = useState<string | null>(null);
  const effectiveOpen = openId === null ? firstQuestion : openId;

  if (visible.length === 0 && query.trim()) {
    return (
      <section className={styles.card}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon}>
            <Search size={16} aria-hidden="true" />
          </span>
          <input
            ref={searchRef}
            className={styles.searchInput}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("help:guides.search_placeholder")}
            aria-label={t("help:guides.search_placeholder")}
          />
        </div>
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>
            {t("help:guides.no_match", { query: query.trim() })}
          </p>
          <button
            type="button"
            className={styles.btnNeutral}
            onClick={() => setQuery("")}
          >
            {t("help:guides.clear_search")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} data-testid="help-guides">
      <div className={styles.searchWrap}>
        <span className={styles.searchIcon}>
          <Search size={16} aria-hidden="true" />
        </span>
        <input
          ref={searchRef}
          className={styles.searchInput}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("help:guides.search_placeholder")}
          aria-label={t("help:guides.search_placeholder")}
        />
        <kbd className={styles.searchKbd} aria-hidden="true">
          /
        </kbd>
      </div>

      {[...grouped.entries()].map(([group, items]) => (
        <div key={group}>
          {/* G-81: the group label renders ONCE per group, not per question. */}
          <p className={styles.groupLabel}>
            {t(`help:guides.groups.${group}`)}
          </p>
          {items.map((guide) => {
            const open = effectiveOpen === guide.id;
            return (
              <React.Fragment key={guide.id}>
                <button
                  type="button"
                  className={styles.question}
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? "" : guide.id)}
                >
                  <span>{t(`help:guides.${guide.id}.q`)}</span>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`${styles.chevron} ${
                      open ? styles.chevronOpen : ""
                    }`}
                  />
                </button>
                {open ? (
                  <div className={styles.answer}>
                    {t(`help:guides.${guide.id}.a`)}
                  </div>
                ) : null}
              </React.Fragment>
            );
          })}
        </div>
      ))}
    </section>
  );
};

/* ----------------------------------------------------------------- contact */

const STATUS_PILL: Record<string, string> = {
  open: styles.pill ?? "",
  in_progress: styles.pillTeal ?? "",
  resolved: styles.pillWorst ?? "",
};

const ContactTab: React.FC<{ role: string | undefined }> = ({ role }) => {
  const { t } = useTranslation(["help", "common"]);
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState(topicsForRole(role)[0] ?? "other");
  const [topicOpen, setTopicOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [tickets, setTickets] = useState<SupportTicketSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openTicket, setOpenTicket] = useState<SupportTicketDetail | null>(
    null,
  );

  const loadTickets = useCallback(async (): Promise<void> => {
    try {
      setTickets(await supportService.listTickets());
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    }
  }, [t]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const topics = topicsForRole(role);

  const send = async (): Promise<void> => {
    setFormError(null);
    if (!subject.trim() || !message.trim()) {
      setFormError(t("help:contact.required"));
      return;
    }
    setSending(true);
    try {
      await supportService.createTicket({
        subject: subject.trim(),
        topic,
        message: message.trim(),
      });
      setSubject("");
      setMessage("");
      setOpenTicket(null);
      await loadTickets();
      pushSuccessToast(t("help:contact.sent_toast"));
    } catch (err: unknown) {
      setFormError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setSending(false);
    }
  };

  const openDetail = async (id: string): Promise<void> => {
    if (openTicket?.id === id) {
      setOpenTicket(null);
      return;
    }
    try {
      setOpenTicket(await supportService.getTicket(id));
    } catch {
      setOpenTicket(null);
    }
  };

  return (
    <div className={styles.twoCol} data-testid="help-contact">
      <section className={styles.card}>
        <h2 className={`${styles.cardHead} ${styles.cardHeadSpaced}`}>
          {t("help:contact.title")}
        </h2>

        <label className={styles.formLabel} htmlFor="ticket_subject">
          {t("help:contact.subject")}
        </label>
        <input
          id="ticket_subject"
          className={styles.formInput}
          value={subject}
          maxLength={200}
          onChange={(e) => setSubject(e.target.value)}
        />

        <label className={styles.formLabel} htmlFor="ticket_topic">
          {t("help:contact.topic")}
        </label>
        <div className={styles.topicWrap}>
          <button
            id="ticket_topic"
            type="button"
            className={styles.topicTrigger}
            aria-haspopup="listbox"
            aria-expanded={topicOpen}
            onClick={() => setTopicOpen((o) => !o)}
          >
            <span>{t(`help:contact.topics.${topic}`)}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={topicOpen ? styles.chevronOpen : undefined}
            />
          </button>
          {topicOpen ? (
            <ul
              role="listbox"
              aria-label={t("help:contact.topic")}
              className={styles.topicList}
            >
              {topics.map((code) => (
                <li key={code}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={topic === code}
                    className={`${styles.topicOption} ${
                      topic === code ? styles.topicOptionActive : ""
                    }`}
                    onClick={() => {
                      setTopic(code);
                      setTopicOpen(false);
                    }}
                  >
                    {t(`help:contact.topics.${code}`)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <label className={styles.formLabel} htmlFor="ticket_message">
          {t("help:contact.message")}
        </label>
        <textarea
          id="ticket_message"
          className={styles.formTextarea}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />

        {formError ? (
          <p className={styles.fieldError} role="alert">
            {formError}
          </p>
        ) : null}

        <div className={styles.actionsRow}>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => void send()}
            disabled={sending}
          >
            <Send size={15} aria-hidden="true" />
            {t("help:contact.send")}
          </button>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardHead}>{t("help:contact.tickets_title")}</h2>
        <p className={styles.cardSub}>
          {tickets && tickets.length === 0 ? t("help:contact.none_yet") : ""}
        </p>

        {loadError ? (
          <div className={styles.errorBox} role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              className={styles.btnNeutral}
              onClick={() => void loadTickets()}
            >
              {t("common:actions.retry")}
            </button>
          </div>
        ) : null}

        {tickets === null && !loadError ? (
          <div className={styles.skeletonCard} aria-hidden="true">
            <div className={styles.skeletonLine} />
            <div className={styles.skeletonLine} />
          </div>
        ) : null}

        {!loadError && tickets && tickets.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>
              <MessageSquare size={20} aria-hidden="true" />
            </span>
            <p className={styles.emptyTitle}>{t("help:contact.empty_title")}</p>
            <p>{t("help:contact.empty_body")}</p>
          </div>
        ) : null}

        {tickets && tickets.length > 0 ? (
          <div className={styles.entryList}>
            {tickets.map((ticket) => (
              <React.Fragment key={ticket.id}>
                <button
                  type="button"
                  className={styles.ticketRow}
                  aria-expanded={openTicket?.id === ticket.id}
                  onClick={() => void openDetail(ticket.id)}
                >
                  <span className={styles.ticketMain}>
                    <span className={styles.ticketSubject}>
                      {ticket.subject}
                    </span>
                    <span className={styles.ticketMeta}>
                      {t(`help:contact.topics.${ticket.topic}`)} ·{" "}
                      {formatDate(ticket.created_at)}
                    </span>
                  </span>
                  <span className={STATUS_PILL[ticket.status] ?? styles.pill}>
                    {t(`help:contact.status.${ticket.status}`)}
                  </span>
                </button>
                {openTicket?.id === ticket.id ? (
                  <div className={styles.ticketDetail}>
                    <p>{openTicket.message}</p>
                    {openTicket.reply ? (
                      <div className={styles.replyBox}>
                        <strong>{t("help:contact.reply_from")} </strong>
                        {openTicket.reply}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </React.Fragment>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
};

/* --------------------------------------------------------------- what's new */

const BADGE_PILL: Record<string, string> = {
  new: styles.pillTeal ?? "",
  improved: styles.pill ?? "",
  faster: styles.pill ?? "",
};

const WhatsNewTab: React.FC<{ navigate: (to: string) => void }> = ({
  navigate,
}) => {
  const { t } = useTranslation(["help", "common"]);
  const [entries, setEntries] = useState<ChangelogItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadChangelog = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      setEntries(await supportService.changelog());
    } catch (err: unknown) {
      setError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    }
  }, [t]);

  useEffect(() => {
    void loadChangelog();
  }, [loadChangelog]);

  if (error) {
    return (
      <div className={styles.errorBox} role="alert">
        <span>{error}</span>
        <button
          type="button"
          className={styles.btnNeutral}
          onClick={() => void loadChangelog()}
        >
          {t("common:actions.retry")}
        </button>
      </div>
    );
  }

  if (entries === null) {
    return (
      <div className={styles.skeletonCard} aria-hidden="true">
        <div className={styles.skeletonLine} />
        <div className={styles.skeletonLine} />
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={styles.card}>
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>{t("help:whatsnew.empty_title")}</p>
          <p>{t("help:whatsnew.empty_body")}</p>
        </div>
      </div>
    );
  }

  const hero = entries.find((e) => e.badge === "new") ?? entries[0];
  if (!hero) return null;
  const rest = entries.filter((e) => e.id !== hero.id);

  return (
    <div className={styles.twoCol} data-testid="help-whatsnew">
      <section className={styles.heroCard}>
        <span className={styles.versionPill} dir="ltr">
          {t("help:whatsnew.version_label", { version: hero.version })}
        </span>
        <h2 className={styles.heroTitle}>{t(hero.title_key, hero.version)}</h2>
        <p className={styles.heroBody}>{t(hero.body_key, hero.version)}</p>
        {hero.try_it_route ? (
          <button
            type="button"
            className={styles.btnTeal}
            onClick={() => navigate(hero.try_it_route)}
          >
            <span aria-hidden="true" className={styles.chevron}>
              →
            </span>
            {t("help:whatsnew.try_it")}
          </button>
        ) : null}
      </section>

      <section className={styles.card}>
        <div className={styles.entryList}>
          {rest.map((entry) => (
            <div className={styles.entryRow} key={entry.id}>
              <div className={styles.entryVersion}>
                <p className={styles.entryVer} dir="ltr">
                  {entry.version}
                </p>
                <p className={styles.entryDate}>{formatDate(entry.date)}</p>
              </div>
              <div className={styles.entryMain}>
                <p className={styles.entryTitle}>
                  {t(entry.title_key, entry.version)}
                </p>
                <p className={styles.entryBody}>{t(entry.body_key)}</p>
              </div>
              <span className={BADGE_PILL[entry.badge] ?? styles.pill}>
                {t(`help:whatsnew.badge.${entry.badge}`)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

export default HelpScreen;
