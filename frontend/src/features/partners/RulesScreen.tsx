import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Clock,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Power,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { catalogService } from "../catalog/catalogService";
import { settingsService } from "../settings/settingsService";
import type { Branch } from "../settings/types";
import { messageForError } from "../../lib/errors";
import { formatDate, formatPercent } from "../../lib/format";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { PartnerApiError, partnersService } from "./partnersService";
import type {
  CreateRulePayload,
  ReferralPartner,
  RevenueShareRule,
  UpdateRulePayload,
} from "./types";
import styles from "./RulesScreen.module.css";

export const RulesScreen: React.FC = () => {
  const { t } = useTranslation(["partners", "common"]);
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [partner, setPartner] = useState<ReferralPartner | null>(null);
  const [rules, setRules] = useState<RevenueShareRule[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [editingRule, setEditingRule] = useState<RevenueShareRule | null>(null);
  const [retireTarget, setRetireTarget] = useState<RevenueShareRule | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const createModalRef = useRef<HTMLDivElement>(null);
  const editModalRef = useRef<HTMLDivElement>(null);
  const modalTriggerRef = useRef<HTMLElement | null>(null);
  const retireTriggerRef = useRef<HTMLElement | null>(null);

  const [createBranchId, setCreateBranchId] = useState<string>("");
  const [createCategory, setCreateCategory] = useState<string>("");
  const [createPercent, setCreatePercent] = useState<string>("");
  const [createEffectiveFrom, setCreateEffectiveFrom] = useState<string>(
    new Date().toISOString().split("T")[0] || "",
  );

  const [editPercent, setEditPercent] = useState<string>("");
  const [editEffectiveFrom, setEditEffectiveFrom] = useState<string>(
    new Date().toISOString().split("T")[0] || "",
  );

  useModalContract(
    isCreateModalOpen,
    () => setIsCreateModalOpen(false),
    createModalRef,
    modalTriggerRef,
  );

  useModalContract(
    editingRule !== null,
    () => setEditingRule(null),
    editModalRef,
    modalTriggerRef,
  );

  const branchMap = useMemo(() => {
    const map = new Map<string, string>();
    branches.forEach((b) => map.set(b.id, b.name));
    return map;
  }, [branches]);

  const fetchData = useCallback(async (): Promise<void> => {
    if (!id) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [partnerData, rulesData, branchesData, testsData] =
        await Promise.all([
          partnersService.getPartner(id),
          partnersService.getPartnerRules(id),
          settingsService.getBranches(false).catch(() => []),
          catalogService.listTests({ isActive: true }).catch(() => []),
        ]);
      setPartner(partnerData);
      setRules(rulesData);
      setBranches(branchesData);
      const uniqueCats = Array.from(
        new Set(
          testsData
            .map((item) => item.category?.trim() ?? "")
            .filter((c): c is string => Boolean(c)),
        ),
      ).sort((a, b) => a.localeCompare(b));
      setCategories(uniqueCats);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof PartnerApiError
          ? messageForError(err, t)
          : t("partners:errors.load_rules"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const group1Rules = useMemo(
    () => rules.filter((r) => r.branch_id && r.test_category),
    [rules],
  );
  const group2Rules = useMemo(
    () => rules.filter((r) => r.branch_id && !r.test_category),
    [rules],
  );
  const group3Rules = useMemo(
    () => rules.filter((r) => !r.branch_id && r.test_category),
    [rules],
  );
  const group4Rules = useMemo(
    () => rules.filter((r) => !r.branch_id && !r.test_category),
    [rules],
  );

  const activeRulesCount = useMemo(
    () => rules.filter((r) => !r.effective_to).length,
    [rules],
  );

  const closedRulesCount = rules.length - activeRulesCount;

  const openCreateModal = (trigger: HTMLElement) => {
    modalTriggerRef.current = trigger;
    setActionError(null);
    setCreateBranchId("");
    setCreateCategory("");
    setCreatePercent("");
    setCreateEffectiveFrom(new Date().toISOString().split("T")[0] || "");
    setIsCreateModalOpen(true);
  };

  const handleCreateRule = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!id) return;
    setActionError(null);
    setIsSubmitting(true);

    try {
      const payload: CreateRulePayload = {
        branch_id: createBranchId.trim() ? createBranchId.trim() : null,
        test_category: createCategory.trim() ? createCategory.trim() : null,
        percent: parseFloat(createPercent).toFixed(2),
        effective_from: createEffectiveFrom,
      };

      await partnersService.createPartnerRule(id, payload);
      setIsCreateModalOpen(false);
      pushSuccessToast(t("partners:rules.toast_created"));
      await fetchData();
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        if (err.code === "rule_overlap") {
          setActionError(
            t("partners:errors.rule_overlap_create", {
              branch: createBranchId
                ? branchMap.get(createBranchId) || createBranchId
                : t("partners:rules.all_branches"),
              category: createCategory || t("partners:rules.all_categories"),
            }),
          );
        } else {
          setActionError(messageForError(err, t));
        }
      } else if (err instanceof Error) {
        setActionError(messageForError(err, t));
      } else {
        setActionError(t("partners:errors.create_rule"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditModal = (rule: RevenueShareRule, trigger: HTMLElement) => {
    modalTriggerRef.current = trigger;
    setActionError(null);
    setEditingRule(rule);
    setEditPercent(rule.percent);
    const today = new Date().toISOString().split("T")[0] || "";
    setEditEffectiveFrom(
      today > rule.effective_from ? today : rule.effective_from,
    );
  };

  const handleUpdateRule = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!editingRule) return;
    setActionError(null);
    setIsSubmitting(true);

    try {
      const payload: UpdateRulePayload = {
        percent: parseFloat(editPercent).toFixed(2),
        effective_from: editEffectiveFrom,
      };

      await partnersService.updatePartnerRule(editingRule.id, payload);
      setEditingRule(null);
      pushSuccessToast(t("partners:rules.toast_updated"));
      await fetchData();
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        if (err.code === "rule_retroactive") {
          setActionError(t("partners:errors.rule_retroactive"));
        } else if (err.code === "rule_overlap") {
          setActionError(t("partners:errors.rule_overlap_update"));
        } else {
          setActionError(messageForError(err, t));
        }
      } else if (err instanceof Error) {
        setActionError(messageForError(err, t));
      } else {
        setActionError(t("partners:errors.update_rule"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCloseRule = async (): Promise<void> => {
    if (!retireTarget) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      const today = new Date().toISOString().split("T")[0] || "";
      await partnersService.updatePartnerRule(retireTarget.id, {
        effective_from:
          today > retireTarget.effective_from
            ? today
            : retireTarget.effective_from,
        percent: retireTarget.percent,
      });
      setRetireTarget(null);
      pushSuccessToast(t("partners:rules.toast_closed"));
      await fetchData();
    } catch {
      pushErrorToast(t("partners:errors.close_rule"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const createPriorityPreview = useMemo(() => {
    if (createBranchId && createCategory) {
      return `${t("partners:rules.group1_title")} ${t("partners:rules.group1_note")}`;
    }
    if (createBranchId) {
      return `${t("partners:rules.group2_title")} ${t("partners:rules.group2_note")}`;
    }
    if (createCategory) {
      return `${t("partners:rules.group3_title")} ${t("partners:rules.group3_note")}`;
    }
    return `${t("partners:rules.group4_title")} ${t("partners:rules.group4_note")}`;
  }, [createBranchId, createCategory, t]);

  const renderRuleRows = (
    groupRules: RevenueShareRule[],
    groupLabel: string,
  ) => {
    if (groupRules.length === 0) return null;

    return groupRules.map((rule) => {
      const isClosed = Boolean(rule.effective_to);
      const branchName = rule.branch_id
        ? branchMap.get(rule.branch_id) || t("partners:rules.unknown_branch")
        : t("partners:rules.all_branches");
      const categoryName =
        rule.test_category || t("partners:rules.all_categories");

      return (
        <tr
          key={rule.id}
          className={`${styles.row} ${isClosed ? styles.rowClosed : ""}`}
          data-testid={`rule-row-${rule.id}`}
        >
          <td className={`${styles.td} ${styles.tdPrimary}`}>
            <div className={styles.branchCell}>
              {rule.branch_id && (
                <MapPin className={styles.pinIcon} aria-hidden="true" />
              )}
              <span>{branchName}</span>
            </div>
          </td>
          <td className={styles.td}>
            {rule.test_category ? (
              <span className={styles.categoryChip}>{categoryName}</span>
            ) : (
              <span className={styles.mutedLabel}>{categoryName}</span>
            )}
          </td>
          <td className={`${styles.td} ${styles.percentText}`}>
            <bdi dir="ltr">{formatPercent(rule.percent)}</bdi>
          </td>
          <td className={styles.td}>
            <span className={styles.specBadge}>{groupLabel}</span>
          </td>
          <td className={styles.td}>
            {isClosed ? (
              <span className={styles.statusClosed}>
                <span className={styles.statusDot} />
                {t("partners:rules.closed")}
              </span>
            ) : (
              <span className={styles.statusActive}>
                <span className={styles.statusDot} />
                {t("common:status.active")}
              </span>
            )}
          </td>
          <td className={`${styles.td} ${styles.validityCol}`}>
            <div>
              {t("partners:rules.from_prefix")}{" "}
              <bdi dir="ltr">{formatDate(rule.effective_from)}</bdi>
            </div>
            <div className={styles.validityTo}>
              {rule.effective_to ? (
                <>
                  {t("partners:rules.to_prefix")}{" "}
                  <bdi dir="ltr">{formatDate(rule.effective_to)}</bdi>
                </>
              ) : (
                t("partners:rules.no_end_date")
              )}
            </div>
          </td>
          <td className={`${styles.td} ${styles.tdEnd}`}>
            {isOwner && !isClosed && (
              <div className={styles.rowActions}>
                <button
                  type="button"
                  onClick={(e) => openEditModal(rule, e.currentTarget)}
                  className={styles.actionPillBtn}
                  title={t("partners:rules.edit_rule_title")}
                  aria-label={t("partners:rules.edit_rule_aria", {
                    id: rule.id,
                  })}
                >
                  <Pencil size={13} aria-hidden="true" />
                  <span>{t("partners:rules.edit_label")}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    retireTriggerRef.current = e.currentTarget;
                    setRetireTarget(rule);
                  }}
                  className={styles.dangerActionPillBtn}
                  title={t("partners:rules.close_rule_title")}
                  aria-label={t("partners:rules.close_rule_aria", {
                    id: rule.id,
                  })}
                >
                  <Power size={13} aria-hidden="true" />
                  <span>{t("partners:rules.close_label")}</span>
                </button>
              </div>
            )}
          </td>
        </tr>
      );
    });
  };

  const renderGroupSection = (
    num: number,
    title: string,
    note: string,
    badge: string,
    groupRules: RevenueShareRule[],
  ) => {
    if (groupRules.length === 0) return null;
    return (
      <>
        <tr className={styles.groupRow}>
          <td colSpan={7} className={styles.groupCell}>
            <div className={styles.groupHeader}>
              <span className={styles.groupNum}>{num}</span>
              <span className={styles.groupTitle}>{title}</span>
              <span className={styles.groupNote}>{note}</span>
            </div>
          </td>
        </tr>
        {renderRuleRows(groupRules, badge)}
      </>
    );
  };

  const partnerSlugOrId = partner?.slug || partner?.id || id || "";

  return (
    <div className={styles.page}>
      <ResultsToastHost />
      <main className={styles.main}>
        <div className={styles.topBar}>
          <div className={styles.breadcrumbs}>
            <Link
              to={partner ? `/partners/${partnerSlugOrId}` : "/partners"}
              className={styles.backLink}
            >
              <ArrowLeft
                size={14}
                className={styles.backIcon}
                aria-hidden="true"
              />
              <span>{t("partners:nav.partner")}</span>
            </Link>
            <span className={styles.crumbSep}>/</span>
            <span className={styles.crumbName}>{partner?.name || "..."}</span>
            <span className={styles.crumbSep}>/</span>
            <span className={styles.crumbCurrent}>
              {t("partners:nav.rules")}
            </span>
          </div>
        </div>

        <header className={styles.flatHeader}>
          <div className={styles.flatHeaderLeft}>
            <h1 className={styles.flatTitle}>
              {partner?.name || t("partners:rules.partner_loading")}
            </h1>
            <p className={styles.flatSubtitle}>
              {t("partners:rules.section_title")} ·{" "}
              {rules.length === 1
                ? t("partners:rules.summary_count_one", {
                    active: activeRulesCount,
                  })
                : t("partners:rules.summary_count", {
                    total: rules.length,
                    active: activeRulesCount,
                  })}
            </p>
          </div>
          <div className={styles.flatHeaderActions}>
            <Link
              to={`/partners/ledger?partner_id=${partner?.id || id || ""}`}
              className={styles.secondaryBtn}
            >
              {t("partners:rules.share_ledger")}
            </Link>
            <Link
              to={`/partners/${partnerSlugOrId}/dashboard`}
              className={styles.secondaryBtn}
            >
              {t("partners:rules.dashboard")}
            </Link>
            {isOwner && (
              <button
                type="button"
                onClick={(e) => openCreateModal(e.currentTarget)}
                className={styles.primaryBtn}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t("partners:rules.new_rule")}</span>
              </button>
            )}
          </div>
        </header>

        {errorMsg && (
          <div className={styles.errorBanner} role="alert">
            <div className={styles.errorLeft}>
              <ShieldAlert size={16} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={fetchData}
              className={styles.retryBtn}
            >
              {t("common:actions.retry")}
            </button>
          </div>
        )}

        {partner && (
          <div className={styles.contextCard}>
            <div className={styles.contextGrid}>
              <div className={styles.contextField}>
                <span className={styles.metaLabel}>
                  {t("partners:rules.status_label")}
                </span>
                <span
                  className={`${styles.contextBadge} ${
                    partner.is_active
                      ? styles.badgeActive
                      : styles.badgeInactive
                  }`}
                >
                  <span className={styles.statusDot} />
                  {partner.is_active
                    ? t("partners:rules.active_partner")
                    : t("partners:rules.inactive_partner")}
                </span>
              </div>

              {partner.organisation && (
                <div className={styles.contextField}>
                  <span className={styles.metaLabel}>
                    {t("partners:rules.org_label")}
                  </span>
                  <span className={styles.metaValue}>
                    {partner.organisation}
                  </span>
                </div>
              )}

              {partner.phone && (
                <div className={styles.contextField}>
                  <span className={styles.metaLabel}>
                    {t("partners:rules.phone_label")}
                  </span>
                  <span className={`${styles.metaValue} ${styles.metaMono}`}>
                    <bdi dir="ltr">{partner.phone}</bdi>
                  </span>
                </div>
              )}

              <div className={styles.contextField}>
                <span className={styles.metaLabel}>
                  <Clock size={13} aria-hidden="true" />{" "}
                  {t("partners:rules.evaluation_label")}
                </span>
                <span className={styles.metaValue}>
                  {t("partners:rules.evaluation_value")}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className={styles.compactStatRow}>
          <span className={styles.compactStatChip}>
            <span className={styles.compactStatLabel}>
              {t("partners:rules.kpi_total")}:
            </span>{" "}
            <strong className={styles.metaMono}>
              <bdi dir="ltr">{rules.length}</bdi>
            </strong>
          </span>
          <span className={styles.compactStatChip}>
            <span className={styles.compactStatLabel}>
              {t("partners:rules.kpi_active")}:
            </span>{" "}
            <strong className={styles.metaMono}>
              <bdi dir="ltr">{activeRulesCount}</bdi>
            </strong>
          </span>
          <span className={styles.compactStatChip}>
            <span className={styles.compactStatLabel}>
              {t("partners:rules.kpi_closed")}:
            </span>{" "}
            <strong className={styles.metaMono}>
              <bdi dir="ltr">{closedRulesCount}</bdi>
            </strong>
          </span>
        </div>

        <div className={styles.cascadeStrip}>
          <div className={styles.cascadeLeft}>
            <Layers className={styles.cascadeIcon} aria-hidden="true" />
            <div>
              <div>
                <strong>{t("partners:rules.cascade_title")}</strong>{" "}
                {t("partners:rules.cascade_plain")}
              </div>
              <div className={styles.cascadeSecondary}>
                {t("partners:rules.specificity_note")} (
                {t("partners:rules.cascade_body")})
              </div>
            </div>
          </div>
        </div>

        <div className={styles.tableCard}>
          {isLoading ? (
            <div
              className={styles.skeletonList}
              aria-label={t("partners:rules.loading")}
            >
              <div className={styles.skeletonRow} />
              <div className={styles.skeletonRow} />
              <span className={styles.loadingState}>
                {t("partners:rules.loading")}
              </span>
            </div>
          ) : rules.length === 0 ? (
            <div className={styles.emptyState}>{t("partners:rules.empty")}</div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr className={styles.theadRow}>
                    <th className={styles.th}>{t("partners:rules.branch")}</th>
                    <th className={styles.th}>
                      {t("partners:rules.category")}
                    </th>
                    <th className={styles.th}>{t("partners:rules.percent")}</th>
                    <th className={styles.th}>
                      {t("partners:rules.specificity")}
                    </th>
                    <th className={styles.th}>{t("common:labels.status")}</th>
                    <th className={styles.th}>
                      {t("partners:rules.validity")}
                    </th>
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("common:labels.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {renderGroupSection(
                    1,
                    t("partners:rules.group1_title"),
                    t("partners:rules.group1_note"),
                    t("partners:rules.group1_badge"),
                    group1Rules,
                  )}
                  {renderGroupSection(
                    2,
                    t("partners:rules.group2_title"),
                    t("partners:rules.group2_note"),
                    t("partners:rules.group2_badge"),
                    group2Rules,
                  )}
                  {renderGroupSection(
                    3,
                    t("partners:rules.group3_title"),
                    t("partners:rules.group3_note"),
                    t("partners:rules.group3_badge"),
                    group3Rules,
                  )}
                  {renderGroupSection(
                    4,
                    t("partners:rules.group4_title"),
                    t("partners:rules.group4_note"),
                    t("partners:rules.group4_badge"),
                    group4Rules,
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div className={styles.tableFooter}>
            <div className={styles.footerCount}>
              {t("partners:rules.total_active", { n: activeRulesCount })}
            </div>
          </div>
        </div>
      </main>

      {isCreateModalOpen && (
        <div
          className={styles.modalBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCreateModalOpen(false);
          }}
        >
          <div
            ref={createModalRef}
            className={styles.modalPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-rule-title"
          >
            <div className={styles.modalHeader}>
              <div>
                <h3 id="create-rule-title" className={styles.modalTitle}>
                  {t("partners:rules.create_title")}
                </h3>
                <p className={styles.modalSubtitle}>
                  {t("partners:rules.create_subtitle_before")}{" "}
                  <bdi dir="ltr">{partner?.name}</bdi>
                  {t("partners:rules.create_subtitle_after")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className={styles.modalCloseBtn}
                aria-label={t("common:actions.close")}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateRule} className={styles.modalBody}>
              {actionError && (
                <div className={styles.formError} role="alert">
                  <ShieldAlert size={16} aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}

              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:rules.branch_optional")}
                </label>
                <select
                  value={createBranchId}
                  onChange={(e) => setCreateBranchId(e.target.value)}
                  className={styles.fieldSelect}
                >
                  <option value="">
                    {t("partners:rules.all_branches_option")}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("partners:rules.category_optional")}
                </label>
                <select
                  value={createCategory}
                  onChange={(e) => setCreateCategory(e.target.value)}
                  className={styles.fieldSelect}
                >
                  <option value="">
                    {t("partners:rules.all_categories_option")}
                  </option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <p className={styles.fieldHint}>
                  {t("partners:rules.scope_hint")}
                </p>
              </div>

              <div className={styles.twoCol}>
                <div>
                  <label className={styles.fieldLabel}>
                    {t("partners:rules.share_percent")}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    value={createPercent}
                    onChange={(e) => setCreatePercent(e.target.value)}
                    placeholder={t("partners:rules.percent_placeholder")}
                    className={`${styles.fieldInput} ${styles.noSpinner} ${styles.metaMono}`}
                  />
                  <p className={styles.fieldHint}>
                    {t("partners:rules.percent_hint")}
                  </p>
                </div>
                <div>
                  <label className={styles.fieldLabel}>
                    {t("partners:rules.effective_from")}
                  </label>
                  <input
                    type="date"
                    lang="en-GB"
                    required
                    value={createEffectiveFrom}
                    onChange={(e) => setCreateEffectiveFrom(e.target.value)}
                    className={`${styles.fieldInput} ${styles.metaMono}`}
                  />
                  <p className={styles.fieldHint}>
                    <bdi dir="ltr">{formatDate(createEffectiveFrom)}</bdi>
                  </p>
                </div>
              </div>

              <div className={styles.specificityPreview}>
                <strong>{t("partners:rules.specificity_preview_label")}</strong>{" "}
                <span>{createPriorityPreview}</span>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className={styles.secondaryBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={styles.primaryBtn}
                >
                  {isSubmitting
                    ? t("partners:rules.creating")
                    : t("partners:rules.save_rule")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingRule && (
        <div
          className={styles.modalBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingRule(null);
          }}
        >
          <div
            ref={editModalRef}
            className={styles.modalPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-rule-title"
          >
            <div className={styles.modalHeader}>
              <div>
                <h3 id="edit-rule-title" className={styles.modalTitle}>
                  {t("partners:rules.update_title")}
                </h3>
                <p className={styles.modalSubtitle}>
                  {t("partners:rules.update_subtitle")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className={styles.modalCloseBtn}
                aria-label={t("common:actions.close")}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleUpdateRule} className={styles.modalBody}>
              {actionError && (
                <div className={styles.formError} role="alert">
                  <ShieldAlert size={16} aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}

              <div className={styles.scopeSummary}>
                <div>
                  <strong>{t("partners:rules.scope")}</strong>{" "}
                  {editingRule.branch_id
                    ? branchMap.get(editingRule.branch_id) ||
                      t("partners:rules.unknown_branch")
                    : t("partners:rules.all_branches")}{" "}
                  ·{" "}
                  {editingRule.test_category ||
                    t("partners:rules.all_categories")}
                </div>
                <div>
                  <strong>{t("partners:rules.current_rate")}</strong>{" "}
                  <bdi dir="ltr">{formatPercent(editingRule.percent)}</bdi> (
                  {t("partners:rules.active_since")}{" "}
                  <bdi dir="ltr">{formatDate(editingRule.effective_from)}</bdi>)
                </div>
              </div>

              <div className={styles.twoCol}>
                <div>
                  <label className={styles.fieldLabel}>
                    {t("partners:rules.new_share_percent")}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    value={editPercent}
                    onChange={(e) => setEditPercent(e.target.value)}
                    className={`${styles.fieldInput} ${styles.noSpinner} ${styles.metaMono}`}
                  />
                </div>
                <div>
                  <label className={styles.fieldLabel}>
                    {t("partners:rules.new_effective_from")}
                  </label>
                  <input
                    type="date"
                    lang="en-GB"
                    required
                    value={editEffectiveFrom}
                    onChange={(e) => setEditEffectiveFrom(e.target.value)}
                    className={`${styles.fieldInput} ${styles.metaMono}`}
                  />
                  <p className={styles.fieldHint}>
                    <bdi dir="ltr">{formatDate(editEffectiveFrom)}</bdi>
                  </p>
                </div>
              </div>

              <div className={styles.warningBox}>
                <strong>{t("partners:rules.immutable_title")}</strong>{" "}
                {t("partners:rules.immutable_body")}
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className={styles.secondaryBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={styles.primaryBtn}
                >
                  {isSubmitting
                    ? t("partners:rules.updating")
                    : t("partners:rules.update_rule")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ControlsConfirmModal
        isOpen={retireTarget !== null}
        title={t("partners:rules.close_rule_title")}
        body={
          retireTarget
            ? t("partners:rules.retire_confirm", {
                percent: retireTarget.percent,
              })
            : ""
        }
        confirmLabel={t("partners:rules.close_rule_title")}
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={isSubmitting}
        onConfirm={handleConfirmCloseRule}
        onCancel={() => setRetireTarget(null)}
        triggerRef={retireTriggerRef}
      />
    </div>
  );
};
