/**
 * Screen 36: Referral Partners List (/partners)
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, Plus, Search, Trash2, X } from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsDetailDrawer,
  ControlsHeaderBand,
  ControlsKpiStrip,
  ControlsViewSwitcher,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { PartnerApiError, partnersService } from "./partnersService";
import type { CreatePartnerPayload, ReferralPartner } from "./types";
import styles from "./PartnersListScreen.module.css";

export const PartnersListScreen: React.FC = () => {
  const { t } = useTranslation(["partners", "common"]);
  const user = useAuthStore((state) => state.user);
  const isOwner = user?.role === "owner";
  const canManage = user?.role === "owner" || user?.role === "manager";

  const [partners, setPartners] = useState<ReferralPartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("all");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [drawerPartner, setDrawerPartner] = useState<ReferralPartner | null>(
    null,
  );
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [formData, setFormData] = useState<CreatePartnerPayload>({
    name: "",
    organisation: "",
    phone: "",
    email: "",
    is_active: true,
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [partnerToDelete, setPartnerToDelete] =
    useState<ReferralPartner | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const addModalRef = useRef<HTMLDivElement>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);

  useModalContract(showAddModal, () => setShowAddModal(false), addModalRef);
  useModalContract(
    Boolean(partnerToDelete),
    () => setPartnerToDelete(null),
    deleteModalRef,
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const fetchPartners = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await partnersService.getPartners();
      setPartners(data);
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setError(messageForError(err, t));
      } else {
        setError(t("partners:errors.load_partners"));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPartners();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError(t("partners:errors.name_required"));
      return;
    }

    try {
      setFormSubmitting(true);
      setFormError(null);
      const payload: CreatePartnerPayload = {
        name: formData.name.trim(),
        organisation: formData.organisation?.trim() || null,
        phone: formData.phone?.trim() || null,
        email: formData.email?.trim() || null,
        is_active: formData.is_active ?? true,
      };

      await partnersService.createPartner(payload);
      setShowAddModal(false);
      setFormData({
        name: "",
        organisation: "",
        phone: "",
        email: "",
        is_active: true,
      });
      pushSuccessToast(t("partners:list.toast_created"));
      await fetchPartners();
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setFormError(messageForError(err, t));
      } else {
        setFormError(t("partners:errors.create_partner"));
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleDeletePartner = async () => {
    if (!partnerToDelete) return;

    try {
      setDeleteSubmitting(true);
      setDeleteError(null);
      await partnersService.deletePartner(partnerToDelete.id);
      setPartnerToDelete(null);
      pushSuccessToast(t("partners:list.toast_deleted"));
      await fetchPartners();
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        if (err.code === "partner_has_ledger_entries") {
          setDeleteError(t("partners:errors.delete_partner_ledger"));
        } else {
          setDeleteError(messageForError(err, t));
        }
      } else {
        setDeleteError(t("partners:errors.delete_partner"));
      }
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const filteredPartners = useMemo(() => {
    return partners.filter((p) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.organisation && p.organisation.toLowerCase().includes(q)) ||
        (p.phone && p.phone.toLowerCase().includes(q)) ||
        (p.email && p.email.toLowerCase().includes(q));

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && p.is_active) ||
        (statusFilter === "inactive" && !p.is_active);

      return matchesSearch && matchesStatus;
    });
  }, [partners, searchQuery, statusFilter]);

  const kpiItems: KpiItem[] = useMemo(() => {
    const activeCount = partners.filter((p) => p.is_active).length;
    const inactiveCount = partners.filter((p) => !p.is_active).length;
    return [
      {
        key: "total",
        label: t("partners:list.total_partners"),
        value: partners.length,
      },
      {
        key: "active",
        label: t("partners:list.active_referrals"),
        value: activeCount,
        tone: "success",
      },
      {
        key: "inactive",
        label: t("partners:list.inactive_paused"),
        value: inactiveCount,
        tone: inactiveCount > 0 ? "warning" : "default",
      },
    ];
  }, [partners, t]);

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("partners:list.title")}
        subtitle={t("partners:list.subtitle")}
        summary={t("partners:list.showing_partners", {
          count: filteredPartners.length,
        })}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setShowAddModal(true);
              }}
              className={styles.primaryBtn}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t("partners:list.add_partner")}</span>
            </button>
          ) : undefined
        }
      />

      <ControlsKpiStrip items={kpiItems} />

      {error && (
        <div role="alert" className={styles.errorCard}>
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchPartners()}
            className={styles.neutralBtn}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("partners:list.search_placeholder")}
            aria-label={t("partners:list.search_placeholder")}
            className={styles.searchInput}
          />
        </div>

        <div className={styles.toolbarRight}>
          <select
            value={statusFilter}
            aria-label={t("common:labels.status")}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "inactive")
            }
            className={styles.selectInput}
          >
            <option value="all">{t("common:labels.all")}</option>
            <option value="active">{t("common:status.active")}</option>
            <option value="inactive">{t("common:status.inactive")}</option>
          </select>
          <ControlsViewSwitcher
            view={viewMode}
            onChange={setViewMode}
            tableLabel={t("partners:list.view_table")}
            cardsLabel={t("partners:list.view_cards")}
            ariaLabel={t("partners:list.view_switcher_aria")}
          />
        </div>
      </div>

      <div className={styles.tableCard}>
        {loading ? (
          <div className={styles.stateBox}>{t("partners:list.loading")}</div>
        ) : filteredPartners.length === 0 ? (
          <div className={styles.stateBox}>{t("partners:list.empty")}</div>
        ) : viewMode === "cards" ? (
          <div className={styles.cardsGrid}>
            {filteredPartners.map((partner) => {
              const initials = partner.name
                .split(" ")
                .filter(Boolean)
                .map((w) => w.charAt(0).toUpperCase())
                .slice(0, 2)
                .join("");
              return (
                <article
                  key={partner.id}
                  className={styles.partnerCard}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a,button")) return;
                    drawerTriggerRef.current = e.currentTarget;
                    setDrawerPartner(partner);
                  }}
                >
                  <div className={styles.identityRow}>
                    <span className={styles.avatarTile}>{initials || "P"}</span>
                    <div>
                      <Link
                        to={`/partners/${partner.id}`}
                        className={styles.partnerLink}
                      >
                        {partner.name}
                      </Link>
                      {partner.email && (
                        <div className={styles.emailText} dir="ltr">
                          {partner.email}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {partner.organisation && (
                      <span className={styles.orgChip}>
                        {partner.organisation}
                      </span>
                    )}
                    <span
                      className={[
                        styles.statusPill,
                        partner.is_active
                          ? styles.statusActive
                          : styles.statusInactive,
                      ].join(" ")}
                    >
                      <span className={styles.statusDot} aria-hidden="true" />
                      <span>
                        {partner.is_active
                          ? t("common:status.active")
                          : t("common:status.inactive")}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Link
                      to={`/partners/${partner.id}`}
                      className={styles.neutralBtn}
                    >
                      {t("partners:list.view_details")}
                    </Link>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setPartnerToDelete(partner);
                        }}
                        className={styles.dangerOutlineBtn}
                        aria-label={t("partners:list.delete_aria", {
                          name: partner.name,
                        })}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead className={styles.thead}>
                <tr>
                  <th className={styles.th}>{t("common:labels.name")}</th>
                  <th className={styles.th}>
                    {t("partners:list.table_organisation")}
                  </th>
                  <th className={styles.th}>
                    {t("partners:list.table_contact")}
                  </th>
                  <th className={styles.th}>{t("common:labels.status")}</th>
                  <th className={`${styles.th} ${styles.thEnd}`}>
                    {t("common:labels.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredPartners.map((partner) => {
                  const initials = partner.name
                    .split(" ")
                    .filter(Boolean)
                    .map((w) => w.charAt(0).toUpperCase())
                    .slice(0, 2)
                    .join("");

                  return (
                    <tr
                      key={partner.id}
                      className={styles.tbodyRow}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a,button"))
                          return;
                        drawerTriggerRef.current = e.currentTarget;
                        setDrawerPartner(partner);
                      }}
                    >
                      <td className={styles.td}>
                        <div className={styles.identityRow}>
                          <span className={styles.avatarTile}>
                            {initials || "P"}
                          </span>
                          <div>
                            <Link
                              to={`/partners/${partner.id}`}
                              className={styles.partnerLink}
                            >
                              {partner.name}
                            </Link>
                            {partner.email && (
                              <div className={styles.emailText} dir="ltr">
                                {partner.email}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className={styles.td}>
                        {partner.organisation ? (
                          <span className={styles.orgChip}>
                            {partner.organisation}
                          </span>
                        ) : (
                          <span className={styles.mutedNotRecorded}>
                            {t("partners:list.not_recorded")}
                          </span>
                        )}
                      </td>

                      <td className={styles.td}>
                        {partner.phone ? (
                          <bdi dir="ltr">{partner.phone}</bdi>
                        ) : (
                          <span className={styles.mutedNotRecorded}>
                            {t("partners:list.not_recorded")}
                          </span>
                        )}
                      </td>

                      <td className={styles.td}>
                        <span
                          className={[
                            styles.statusPill,
                            partner.is_active
                              ? styles.statusActive
                              : styles.statusInactive,
                          ].join(" ")}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {partner.is_active
                              ? t("common:status.active")
                              : t("common:status.inactive")}
                          </span>
                        </span>
                      </td>

                      <td className={`${styles.td} ${styles.tdEnd}`}>
                        <div className="inline-flex items-center gap-2">
                          <Link
                            to={`/partners/${partner.id}`}
                            className={styles.neutralBtn}
                          >
                            <span>{t("partners:list.view_details")}</span>
                            <ArrowRight
                              className="w-3.5 h-3.5 rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </Link>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setPartnerToDelete(partner);
                              }}
                              className={styles.dangerOutlineBtn}
                              title={t("partners:list.delete_title")}
                              aria-label={t("partners:list.delete_aria", {
                                name: partner.name,
                              })}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Partner Detail Drawer */}
      <ControlsDetailDrawer
        isOpen={Boolean(drawerPartner)}
        onClose={() => setDrawerPartner(null)}
        title={drawerPartner ? drawerPartner.name : ""}
        subtitle={drawerPartner?.organisation ?? undefined}
        closeAriaLabel={t("common:actions.close")}
        triggerRef={drawerTriggerRef}
        footer={
          drawerPartner && (
            <Link
              to={`/partners/${drawerPartner.id}`}
              className={styles.primaryBtn}
            >
              <span>{t("partners:list.open_full_detail")}</span>
              <ArrowRight
                className="w-3.5 h-3.5 rtl:rotate-180"
                aria-hidden="true"
              />
            </Link>
          )
        }
      >
        {drawerPartner && (
          <div className={styles.drawerFacts}>
            <div>
              <p className={styles.drawerLabel}>
                {t("partners:list.table_contact")}
              </p>
              <p className={styles.drawerValue} dir="ltr">
                {drawerPartner.phone || t("partners:list.not_recorded")}
              </p>
            </div>
            <div>
              <p className={styles.drawerLabel}>{t("common:labels.email")}</p>
              <p className={styles.drawerValue} dir="ltr">
                {drawerPartner.email || t("partners:list.not_recorded")}
              </p>
            </div>
            <div>
              <p className={styles.drawerLabel}>{t("common:labels.status")}</p>
              <p className={styles.drawerValue}>
                {drawerPartner.is_active
                  ? t("common:status.active")
                  : t("common:status.inactive")}
              </p>
            </div>
          </div>
        )}
      </ControlsDetailDrawer>

      {/* Add Partner Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-partner-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
        >
          <div ref={addModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h2 id="add-partner-title" className={styles.modalTitle}>
                {t("partners:list.add_title")}
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label={t("common:actions.close")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div role="alert" className={styles.inlineError}>
                {formError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleCreatePartner(e)}
              className={styles.formStack}
            >
              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:modal.name_label")}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t("partners:list.name_placeholder")}
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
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
                  placeholder={t("partners:list.organisation_placeholder")}
                  value={formData.organisation || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, organisation: e.target.value })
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
                  placeholder={t("partners:list.phone_placeholder")}
                  value={formData.phone || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, phone: e.target.value })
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
                  placeholder={t("partners:list.email_placeholder")}
                  value={formData.email || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  className={styles.formInput}
                />
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className={styles.primaryBtn}
                >
                  {formSubmitting
                    ? t("partners:list.creating")
                    : t("partners:list.create")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Partner Confirm Modal (destructive — never closes on backdrop click) */}
      {partnerToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-partner-title"
          className={styles.modalBackdrop}
        >
          <div ref={deleteModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h2 id="delete-partner-title" className={styles.modalTitle}>
                {t("partners:delete.title")}
              </h2>
              <button
                type="button"
                onClick={() => setPartnerToDelete(null)}
                aria-label={t("common:actions.close")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="m-0 text-sm">
              {t("partners:delete.confirm", { name: partnerToDelete.name })}
            </p>

            {deleteError && (
              <div role="alert" className={styles.inlineError}>
                <strong>{t("partners:list.integrity_blocker")}</strong>
                <div>{deleteError}</div>
              </div>
            )}

            <div className={styles.modalFooter}>
              <button
                type="button"
                onClick={() => setPartnerToDelete(null)}
                className={styles.neutralBtn}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="button"
                disabled={deleteSubmitting}
                onClick={() => void handleDeletePartner()}
                className={styles.dangerBtn}
              >
                {deleteSubmitting
                  ? t("partners:list.deleting")
                  : t("partners:list.confirm_delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default PartnersListScreen;
