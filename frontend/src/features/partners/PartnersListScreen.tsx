/**
 * Referral Partners (locked Veyla design, Prompt 2 Phase 3).
 *
 * Fixes D5 (empty shell → honest 4-step guide + 3 actions). Cards view is
 * default with real referrals_this_month, total_share_earned_pkr, and
 * share_percent from backend; clicking a card opens the detail drawer.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Search,
  Table2,
  X,
} from "lucide-react";

import { useAuthStore } from "../auth/authStore";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { formatDate, formatMoney } from "../../lib/format";
import { initialsFrom } from "../../lib/initials";
import { partnerRef } from "../../lib/refs";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { partnersService } from "./partnersService";
import type { ReferralPartner, ShareLedgerEntry } from "./types";
import { businessTodayIso } from "../billing/dayCloseDefaults";
import styles from "./PartnersListScreen.module.css";

type StatusFilter = "all" | "active" | "paused";
type ViewMode = "cards" | "table";
const TABLE_COL_COUNT = 7;

export function PartnersListScreen(): ReactElement {
  const { t } = useTranslation(["partners", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [partners, setPartners] = useState<ReferralPartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [drawerPartner, setDrawerPartner] = useState<ReferralPartner | null>(
    null,
  );
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<ReferralPartner | null>(
    null,
  );
  const [deactivatingPartner, setDeactivatingPartner] =
    useState<ReferralPartner | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const addBtnRef = useRef<HTMLButtonElement | null>(null);

  const loadPartners = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const list = await partnersService.getPartners();
      setPartners(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.generic"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadPartners();
  }, [loadPartners]);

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

  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-partner-menu]")) setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  const counts = useMemo(() => {
    const active = partners.filter((p) => p.is_active).length;
    const paused = partners.filter((p) => !p.is_active).length;
    const totalRefs = partners.reduce(
      (sum, p) => sum + (p.referrals_this_month ?? 0),
      0,
    );
    return { total: partners.length, active, paused, totalRefs };
  }, [partners]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return partners.filter((p) => {
      if (statusFilter === "active" && !p.is_active) return false;
      if (statusFilter === "paused" && p.is_active) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.organisation ?? "").toLowerCase().includes(q) ||
        (p.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [partners, statusFilter, search]);

  const handleToggleActive = async (p: ReferralPartner): Promise<void> => {
    try {
      const updated = await partnersService.updatePartner(p.id, {
        is_active: !p.is_active,
      });
      setPartners((prev) =>
        prev.map((row) =>
          row.id === updated.id ? { ...row, ...updated } : row,
        ),
      );
      pushSuccessToast(
        updated.is_active
          ? t("partners:list.toast_resumed")
          : t("partners:list.toast_paused"),
      );
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    }
  };

  const handleDeactivate = async (): Promise<void> => {
    if (!deactivatingPartner) return;
    setConfirmBusy(true);
    try {
      await partnersService.deletePartner(deactivatingPartner.id);
      setPartners((prev) =>
        prev.filter((row) => row.id !== deactivatingPartner.id),
      );
      setDeactivatingPartner(null);
      pushSuccessToast(t("partners:list.toast_deactivated"));
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.compactHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t("partners:list.title")}</h1>
          <p className={styles.pageSubtitle}>{t("partners:list.subtitle")}</p>
        </div>

        {isOwner && (
          <button
            ref={addBtnRef}
            type="button"
            className={styles.primaryBtn}
            onClick={() => setIsAddOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            <span>{t("partners:list.add_partner")}</span>
          </button>
        )}
      </header>

      <section className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("partners:list.kpi_total")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.total}</bdi>
          </span>
          {counts.total === 0 && (
            <span className={styles.kpiHint}>
              {t("partners:list.zero_hint")}
            </span>
          )}
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("partners:list.kpi_active")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.active}</bdi>
          </span>
          {counts.active === 0 && (
            <span className={styles.kpiHint}>
              {t("partners:list.zero_hint")}
            </span>
          )}
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("partners:list.kpi_paused")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{counts.paused}</bdi>
          </span>
          {counts.paused === 0 && (
            <span className={styles.kpiHint}>
              {counts.total === 0
                ? t("partners:list.zero_hint")
                : t("partners:list.none_paused")}
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.neutralBtn}
            onClick={() => void loadPartners()}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      {loading && partners.length === 0 ? (
        <div className={styles.cardsGrid} aria-busy="true">
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
        </div>
      ) : partners.length === 0 ? (
        <section className={styles.emptyGuideCard}>
          <h2 className={styles.emptyTitle}>
            {t("partners:list.empty_title")}
          </h2>
          <p className={styles.emptySub}>{t("partners:list.empty_explain")}</p>
          <ol className={styles.stepsList}>
            <li>{t("partners:list.step_1")}</li>
            <li>{t("partners:list.step_2")}</li>
            <li>{t("partners:list.step_3")}</li>
            <li>{t("partners:list.step_4")}</li>
          </ol>
          <div className={styles.actionsRow}>
            {isOwner && (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => setIsAddOpen(true)}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t("partners:list.add_partner")}</span>
              </button>
            )}
            <Link to="/partners/ledger" className={styles.neutralBtn}>
              {t("partners:list.view_ledger")}
            </Link>
            <Link to="/settlements" className={styles.neutralBtn}>
              {t("partners:list.view_settlements")}
            </Link>
          </div>
        </section>
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.searchWrap}>
              <span className={styles.searchIcon}>
                <Search size={15} aria-hidden="true" />
              </span>
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("partners:list.search_placeholder")}
                aria-label={t("partners:list.search_placeholder")}
                className={styles.searchInput}
              />
            </div>

            <div className={styles.toolbarRight}>
              <select
                aria-label={t("partners:list.filter_status_aria")}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as StatusFilter)
                }
                className={styles.filterSelect}
              >
                <option value="all">
                  {t("partners:list.filter_all", { count: counts.total })}
                </option>
                <option value="active">
                  {t("partners:list.filter_active", { count: counts.active })}
                </option>
                <option value="paused">
                  {t("partners:list.filter_paused", { count: counts.paused })}
                </option>
              </select>

              <div
                className={styles.viewSeg}
                role="group"
                aria-label={t("partners:list.view_aria")}
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "cards"}
                  className={`${styles.viewBtn} ${
                    viewMode === "cards" ? styles.viewBtnActive : ""
                  }`}
                  onClick={() => setViewMode("cards")}
                >
                  <LayoutGrid size={14} aria-hidden="true" />
                  <span>{t("partners:list.view_cards")}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "table"}
                  className={`${styles.viewBtn} ${
                    viewMode === "table" ? styles.viewBtnActive : ""
                  }`}
                  onClick={() => setViewMode("table")}
                >
                  <Table2 size={14} aria-hidden="true" />
                  <span>{t("partners:list.view_table")}</span>
                </button>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <section className={styles.emptyGuideCard}>
              <p className={styles.emptySub}>
                {t("partners:list.empty_filtered")}
              </p>
              <button
                type="button"
                className={styles.neutralBtn}
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
              >
                {t("partners:list.clear_filters")}
              </button>
            </section>
          ) : viewMode === "cards" ? (
            <div className={styles.cardsGrid}>
              {filtered.map((p) => {
                const refs = p.referrals_this_month ?? 0;
                const pct =
                  counts.totalRefs > 0
                    ? Math.min(100, Math.round((refs / counts.totalRefs) * 100))
                    : 0;
                return (
                  <article
                    key={p.id}
                    className={styles.partnerCard}
                    onClick={() => setDrawerPartner(p)}
                  >
                    <div className={styles.cardTop}>
                      <div className={styles.avatar} aria-hidden="true">
                        {initialsFrom(p.name)}
                      </div>

                      {isOwner && (
                        <div
                          className={styles.menuWrap}
                          data-partner-menu
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className={styles.menuBtn}
                            aria-label={`${p.name} ${t("common:labels.actions")}`}
                            aria-expanded={openMenuId === p.id}
                            onClick={() =>
                              setOpenMenuId((cur) =>
                                cur === p.id ? null : p.id,
                              )
                            }
                          >
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>
                          {openMenuId === p.id && (
                            <div className={styles.menuDropdown} role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className={styles.menuItem}
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setEditingPartner(p);
                                }}
                              >
                                {t("common:actions.edit")}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className={styles.menuItem}
                                onClick={() => {
                                  setOpenMenuId(null);
                                  void handleToggleActive(p);
                                }}
                              >
                                {p.is_active
                                  ? t("partners:list.pause")
                                  : t("partners:list.resume")}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className={`${styles.menuItem} ${styles.menuItemDanger}`}
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setDeactivatingPartner(p);
                                }}
                              >
                                {t("partners:list.deactivate")}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <h2 className={styles.partnerName}>{p.name}</h2>
                      {p.organisation && (
                        <p className={styles.partnerMeta}>{p.organisation}</p>
                      )}
                      {p.phone && (
                        <p className={styles.partnerMeta}>
                          <bdi dir="ltr">{p.phone}</bdi>
                        </p>
                      )}
                    </div>

                    <div className={styles.chipsRow}>
                      <span className={styles.shareChip}>
                        {p.share_percent !== null &&
                        p.share_percent !== undefined ? (
                          <bdi dir="ltr">{`${p.share_percent}%`}</bdi>
                        ) : (
                          t("partners:list.no_rule")
                        )}
                      </span>
                      <span
                        className={`${styles.statusPill} ${
                          p.is_active
                            ? styles.statusActive
                            : styles.statusPaused
                        }`}
                      >
                        <span className={styles.statusDot} aria-hidden="true" />
                        <span>
                          {p.is_active
                            ? t("partners:list.status_active")
                            : t("partners:list.status_paused")}
                        </span>
                      </span>
                    </div>

                    <div className={styles.cardFooter}>
                      <div className={styles.statRow}>
                        <span>{t("partners:list.referrals_month")}</span>
                        <span className={styles.statValue}>
                          <bdi dir="ltr">{refs}</bdi>
                        </span>
                      </div>
                      <div className={styles.statTrack} aria-hidden="true">
                        <div
                          className={styles.statFill}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      {/* G-24: state the bar's scale so a lone referral never
                          reads as a full month. */}
                      <p className={styles.statScale}>
                        <bdi dir="ltr">
                          {t("partners:list.referrals_scale", {
                            refs,
                            total: counts.totalRefs,
                          })}
                        </bdi>
                      </p>
                      <div className={styles.statRow}>
                        <span>{t("partners:list.earned_all_time")}</span>
                        <span className={styles.statValue}>
                          <bdi dir="ltr" className={styles.moneyMono}>
                            {formatMoney(p.total_share_earned_pkr ?? "0.00")}
                          </bdi>
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className={styles.tableCard}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("partners:list.col_partner")}</th>
                    <th scope="col">{t("partners:list.col_organisation")}</th>
                    <th scope="col">{t("partners:list.col_share")}</th>
                    <th scope="col">{t("partners:list.col_referrals")}</th>
                    <th scope="col">{t("partners:list.col_earned")}</th>
                    <th scope="col">{t("common:labels.status")}</th>
                    <th scope="col">{t("common:labels.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={TABLE_COL_COUNT}>
                        {t("partners:list.empty_filtered")}
                      </td>
                    </tr>
                  ) : (
                    filtered.map((p) => (
                      <tr
                        key={p.id}
                        className={styles.tableRow}
                        onClick={() => setDrawerPartner(p)}
                      >
                        <td>{p.name}</td>
                        <td>{p.organisation || "—"}</td>
                        <td>
                          {p.share_percent !== null &&
                          p.share_percent !== undefined ? (
                            <bdi dir="ltr">{`${p.share_percent}%`}</bdi>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <bdi dir="ltr">{p.referrals_this_month ?? 0}</bdi>
                        </td>
                        <td>
                          <bdi dir="ltr" className={styles.moneyMono}>
                            {formatMoney(p.total_share_earned_pkr ?? "0.00")}
                          </bdi>
                        </td>
                        <td>
                          <span
                            className={`${styles.statusPill} ${
                              p.is_active
                                ? styles.statusActive
                                : styles.statusPaused
                            }`}
                          >
                            {p.is_active
                              ? t("partners:list.status_active")
                              : t("partners:list.status_paused")}
                          </span>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <Link
                            to={`/partners/${p.id}`}
                            className={styles.neutralBtn}
                          >
                            {t("common:actions.view")}
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {drawerPartner && (
        <PartnerDetailDrawer
          partner={drawerPartner}
          isOwner={isOwner}
          onClose={() => setDrawerPartner(null)}
          onEdit={() => {
            setDrawerPartner(null);
            setEditingPartner(drawerPartner);
          }}
          onToggleActive={() => void handleToggleActive(drawerPartner)}
          onDeactivate={() => {
            setDrawerPartner(null);
            setDeactivatingPartner(drawerPartner);
          }}
        />
      )}

      {(isAddOpen || editingPartner) && (
        <PartnerFormModal
          partner={editingPartner}
          onClose={() => {
            setIsAddOpen(false);
            setEditingPartner(null);
          }}
          triggerRef={editingPartner ? undefined : addBtnRef}
          onSaved={(saved, created) => {
            setIsAddOpen(false);
            setEditingPartner(null);
            setPartners((prev) =>
              created
                ? [...prev, saved]
                : prev.map((row) =>
                    row.id === saved.id ? { ...row, ...saved } : row,
                  ),
            );
            pushSuccessToast(
              created
                ? t("partners:list.toast_created")
                : t("partners:list.toast_updated"),
            );
          }}
        />
      )}

      {deactivatingPartner && (
        <ControlsConfirmModal
          isOpen={true}
          closeAriaLabel={t("common:actions.close")}
          title={t("partners:list.deactivate")}
          body={t("partners:list.confirm_deactivate", {
            name: deactivatingPartner.name,
          })}
          confirmLabel={t("common:actions.confirm")}
          cancelLabel={t("common:actions.cancel")}
          busy={confirmBusy}
          onCancel={() => setDeactivatingPartner(null)}
          onConfirm={() => void handleDeactivate()}
        />
      )}
    </div>
  );
}

function PartnerDetailDrawer({
  partner,
  isOwner,
  onClose,
  onEdit,
  onToggleActive,
  onDeactivate,
}: {
  partner: ReferralPartner;
  isOwner: boolean;
  onClose: () => void;
  onEdit: () => void;
  onToggleActive: () => void;
  onDeactivate: () => void;
}): ReactElement {
  const { t } = useTranslation(["partners", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef);

  const [ledger, setLedger] = useState<ShareLedgerEntry[] | null>(null);
  const [ledgerError, setLedgerError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLedger(null);
    setLedgerError(false);
    partnersService
      .getShareLedger({ partner_id: partner.id, limit: 5 })
      .then((res) => {
        if (alive) setLedger(res.results);
      })
      .catch(() => {
        if (alive) {
          setLedger([]);
          setLedgerError(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [partner.id]);

  const refsMonth = partner.referrals_this_month ?? 0;
  const refsAll = partner.referrals_all_time ?? 0;
  const rule = partner.active_rule ?? null;
  // Drawer never renders past a dead band (G-17): actions live inside it.
  return (
    <div
      className={styles.drawerBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={partner.name}
        className={styles.drawerPanel}
      >
        <div className={styles.modalHeader}>
          <div className={styles.drawerIdentity}>
            <div className={styles.avatar} aria-hidden="true">
              {initialsFrom(partner.name)}
            </div>
            <div>
              <h2 className={styles.partnerName}>{partner.name}</h2>
              {partner.organisation && (
                <p className={styles.partnerMeta}>{partner.organisation}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.chipsRow}>
          <span className={styles.shareChip}>
            {partner.share_percent !== null &&
            partner.share_percent !== undefined ? (
              <bdi dir="ltr">{`${partner.share_percent}%`}</bdi>
            ) : (
              t("partners:list.no_rule")
            )}
          </span>
          <span
            className={`${styles.statusPill} ${
              partner.is_active ? styles.statusActive : styles.statusPaused
            }`}
          >
            {partner.is_active
              ? t("partners:list.status_active")
              : t("partners:list.status_paused")}
          </span>
        </div>

        {/* G-19: labelled identity facts. */}
        <dl className={styles.factGrid}>
          <div>
            <dt>{t("partners:list.added_on")}</dt>
            <dd>
              <bdi dir="ltr">{formatDate(partner.created_at)}</bdi>
            </dd>
          </div>
          <div>
            <dt>{t("partners:list.phone_label")}</dt>
            <dd>
              {partner.phone ? (
                <bdi dir="ltr">{partner.phone}</bdi>
              ) : (
                t("common:empty.not_recorded")
              )}
            </dd>
          </div>
          <div>
            <dt>{t("partners:list.rule_label")}</dt>
            <dd>
              {rule ? (
                <bdi dir="ltr">
                  {`${rule.percent}% · ${t(`partners:list.rule_scope_${rule.scope}`)} · ${t("partners:list.rule_since")} ${formatDate(rule.effective_from)}`}
                </bdi>
              ) : (
                t("partners:list.no_rule")
              )}
            </dd>
          </div>
        </dl>

        {/* G-19: referrals with timeframe + all-time earned. */}
        <dl className={styles.factGrid}>
          <div>
            <dt>{t("partners:list.referrals_month")}</dt>
            <dd>
              <bdi dir="ltr">{refsMonth}</bdi>
            </dd>
          </div>
          <div>
            <dt>{t("partners:list.referrals_all")}</dt>
            <dd>
              <bdi dir="ltr">{refsAll}</bdi>
            </dd>
          </div>
          <div>
            <dt>{t("partners:list.earned_all_time")}</dt>
            <dd>
              <bdi dir="ltr" className={styles.moneyMono}>
                {formatMoney(partner.total_share_earned_pkr ?? "0.00")}
              </bdi>
            </dd>
          </div>
        </dl>

        {/* G-19: timeline with real dates + actors where they exist. */}
        <div>
          <h3 className={styles.drawerSectionTitle}>
            {t("partners:list.timeline")}
          </h3>
          <ol className={styles.timeline}>
            <li className={styles.timelineDone}>
              <span className={styles.timelineDot} aria-hidden="true" />
              <div>
                <p>{t("partners:list.tl_added")}</p>
                <p className={styles.partnerMeta}>
                  <bdi dir="ltr">{formatDate(partner.created_at)}</bdi>
                </p>
              </div>
            </li>
            <li
              className={
                partner.first_referral_at
                  ? styles.timelineDone
                  : styles.timelinePending
              }
            >
              <span className={styles.timelineDot} aria-hidden="true" />
              <div>
                <p>{t("partners:list.tl_first_referral")}</p>
                <p className={styles.partnerMeta}>
                  {partner.first_referral_at ? (
                    <bdi dir="ltr">{formatDate(partner.first_referral_at)}</bdi>
                  ) : (
                    t("common:empty.not_yet")
                  )}
                </p>
              </div>
            </li>
            <li
              className={
                partner.last_payment_at
                  ? styles.timelineDone
                  : styles.timelinePending
              }
            >
              <span className={styles.timelineDot} aria-hidden="true" />
              <div>
                <p>{t("partners:list.tl_last_payment")}</p>
                <p className={styles.partnerMeta}>
                  {partner.last_payment_at ? (
                    <bdi dir="ltr">{formatDate(partner.last_payment_at)}</bdi>
                  ) : (
                    t("common:empty.not_yet")
                  )}
                </p>
              </div>
            </li>
          </ol>
        </div>

        {/* G-19: ledger rows carry full identity — date, reference, status. */}
        <div>
          <h3 className={styles.drawerSectionTitle}>
            {t("partners:list.recent_ledger")}
          </h3>
          {ledger === null ? (
            <div className={styles.skeletonLine} aria-hidden="true" />
          ) : ledgerError ? (
            <p className={styles.partnerMeta}>{t("common:errors.load")}</p>
          ) : ledger.length === 0 ? (
            <p className={styles.partnerMeta}>
              {t("partners:list.ledger_empty")}{" "}
              {t("partners:list.ledger_empty_hint")}
            </p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t("partners:list.col_date")}</th>
                  <th>{t("partners:list.col_reference")}</th>
                  <th className={styles.thEnd}>
                    {t("partners:list.col_amount")}
                  </th>
                  <th>{t("partners:list.col_status")}</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <bdi dir="ltr">{formatDate(row.created_at)}</bdi>
                    </td>
                    <td>
                      <bdi dir="ltr">{`PAY-${row.payment_id.slice(0, 8)}`}</bdi>
                    </td>
                    <td className={styles.tdEnd}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(row.amount)}
                      </bdi>
                    </td>
                    <td>
                      {row.settlement ? (
                        <bdi dir="ltr">
                          {`${t(`common:status.settlement.${row.settlement.status.toLowerCase()}`)} · ${row.settlement.period}`}
                        </bdi>
                      ) : (
                        t("partners:list.unsettled")
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* G-19: one clean action stack with a clear hierarchy. */}
        <div className={styles.drawerActions}>
          <Link
            to={`/partners/${partnerRef(partner)}`}
            className={styles.primaryBtn}
          >
            {t("partners:list.open_full_detail")}
          </Link>
          <div className={styles.actionsRow}>
            <Link
              to={`/partners/${partnerRef(partner)}/dashboard`}
              className={styles.neutralBtn}
            >
              {t("partners:list.view_dashboard")}
            </Link>
            <Link
              to={`/partners/${partnerRef(partner)}/rules`}
              className={styles.neutralBtn}
            >
              {t("partners:list.view_rules")}
            </Link>
            <Link
              to={`/partners/ledger?partner_id=${partner.id}`}
              className={styles.neutralBtn}
            >
              {t("partners:list.view_ledger")}
            </Link>
          </div>
          {isOwner && (
            <div className={styles.actionsRow}>
              <button
                type="button"
                className={styles.neutralBtn}
                onClick={onEdit}
              >
                {t("common:actions.edit")} {t("partners:list.partner_word")}
              </button>
              <button
                type="button"
                className={styles.neutralBtn}
                onClick={onToggleActive}
              >
                {partner.is_active
                  ? t("partners:list.pause")
                  : t("partners:list.resume")}
              </button>
              {partner.is_active && (
                <button
                  type="button"
                  className={styles.dangerBtn}
                  onClick={onDeactivate}
                >
                  {t("partners:list.deactivate")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PartnerFormModal({
  partner,
  onClose,
  onSaved,
  triggerRef,
}: {
  partner: ReferralPartner | null;
  onClose: () => void;
  onSaved: (partner: ReferralPartner, created: boolean) => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const { t } = useTranslation(["partners", "common"]);
  const isEdit = partner !== null;
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef, triggerRef);

  const [name, setName] = useState(partner?.name ?? "");
  const [organisation, setOrganisation] = useState(partner?.organisation ?? "");
  const [phone, setPhone] = useState(partner?.phone ?? "");
  const [email, setEmail] = useState(partner?.email ?? "");
  const [sharePct, setSharePct] = useState(partner?.share_percent ?? "");
  const [isActive, setIsActive] = useState(partner?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError(t("common:errors.validation"));
      return;
    }
    const trimmedShare = sharePct.trim();
    if (!isEdit && trimmedShare !== "") {
      const pct = Number(trimmedShare);
      if (Number.isNaN(pct) || pct <= 0 || pct > 100) {
        setError(t("partners:list.share_pct_error"));
        return;
      }
    }
    setSaving(true);
    try {
      if (isEdit && partner) {
        const updated = await partnersService.updatePartner(partner.id, {
          name: name.trim(),
          organisation: organisation.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          is_active: isActive,
        });
        onSaved(updated, false);
      } else {
        const created = await partnersService.createPartner({
          name: name.trim(),
          organisation: organisation.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          is_active: isActive,
        });
        if (trimmedShare !== "") {
          await partnersService.createPartnerRule(created.id, {
            percent: String(Number(trimmedShare)),
            effective_from: businessTodayIso(),
          });
          created.share_percent = String(Number(trimmedShare));
        }
        onSaved(created, true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.generic"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          isEdit
            ? t("partners:list.modal_edit_title")
            : t("partners:list.modal_add_title")
        }
        className={styles.modalPanel}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.partnerName}>
            {isEdit
              ? t("partners:list.modal_edit_title")
              : t("partners:list.modal_add_title")}
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={styles.formStack}>
          <div>
            <label htmlFor="partner-name" className={styles.fieldLabel}>
              {t("common:labels.name")}
            </label>
            <input
              id="partner-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={styles.fieldInput}
            />
          </div>
          <div>
            <label htmlFor="partner-org" className={styles.fieldLabel}>
              {t("partners:list.col_organisation")}
            </label>
            <input
              id="partner-org"
              type="text"
              value={organisation}
              onChange={(e) => setOrganisation(e.target.value)}
              className={styles.fieldInput}
            />
          </div>
          <div>
            <label htmlFor="partner-phone" className={styles.fieldLabel}>
              {t("common:labels.phone")}
            </label>
            <input
              id="partner-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={styles.fieldInput}
            />
          </div>
          <div>
            <label htmlFor="partner-email" className={styles.fieldLabel}>
              {t("common:labels.email")}
            </label>
            <input
              id="partner-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={styles.fieldInput}
            />
          </div>
          {!isEdit && (
            <div>
              <label htmlFor="partner-share-pct" className={styles.fieldLabel}>
                {t("partners:list.share_pct_label")}
              </label>
              <input
                id="partner-share-pct"
                type="number"
                step="0.01"
                min="0.01"
                max="100"
                dir="ltr"
                placeholder="15"
                value={sharePct}
                onChange={(e) => setSharePct(e.target.value)}
                className={styles.fieldInput}
              />
            </div>
          )}
          <label className={styles.checkLabel} style={{ width: "fit-content" }}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>{t("partners:list.status_active")}</span>
          </label>

          {error && (
            <div className={styles.errorBox} role="alert">
              {error}
            </div>
          )}

          <div className={styles.modalActions}>
            <button
              type="button"
              className={styles.neutralBtn}
              onClick={onClose}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className={styles.primaryBtn}
            >
              {saving ? t("common:actions.saving") : t("common:actions.save")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
export default PartnersListScreen;
