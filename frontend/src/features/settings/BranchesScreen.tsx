import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  FlaskConical,
  History,
  Lock,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { formatDate } from "../../lib/format";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsDetailDrawer,
  ControlsHeaderBand,
  ControlsKpiStrip,
  ControlsTimeline,
  ControlsViewSwitcher,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { settingsService, SettingsApiError } from "./settingsService";
import type {
  Branch,
  BranchOpenWorkDetails,
  CreateBranchPayload,
  PlanLimitDetails,
  UpdateBranchPayload,
} from "./types";
import styles from "./BranchesScreen.module.css";

export const BranchesScreen: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [branches, setBranches] = useState<Branch[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<
    "all" | "open" | "closed" | "collection"
  >("all");
  const [includeClosed, setIncludeClosed] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [drawerBranch, setDrawerBranch] = useState<Branch | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [closingBranch, setClosingBranch] = useState<Branch | null>(null);
  const [closeBlockerDetails, setCloseBlockerDetails] =
    useState<BranchOpenWorkDetails | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [formCode, setFormCode] = useState<string>("");
  const [formName, setFormName] = useState<string>("");
  const [formAddress, setFormAddress] = useState<string>("");
  const [formPhone, setFormPhone] = useState<string>("");
  const [formIsCollection, setFormIsCollection] = useState<boolean>(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const createModalRef = useRef<HTMLDivElement>(null);
  const editModalRef = useRef<HTMLDivElement>(null);
  const closeModalRef = useRef<HTMLDivElement>(null);

  useModalContract(
    isCreateModalOpen,
    () => setIsCreateModalOpen(false),
    createModalRef,
  );
  useModalContract(
    Boolean(editingBranch),
    () => setEditingBranch(null),
    editModalRef,
  );
  useModalContract(
    Boolean(closingBranch),
    () => setClosingBranch(null),
    closeModalRef,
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

  const fetchBranches = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await settingsService.getBranches(
        isOwner ? includeClosed : false,
      );
      setBranches(data);
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsLoading(false);
    }
  }, [includeClosed, isOwner, t]);

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  const metrics = useMemo(() => {
    const total = branches.length;
    const testingLabs = branches.filter((b) => !b.is_collection_centre).length;
    const collectionCentres = branches.filter(
      (b) => b.is_collection_centre,
    ).length;
    const openCount = branches.filter((b) => !b.deleted_at).length;
    const closedCount = branches.filter((b) => !!b.deleted_at).length;

    return { total, testingLabs, collectionCentres, openCount, closedCount };
  }, [branches]);

  const kpiItems: KpiItem[] = useMemo(
    () => [
      {
        key: "total",
        label: t("settings:branches.metric_total"),
        value: metrics.total,
      },
      {
        key: "testing",
        label: t("settings:branches.metric_testing"),
        value: metrics.testingLabs,
        tone: "success",
      },
      {
        key: "collection",
        label: t("settings:branches.metric_collection"),
        value: metrics.collectionCentres,
      },
      {
        key: "closed",
        label: t("settings:branches.status_closed"),
        value: metrics.closedCount,
        tone: metrics.closedCount > 0 ? "warning" : "default",
      },
    ],
    [metrics, t],
  );

  const filteredBranches = useMemo(() => {
    return branches.filter((branch) => {
      if (activeTab === "open" && branch.deleted_at) return false;
      if (activeTab === "closed" && !branch.deleted_at) return false;
      if (activeTab === "collection" && !branch.is_collection_centre)
        return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = branch.name.toLowerCase().includes(q);
        const matchesCode = branch.code.toLowerCase().includes(q);
        const matchesAddress =
          branch.address?.toLowerCase().includes(q) ?? false;
        const matchesPhone = branch.phone?.toLowerCase().includes(q) ?? false;
        if (!matchesName && !matchesCode && !matchesAddress && !matchesPhone) {
          return false;
        }
      }

      return true;
    });
  }, [branches, activeTab, searchQuery]);

  const handleOpenAdd = (): void => {
    setFormCode("");
    setFormName("");
    setFormAddress("");
    setFormPhone("");
    setFormIsCollection(false);
    setActionError(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenEdit = (branch: Branch): void => {
    setEditingBranch(branch);
    setFormCode(branch.code);
    setFormName(branch.name);
    setFormAddress(branch.address || "");
    setFormPhone(branch.phone || "");
    setFormIsCollection(branch.is_collection_centre);
    setActionError(null);
  };

  const handleSubmitAdd = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!formCode.trim() || !formName.trim()) {
      setActionError(t("settings:branches.error_required"));
      return;
    }

    setIsSubmitting(true);
    setActionError(null);

    const payload: CreateBranchPayload = {
      code: formCode.trim().toUpperCase(),
      name: formName.trim(),
      address: formAddress.trim() || null,
      phone: formPhone.trim() || null,
      is_collection_centre: formIsCollection,
    };

    try {
      await settingsService.createBranch(payload);
      setIsCreateModalOpen(false);
      pushSuccessToast(t("settings:branches.toast_created"));
      await fetchBranches();
    } catch (err: unknown) {
      const isSettingsErr =
        err instanceof SettingsApiError ||
        (typeof err === "object" && err !== null && "code" in err);
      const code = isSettingsErr ? (err as { code: string }).code : undefined;
      const details = isSettingsErr
        ? (err as { details?: unknown }).details
        : undefined;

      if (code === "plan_limit_reached") {
        const limitDetails = details as PlanLimitDetails | undefined;
        if (limitDetails?.plan_limit) {
          setActionError(
            t("settings:branches.error_plan_limit", {
              limit: limitDetails.plan_limit,
              current: limitDetails.current_count,
            }),
          );
        } else {
          setActionError(t("settings:branches.error_plan_limit_short"));
        }
      } else if (code === "duplicate_branch_code") {
        setActionError(
          t("settings:branches.error_duplicate_code", {
            code: formCode.toUpperCase(),
          }),
        );
      } else if (code === "invalid_branch_code") {
        setActionError(t("settings:branches.error_invalid_code_add"));
      } else {
        setActionError(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitEdit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!editingBranch) return;

    setIsSubmitting(true);
    setActionError(null);

    const payload: UpdateBranchPayload = {
      name: formName.trim(),
      address: formAddress.trim() || null,
      phone: formPhone.trim() || null,
      is_collection_centre: formIsCollection,
    };

    if (formCode.trim().toUpperCase() !== editingBranch.code) {
      payload.code = formCode.trim().toUpperCase();
    }

    try {
      await settingsService.updateBranch(editingBranch.id, payload);
      setEditingBranch(null);
      pushSuccessToast(t("settings:branches.toast_updated"));
      await fetchBranches();
    } catch (err: unknown) {
      const isSettingsErr =
        err instanceof SettingsApiError ||
        (typeof err === "object" && err !== null && "code" in err);
      const code = isSettingsErr ? (err as { code: string }).code : undefined;

      if (code === "branch_code_immutable") {
        setActionError(t("settings:branches.error_code_immutable"));
      } else if (code === "duplicate_branch_code") {
        setActionError(
          t("settings:branches.error_duplicate_code", {
            code: formCode.toUpperCase(),
          }),
        );
      } else if (code === "invalid_branch_code") {
        setActionError(t("settings:branches.error_invalid_code_edit"));
      } else {
        setActionError(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteClose = async (): Promise<void> => {
    if (!closingBranch) return;

    setIsSubmitting(true);
    setCloseBlockerDetails(null);
    setActionError(null);

    try {
      await settingsService.closeBranch(closingBranch.id);
      setClosingBranch(null);
      pushSuccessToast(t("settings:branches.toast_closed"));
      await fetchBranches();
    } catch (err: unknown) {
      const isSettingsErr =
        err instanceof SettingsApiError ||
        (typeof err === "object" && err !== null && "code" in err);
      const code = isSettingsErr ? (err as { code: string }).code : undefined;
      const details = isSettingsErr
        ? (err as { details?: unknown }).details
        : undefined;

      if (code === "branch_has_open_work") {
        const workDetails = details as BranchOpenWorkDetails | undefined;
        setCloseBlockerDetails(workDetails || {});
        setActionError(t("settings:branches.error_open_work"));
      } else {
        setActionError(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteReopen = async (branchId: string): Promise<void> => {
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await settingsService.reopenBranch(branchId);
      pushSuccessToast(t("settings:branches.toast_reopened"));
      await fetchBranches();
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("settings:branches.title")}
        subtitle={t("settings:branches.subtitle")}
        summary={t("settings:branches.summary_line", {
          total: metrics.total,
          open: metrics.openCount,
          closed: metrics.closedCount,
        })}
        actions={
          isOwner ? (
            <button
              type="button"
              onClick={handleOpenAdd}
              className={styles.primaryBtn}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t("settings:branches.add")}</span>
            </button>
          ) : undefined
        }
      />

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <div>
            <strong>{t("settings:branches.load_error_title")}</strong>
            <div>{errorMsg}</div>
          </div>
          <button
            type="button"
            onClick={() => void fetchBranches()}
            className={styles.neutralBtn}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      <ControlsKpiStrip items={kpiItems} />

      <div className={styles.toolbar}>
        <div className={styles.tabsGroup}>
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`${styles.tabBtn} ${activeTab === "all" ? styles.tabBtnActive : ""}`}
          >
            {t("settings:branches.tab_all", { n: metrics.total })}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("open")}
            className={`${styles.tabBtn} ${activeTab === "open" ? styles.tabBtnActive : ""}`}
          >
            {t("settings:branches.tab_open", { n: metrics.openCount })}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("closed")}
            className={`${styles.tabBtn} ${activeTab === "closed" ? styles.tabBtnActive : ""}`}
          >
            {t("settings:branches.tab_closed", { n: metrics.closedCount })}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("collection")}
            className={`${styles.tabBtn} ${activeTab === "collection" ? styles.tabBtnActive : ""}`}
          >
            {t("settings:branches.tab_collection", {
              n: metrics.collectionCentres,
            })}
          </button>
        </div>

        <div className={styles.toolbarRight}>
          <div className={styles.searchWrap}>
            <Search className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("settings:branches.search_placeholder")}
              aria-label={t("settings:branches.search_placeholder")}
              className={styles.searchInput}
            />
          </div>

          {isOwner && (
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={includeClosed}
                onChange={(e) => setIncludeClosed(e.target.checked)}
              />
              <span>{t("settings:branches.include_closed")}</span>
            </label>
          )}

          <ControlsViewSwitcher
            view={viewMode}
            onChange={setViewMode}
            tableLabel={t("settings:staff.view_table")}
            cardsLabel={t("settings:staff.view_cards")}
            ariaLabel={t("settings:staff.view_switcher_aria")}
          />
        </div>
      </div>

      {isLoading && (
        <div className={styles.skeletonGrid}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={styles.skeletonCard} />
          ))}
        </div>
      )}

      {!isLoading && filteredBranches.length === 0 && (
        <div className={styles.emptyState}>
          <Store className="w-8 h-8" aria-hidden="true" />
          <h3 className={styles.cardTitle}>
            {t("settings:branches.empty_title")}
          </h3>
          <p className={styles.drawerLabel}>
            {searchQuery ? (
              <Trans
                i18nKey="settings:branches.empty_search"
                values={{ query: searchQuery }}
                components={{ bdi: <bdi dir="ltr" /> }}
              />
            ) : (
              t("settings:branches.empty_none")
            )}
          </p>
          {isOwner && !searchQuery && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className={styles.primaryBtn}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t("settings:branches.add_first")}</span>
            </button>
          )}
        </div>
      )}

      {!isLoading && filteredBranches.length > 0 && viewMode === "table" && (
        <div className={styles.tableCard}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead className={styles.thead}>
                <tr>
                  <th className={styles.th}>
                    {t("settings:branches.code_label_add")}
                  </th>
                  <th className={styles.th}>{t("common:labels.name")}</th>
                  <th className={styles.th}>
                    {t("settings:branches.col_type")}
                  </th>
                  <th className={styles.th}>{t("common:labels.status")}</th>
                  {isOwner && (
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("common:labels.actions")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredBranches.map((branch) => {
                  const isClosed = !!branch.deleted_at;
                  return (
                    <tr
                      key={branch.id}
                      className={styles.tbodyRow}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button")) return;
                        drawerTriggerRef.current = e.currentTarget;
                        setDrawerBranch(branch);
                      }}
                    >
                      <td className={styles.td}>
                        <span className={styles.codeChip}>
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          <bdi dir="ltr">{branch.code}</bdi>
                        </span>
                      </td>
                      <td className={styles.td}>
                        <strong>
                          <bdi dir="ltr">{branch.name}</bdi>
                        </strong>
                        <div className={styles.cardMetaItem}>
                          {branch.address ? (
                            <bdi dir="ltr">{branch.address}</bdi>
                          ) : (
                            t("settings:branches.no_address")
                          )}
                        </div>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={[
                            styles.typeChip,
                            branch.is_collection_centre
                              ? styles.typeChipCollection
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          {branch.is_collection_centre
                            ? t("settings:branches.badge_collection")
                            : t("settings:branches.badge_testing")}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={[
                            styles.statusPill,
                            isClosed ? styles.statusClosed : styles.statusOpen,
                          ].join(" ")}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {isClosed
                              ? t("settings:branches.status_closed")
                              : t("settings:branches.status_open")}
                          </span>
                        </span>
                      </td>
                      {isOwner && (
                        <td className={`${styles.td} ${styles.tdEnd}`}>
                          <div className="inline-flex items-center gap-2">
                            {isClosed ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleExecuteReopen(branch.id)
                                }
                                disabled={isSubmitting}
                                className={styles.neutralBtn}
                              >
                                {t("settings:branches.reopen")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setClosingBranch(branch);
                                  setCloseBlockerDetails(null);
                                  setActionError(null);
                                }}
                                disabled={isSubmitting}
                                className={styles.dangerOutlineBtn}
                              >
                                {t("settings:branches.close")}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(branch)}
                              className={styles.neutralBtn}
                            >
                              {t("settings:branches.edit")}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!isLoading && filteredBranches.length > 0 && viewMode === "cards" && (
        <div className={styles.cardsGrid}>
          {filteredBranches.map((branch) => {
            const isClosed = !!branch.deleted_at;
            return (
              <div
                key={branch.id}
                className={[
                  styles.branchCard,
                  isClosed ? styles.branchCardClosed : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button")) return;
                  drawerTriggerRef.current = e.currentTarget;
                  setDrawerBranch(branch);
                }}
              >
                <div className={styles.cardTop}>
                  <div>
                    <h3 className={styles.cardTitle}>
                      <bdi dir="ltr">{branch.name}</bdi>
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className={styles.codeChip}>
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        <bdi dir="ltr">{branch.code}</bdi>
                      </span>
                      <span
                        className={[
                          styles.typeChip,
                          branch.is_collection_centre
                            ? styles.typeChipCollection
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {branch.is_collection_centre
                          ? t("settings:branches.badge_collection")
                          : t("settings:branches.badge_testing")}
                      </span>
                    </div>
                  </div>
                  <span
                    className={[
                      styles.statusPill,
                      isClosed ? styles.statusClosed : styles.statusOpen,
                    ].join(" ")}
                  >
                    <span className={styles.statusDot} aria-hidden="true" />
                    <span>
                      {isClosed
                        ? t("settings:branches.status_closed")
                        : t("settings:branches.status_open")}
                    </span>
                  </span>
                </div>

                <div className={styles.cardMetaList}>
                  <div className={styles.cardMetaItem}>
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {branch.address ? (
                        <bdi dir="ltr">{branch.address}</bdi>
                      ) : (
                        t("settings:branches.no_address")
                      )}
                    </span>
                  </div>
                  {branch.phone && (
                    <div className={styles.cardMetaItem}>
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span dir="ltr">{branch.phone}</span>
                    </div>
                  )}
                  <div className={styles.cardMetaItem}>
                    {branch.result_entry_enabled ? (
                      <>
                        <CheckCircle2
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        <span>{t("settings:branches.result_entry_on")}</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t("settings:branches.result_entry_off")}</span>
                      </>
                    )}
                  </div>
                  <div className={styles.cardMetaItem}>
                    {branch.is_collection_centre ? (
                      <>
                        <ArrowLeftRight
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        <span>{t("settings:branches.routes_specimens")}</span>
                      </>
                    ) : (
                      <>
                        <FlaskConical
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        <span>{t("settings:branches.full_bench")}</span>
                      </>
                    )}
                  </div>
                  {isClosed && branch.deleted_at && (
                    <div className={styles.cardMetaItem}>
                      <History className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        <Trans
                          i18nKey="settings:branches.closed_on"
                          values={{ date: formatDate(branch.deleted_at) }}
                          components={{ bdi: <bdi dir="ltr" /> }}
                        />
                      </span>
                    </div>
                  )}
                </div>

                {isOwner && (
                  <div className={styles.cardFooter}>
                    {isClosed ? (
                      <button
                        type="button"
                        onClick={() => void handleExecuteReopen(branch.id)}
                        disabled={isSubmitting}
                        className={styles.neutralBtn}
                      >
                        {t("settings:branches.reopen")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setClosingBranch(branch);
                          setCloseBlockerDetails(null);
                          setActionError(null);
                        }}
                        disabled={isSubmitting}
                        className={styles.dangerOutlineBtn}
                      >
                        {t("settings:branches.close")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(branch)}
                      className={styles.neutralBtn}
                    >
                      {t("settings:branches.edit")}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className={styles.policyBox}>
        <div className={styles.policyIcon}>
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h4 className={styles.cardTitle}>
            {t("settings:branches.policy_title")}
          </h4>
          <p className={styles.cardMetaItem}>
            <Trans
              i18nKey="settings:branches.policy_body"
              components={{ code: <code /> }}
            />
          </p>
        </div>
      </div>

      {/* Branch Detail Drawer */}
      <ControlsDetailDrawer
        isOpen={Boolean(drawerBranch)}
        onClose={() => setDrawerBranch(null)}
        title={drawerBranch ? <bdi dir="ltr">{drawerBranch.name}</bdi> : ""}
        subtitle={drawerBranch ? <bdi dir="ltr">{drawerBranch.code}</bdi> : ""}
        closeAriaLabel={t("common:actions.close")}
        triggerRef={drawerTriggerRef}
        footer={
          drawerBranch &&
          isOwner && (
            <>
              <button
                type="button"
                onClick={() => {
                  const b = drawerBranch;
                  setDrawerBranch(null);
                  handleOpenEdit(b);
                }}
                className={styles.neutralBtn}
              >
                {t("settings:branches.edit")}
              </button>
              {drawerBranch.deleted_at ? (
                <button
                  type="button"
                  onClick={() => {
                    const b = drawerBranch;
                    setDrawerBranch(null);
                    void handleExecuteReopen(b.id);
                  }}
                  className={styles.primaryBtn}
                >
                  {t("settings:branches.reopen")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const b = drawerBranch;
                    setDrawerBranch(null);
                    setClosingBranch(b);
                    setCloseBlockerDetails(null);
                    setActionError(null);
                  }}
                  className={styles.dangerOutlineBtn}
                >
                  {t("settings:branches.close")}
                </button>
              )}
            </>
          )
        }
      >
        {drawerBranch && (
          <>
            <div className={styles.drawerFacts}>
              <div>
                <p className={styles.drawerLabel}>
                  {t("settings:branches.col_type")}
                </p>
                <p className={styles.drawerValue}>
                  {drawerBranch.is_collection_centre
                    ? t("settings:branches.badge_collection")
                    : t("settings:branches.badge_testing")}
                </p>
              </div>
              <div>
                <p className={styles.drawerLabel}>
                  {t("common:labels.status")}
                </p>
                <p className={styles.drawerValue}>
                  {drawerBranch.deleted_at
                    ? t("settings:branches.status_closed")
                    : t("settings:branches.status_open")}
                </p>
              </div>
              <div>
                <p className={styles.drawerLabel}>
                  {t("settings:branches.address_label")}
                </p>
                <p className={styles.drawerValue}>
                  {drawerBranch.address || t("settings:branches.no_address")}
                </p>
              </div>
              <div>
                <p className={styles.drawerLabel}>
                  {t("settings:branches.phone_label")}
                </p>
                <p className={styles.drawerValue} dir="ltr">
                  {drawerBranch.phone || t("settings:branches.not_recorded")}
                </p>
              </div>
            </div>
            <ControlsTimeline
              steps={[
                {
                  key: "created",
                  label: t("settings:branches.step_opened"),
                  done: !drawerBranch.deleted_at,
                },
                {
                  key: "closed",
                  label: t("settings:branches.status_closed"),
                  timestamp: drawerBranch.deleted_at
                    ? formatDate(drawerBranch.deleted_at)
                    : null,
                  done: Boolean(drawerBranch.deleted_at),
                },
              ]}
              pendingLabel={t("settings:branches.status_open")}
            />
          </>
        )}
      </ControlsDetailDrawer>

      {/* Modal: Add Branch */}
      {isCreateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-branch-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsCreateModalOpen(false);
          }}
        >
          <div ref={createModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h3 id="add-branch-title" className={styles.modalTitle}>
                {t("settings:branches.modal_add_title")}
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label={t("common:actions.close")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {actionError && (
              <div role="alert" className={styles.inlineError}>
                {actionError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmitAdd(e)}
              className={styles.formStack}
            >
              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.code_label_add")}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  maxLength={3}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                  placeholder={t("settings:branches.code_placeholder")}
                  className={styles.formInput}
                />
                <p className={styles.cardMetaItem}>
                  {t("settings:branches.code_help")}
                </p>
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.name_label")}
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder={t("settings:branches.name_placeholder")}
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.address_label")}
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder={t("settings:branches.address_placeholder")}
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.phone_label")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder={t("settings:branches.phone_placeholder")}
                  className={styles.formInput}
                />
              </div>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={formIsCollection}
                  onChange={(e) => setFormIsCollection(e.target.checked)}
                />
                <span>{t("settings:branches.is_collection")}</span>
              </label>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  disabled={isSubmitting}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={styles.primaryBtn}
                >
                  {isSubmitting
                    ? t("common:actions.saving")
                    : t("settings:branches.create")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Branch */}
      {editingBranch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-branch-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingBranch(null);
          }}
        >
          <div ref={editModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h3 id="edit-branch-title" className={styles.modalTitle}>
                <Trans
                  i18nKey="settings:branches.modal_edit_title"
                  values={{ name: editingBranch.name }}
                  components={{ bdi: <bdi dir="ltr" /> }}
                />
              </h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                aria-label={t("common:actions.close")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {actionError && (
              <div role="alert" className={styles.inlineError}>
                {actionError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmitEdit(e)}
              className={styles.formStack}
            >
              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.code_label_edit")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={3}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                  className={styles.formInput}
                />
                <p className={styles.cardMetaItem}>
                  {t("settings:branches.code_note_edit")}
                </p>
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.name_label")}
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.address_label")}
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className={styles.formInput}
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settings:branches.phone_label")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className={styles.formInput}
                />
              </div>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={formIsCollection}
                  onChange={(e) => setFormIsCollection(e.target.checked)}
                />
                <span>{t("settings:branches.is_collection")}</span>
              </label>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setEditingBranch(null)}
                  disabled={isSubmitting}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={styles.primaryBtn}
                >
                  {isSubmitting
                    ? t("common:actions.saving")
                    : t("settings:branches.save_changes")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Close Branch Confirmation (destructive — never closes on backdrop click) */}
      {closingBranch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-branch-title"
          className={styles.modalBackdrop}
        >
          <div ref={closeModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                <h3 id="close-branch-title" className={styles.modalTitle}>
                  <Trans
                    i18nKey="settings:branches.modal_close_title"
                    values={{
                      name: closingBranch.name,
                      code: closingBranch.code,
                    }}
                    components={{ bdi: <bdi dir="ltr" /> }}
                  />
                </h3>
              </div>
            </div>

            <p className={styles.cardMetaItem}>
              {t("settings:branches.close_help")}
            </p>

            {closeBlockerDetails && (
              <div role="alert" className={styles.inlineError}>
                <p className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                  <span>{t("settings:branches.blocker_title")}</span>
                </p>
                <ul className="list-disc list-inside space-y-1 ps-1 mt-1">
                  {typeof closeBlockerDetails.samples_held === "number" &&
                    closeBlockerDetails.samples_held > 0 && (
                      <li>
                        <strong>
                          <bdi dir="ltr">
                            {closeBlockerDetails.samples_held}
                          </bdi>
                        </strong>{" "}
                        {t("settings:branches.blocker_samples")}
                      </li>
                    )}
                  {typeof closeBlockerDetails.open_transfers_in === "number" &&
                    closeBlockerDetails.open_transfers_in > 0 && (
                      <li>
                        <strong>
                          <bdi dir="ltr">
                            {closeBlockerDetails.open_transfers_in}
                          </bdi>
                        </strong>{" "}
                        {t("settings:branches.blocker_in")}
                      </li>
                    )}
                  {typeof closeBlockerDetails.open_transfers_out === "number" &&
                    closeBlockerDetails.open_transfers_out > 0 && (
                      <li>
                        <strong>
                          <bdi dir="ltr">
                            {closeBlockerDetails.open_transfers_out}
                          </bdi>
                        </strong>{" "}
                        {t("settings:branches.blocker_out")}
                      </li>
                    )}
                </ul>
                <p className="mt-1">{t("settings:branches.blocker_hint")}</p>
              </div>
            )}

            {actionError && !closeBlockerDetails && (
              <div role="alert" className={styles.inlineError}>
                {actionError}
              </div>
            )}

            <div className={styles.modalFooter}>
              <button
                type="button"
                onClick={() => setClosingBranch(null)}
                disabled={isSubmitting}
                className={styles.neutralBtn}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteClose()}
                disabled={isSubmitting}
                className={styles.dangerBtn}
              >
                {isSubmitting
                  ? t("settings:branches.closing")
                  : t("settings:branches.confirm_close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default BranchesScreen;
