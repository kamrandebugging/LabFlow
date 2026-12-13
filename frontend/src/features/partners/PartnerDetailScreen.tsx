/**
 * Screen 37: Referral Partner Detail (/partners/:id)
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Pencil, Sliders, X } from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { formatMoney, formatPercent, statusLabel } from "../../lib/format";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsConfirmModal,
  ControlsHeaderBand,
  ControlsKpiStrip,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { PartnerApiError, partnersService } from "./partnersService";
import type {
  PartnerDashboardData,
  ReferralPartner,
  RevenueShareRule,
  UpdatePartnerPayload,
} from "./types";
import styles from "./PartnerDetailScreen.module.css";

export const PartnerDetailScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["partners", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((state) => state.user);
  const canEdit = user?.role === "owner" || user?.role === "manager";

  const [partner, setPartner] = useState<ReferralPartner | null>(null);
  const [dashboard, setDashboard] = useState<PartnerDashboardData | null>(null);
  const [rules, setRules] = useState<RevenueShareRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState<UpdatePartnerPayload>({});
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [togglingStatus, setTogglingStatus] = useState(false);
  const [confirmDeactivateOpen, setConfirmDeactivateOpen] = useState(false);

  const editModalRef = useRef<HTMLDivElement>(null);
  useModalContract(showEditModal, () => setShowEditModal(false), editModalRef);

  const fetchPartnerData = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      setError(null);
      const [partnerRes, dashboardRes, rulesRes] = await Promise.all([
        partnersService.getPartner(id),
        partnersService.getPartnerDashboard(id),
        partnersService.getPartnerRules(id),
      ]);
      setPartner(partnerRes);
      setDashboard(dashboardRes);
      setRules(rulesRes);
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setError(messageForError(err, t));
      } else {
        setError(t("partners:errors.load_partner"));
      }
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    void fetchPartnerData();
  }, [fetchPartnerData]);

  const handleOpenEdit = () => {
    if (!partner) return;
    setEditForm({
      name: partner.name,
      organisation: partner.organisation || "",
      phone: partner.phone || "",
      email: partner.email || "",
      is_active: partner.is_active,
    });
    setEditError(null);
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !partner) return;
    if (!editForm.name?.trim()) {
      setEditError(t("partners:errors.name_required"));
      return;
    }

    try {
      setEditSubmitting(true);
      setEditError(null);
      const updated = await partnersService.updatePartner(id, {
        name: editForm.name.trim(),
        organisation: editForm.organisation?.trim() || null,
        phone: editForm.phone?.trim() || null,
        email: editForm.email?.trim() || null,
        is_active: editForm.is_active,
      });
      setPartner(updated);
      setShowEditModal(false);
      pushSuccessToast(t("partners:detail.toast_updated"));
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setEditError(messageForError(err, t));
      } else {
        setEditError(t("partners:errors.update_partner"));
      }
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleToggleActive = async () => {
    if (!id || !partner || togglingStatus) return;
    try {
      setTogglingStatus(true);
      const updated = await partnersService.updatePartner(id, {
        is_active: !partner.is_active,
      });
      setPartner(updated);
      setConfirmDeactivateOpen(false);
      pushSuccessToast(
        updated.is_active
          ? t("partners:detail.toast_activated")
          : t("partners:detail.toast_deactivated"),
      );
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setError(messageForError(err, t));
      } else {
        setError(t("partners:errors.toggle_status"));
      }
    } finally {
      setTogglingStatus(false);
    }
  };

  const kpiItems: KpiItem[] = useMemo(() => {
    if (!dashboard) return [];
    return [
      {
        key: "earned",
        label: t("partners:detail.earned_ytd"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.ytd_earned, lang)}
          </span>
        ),
      },
      {
        key: "settled",
        label: t("partners:detail.settled_ytd"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.ytd_settled, lang)}
          </span>
        ),
        tone: "success",
      },
      {
        key: "pending",
        label: t("partners:detail.pending"),
        value: (
          <span className={styles.moneyMono}>
            {formatMoney(dashboard.pending_total, lang)}
          </span>
        ),
        tone: "warning",
      },
    ];
  }, [dashboard, lang, t]);

  if (loading) {
    return (
      <div className={styles.stateBox}>{t("partners:detail.loading")}</div>
    );
  }

  if (error || !partner) {
    return (
      <div className={styles.page}>
        <div role="alert" className={styles.errorCard}>
          {error || t("partners:detail.not_found")}
        </div>
        <Link to="/partners" className={styles.neutralBtn}>
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          <span>{t("partners:list.title")}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        backLink={
          <Link to="/partners" className={styles.backLink}>
            <ArrowLeft
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("partners:list.title")}</span>
          </Link>
        }
        title={partner.name}
        subtitle={partner.organisation || undefined}
        summary={
          partner.is_active
            ? t("common:status.active")
            : t("common:status.inactive")
        }
        actions={
          canEdit ? (
            <>
              <button
                type="button"
                onClick={handleOpenEdit}
                className={styles.neutralBtn}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t("common:actions.edit")}</span>
              </button>
              <button
                type="button"
                disabled={togglingStatus}
                onClick={() => {
                  if (partner.is_active) {
                    setConfirmDeactivateOpen(true);
                  } else {
                    void handleToggleActive();
                  }
                }}
                className={
                  partner.is_active
                    ? styles.dangerOutlineBtn
                    : styles.primaryBtn
                }
              >
                {partner.is_active
                  ? t("partners:detail.deactivate")
                  : t("partners:detail.activate")}
              </button>
            </>
          ) : undefined
        }
      />

      <section className={styles.card}>
        <div className={styles.profileGrid}>
          <div>
            <p className={styles.factLabel}>
              {t("partners:list.table_organisation")}
            </p>
            <p className={styles.factValue}>
              {partner.organisation || (
                <span className={styles.mutedNotRecorded}>
                  {t("partners:list.not_recorded")}
                </span>
              )}
            </p>
          </div>
          <div>
            <p className={styles.factLabel}>{t("common:labels.phone")}</p>
            <p className={styles.factValue} dir="ltr">
              {partner.phone || (
                <span className={styles.mutedNotRecorded}>
                  {t("partners:list.not_recorded")}
                </span>
              )}
            </p>
          </div>
          <div>
            <p className={styles.factLabel}>{t("common:labels.email")}</p>
            <p className={styles.factValue} dir="ltr">
              {partner.email || (
                <span className={styles.mutedNotRecorded}>
                  {t("partners:list.not_recorded")}
                </span>
              )}
            </p>
          </div>
        </div>
      </section>

      {dashboard && (
        <>
          <ControlsKpiStrip items={kpiItems} />

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              {t("partners:shared.recent_settlements")}
            </h2>
            {dashboard.last_6_settlements.length === 0 ? (
              <p className={styles.cardSubtitle}>
                {t("partners:detail.no_settlements")}
              </p>
            ) : (
              <div className={styles.tableBox}>
                <table className={styles.table}>
                  <thead className={styles.thead}>
                    <tr>
                      <th className={styles.th}>
                        {t("partners:shared.period")}
                      </th>
                      <th className={styles.th}>{t("common:labels.status")}</th>
                      <th className={`${styles.th} ${styles.thEnd}`}>
                        {t("partners:detail.settled_amount")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.last_6_settlements.map((s) => (
                      <tr key={s.id} className={styles.tbodyRow}>
                        <td className={styles.td}>
                          <bdi dir="ltr">{s.period}</bdi>
                        </td>
                        <td className={styles.td}>
                          <span className={styles.statusPill}>
                            {statusLabel(
                              "settlement",
                              s.status.toLowerCase(),
                              (key) => t(`common:${key}`),
                            )}
                          </span>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                        >
                          <bdi dir="ltr">{formatMoney(s.total, lang)}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>
              {t("partners:detail.rules_title")}
            </h2>
            <p className={styles.cardSubtitle}>
              {t("partners:detail.rules_subtitle")}
            </p>
          </div>
          <span className={styles.chip}>
            {t("partners:detail.rules_active", { count: rules.length })}
          </span>
        </div>

        {rules.length === 0 ? (
          <div className={styles.stateBox}>
            <Sliders className="w-6 h-6 mx-auto mb-1" aria-hidden="true" />
            <p className="m-0 font-semibold">
              {t("partners:detail.no_rules_title")}
            </p>
            <p className="m-0 text-xs">{t("partners:detail.no_rules_hint")}</p>
          </div>
        ) : (
          <div className={styles.tableBox}>
            <table className={styles.table}>
              <thead className={styles.thead}>
                <tr>
                  <th className={styles.th}>{t("partners:detail.category")}</th>
                  <th className={styles.th}>
                    {t("partners:detail.commission")}
                  </th>
                  <th className={styles.th}>
                    {t("partners:detail.effective_from")}
                  </th>
                  <th className={styles.th}>
                    {t("partners:detail.effective_to")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className={styles.tbodyRow}>
                    <td className={styles.td}>
                      {rule.test_category ||
                        t("partners:detail.all_categories")}
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">{formatPercent(rule.percent)}</bdi>
                    </td>
                    <td className={styles.td}>
                      <bdi dir="ltr">{rule.effective_from}</bdi>
                    </td>
                    <td className={styles.td}>
                      {rule.effective_to ? (
                        <bdi dir="ltr">{rule.effective_to}</bdi>
                      ) : (
                        t("partners:detail.ongoing")
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className={styles.linksGrid}>
        <Link to={`/partners/${id}/rules`} className={styles.navCard}>
          <div>
            <strong>{t("partners:detail.configure_rules")}</strong>
            <div className={styles.cardSubtitle}>
              {t("partners:detail.configure_rules_desc")}
            </div>
          </div>
          <span className={styles.chip}>
            {t("partners:detail.upcoming_38")}
          </span>
        </Link>

        <Link to={`/settlements?partner_id=${id}`} className={styles.navCard}>
          <div>
            <strong>{t("partners:detail.settlement_history")}</strong>
            <div className={styles.cardSubtitle}>
              {t("partners:detail.settlement_history_desc")}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={styles.chip}>
              {t("partners:detail.upcoming_41")}
            </span>
            <ArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </div>
        </Link>
      </div>

      {showEditModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-partner-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowEditModal(false);
          }}
        >
          <div ref={editModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h2 id="edit-partner-title" className={styles.modalTitle}>
                {t("partners:modal.edit_title")}
              </h2>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                aria-label={t("common:actions.close")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {editError && (
              <div role="alert" className={styles.errorCard}>
                {editError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSaveEdit(e)}
              className={styles.formStack}
            >
              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:modal.name_label")}
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name || ""}
                  onChange={(e) =>
                    setEditForm({ ...editForm, name: e.target.value })
                  }
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:modal.org_label")}
                </label>
                <input
                  type="text"
                  value={editForm.organisation || ""}
                  onChange={(e) =>
                    setEditForm({ ...editForm, organisation: e.target.value })
                  }
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:modal.phone_label")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editForm.phone || ""}
                  onChange={(e) =>
                    setEditForm({ ...editForm, phone: e.target.value })
                  }
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:modal.email_label")}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={editForm.email || ""}
                  onChange={(e) =>
                    setEditForm({ ...editForm, email: e.target.value })
                  }
                  className={styles.formInput}
                />
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className={styles.primaryBtn}
                >
                  {editSubmitting
                    ? t("partners:modal.saving")
                    : t("partners:modal.save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ControlsConfirmModal
        isOpen={confirmDeactivateOpen}
        title={t("partners:detail.deactivate")}
        body={t("partners:detail.confirm_deactivate", { name: partner.name })}
        confirmLabel={t("partners:detail.deactivate")}
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={togglingStatus}
        onConfirm={() => void handleToggleActive()}
        onCancel={() => setConfirmDeactivateOpen(false)}
      />
    </div>
  );
};
export default PartnerDetailScreen;
