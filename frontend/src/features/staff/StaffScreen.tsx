import type { ReactElement, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  BadgeCheck,
  Check,
  Copy,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import type {
  CreateStaffInput,
  StaffDetail,
  StaffListResponse,
  StaffRole,
  StaffRow,
  StaffTempPasswordResponse,
} from "./types";
import { staffService } from "./staffService";
import { useAuthStore } from "../auth/authStore";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import {
  ControlsConfirmModal,
  ControlsDetailDrawer,
  ControlsHeaderBand,
  ControlsKpiStrip,
  ControlsTimeline,
  ControlsViewSwitcher,
  type KpiItem,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import styles from "./StaffScreen.module.css";

const ROLE_HELP_KEYS: Record<StaffRole, string> = {
  manager: "settings:staff.role_help_manager",
  reception: "settings:staff.role_help_reception",
  technician: "settings:staff.role_help_technician",
  pathologist: "settings:staff.role_help_pathologist",
};

const SEARCH_DEBOUNCE_MS = 300;

/** Mirrors the server rule: Manager resets Receptionist/Technician only. */
function canResetAccount(
  actorRole: string | undefined,
  row: Pick<StaffRow, "role" | "is_owner">,
): boolean {
  if (actorRole === "owner") return !row.is_owner;
  if (actorRole === "manager") {
    return row.role === "reception" || row.role === "technician";
  }
  return false;
}

type BusyAction =
  "create" | "edit" | "deactivate" | "reactivate" | "reset" | "resetTotp";

type ConfirmState =
  | { kind: "reset"; row: StaffRow }
  | { kind: "resetTotp"; row: StaffRow }
  | { kind: "toggleActive"; row: StaffRow }
  | null;

function Modal({
  title,
  subtitle,
  onClose,
  triggerRef,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef, triggerRef);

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
        aria-label={title}
        className={styles.modalPanel}
      >
        <div className={styles.modalHeader}>
          <div>
            <h2 className={styles.modalTitle}>{title}</h2>
            {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.modalCloseBtn}
            aria-label={t("common:actions.close")}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalBody}>{children}</div>
      </div>
    </div>
  );
}

function TempPasswordPanel({
  result,
  onDone,
}: {
  result: StaffTempPasswordResponse;
  onDone: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    void navigator.clipboard.writeText(result.temp_password);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.formStack} data-testid="temp-password-panel">
      <div className={styles.tempBox}>
        <p className={styles.staffName}>{t("settings:staff.temp_title")}</p>
        <p className={styles.helpText}>
          <Trans
            i18nKey="settings:staff.temp_give"
            values={{ name: result.staff.display_name }}
            components={{ bdi: <bdi dir="ltr" /> }}
          />
        </p>
        <div className={styles.tempCodeRow}>
          <code dir="ltr" className={styles.tempCode}>
            {result.temp_password}
          </code>
          <button type="button" onClick={copy} className={styles.neutralBtn}>
            {copied ? (
              <Check className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {copied ? t("settings:staff.copied") : t("common:actions.copy")}
            </span>
          </button>
        </div>
      </div>
      <button type="button" onClick={onDone} className={styles.primaryBtn}>
        {t("settings:staff.temp_saved")}
      </button>
    </div>
  );
}

function CreateStaffForm({
  data,
  onCreated,
  onCancel,
}: {
  data: StaffListResponse;
  onCreated: (result: StaffTempPasswordResponse) => void;
  onCancel: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole | "">(
    data.enabled_roles[0]?.role ?? "",
  );
  const [branchId, setBranchId] = useState<string>(data.branches[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tenantWide = role === "pathologist";

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (!role) {
      setError(t("settings:staff.error_role_required"));
      return;
    }
    if (!tenantWide && !branchId) {
      setError(t("settings:staff.error_branch_required"));
      return;
    }
    setBusy(true);
    try {
      const payload: CreateStaffInput = {
        display_name: displayName.trim(),
        email: email.trim(),
        role,
        branch_id: tenantWide ? null : branchId,
      };
      onCreated(await staffService.create(payload));
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_create"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className={styles.formStack}
      data-testid="create-staff-form"
    >
      <div>
        <label className={styles.fieldLabel}>
          {t("settings:staff.form_display_name")}
        </label>
        <input
          required
          aria-label={t("settings:staff.form_display_name")}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder={t("settings:staff.form_display_placeholder")}
          className={styles.formInput}
        />
      </div>

      <div>
        <label className={styles.fieldLabel}>
          {t("settings:staff.form_email")}
        </label>
        <input
          required
          type="email"
          dir="ltr"
          aria-label={t("settings:staff.form_email")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("settings:staff.form_email_placeholder")}
          className={styles.formInput}
        />
      </div>

      <div className={styles.formGrid2}>
        <div>
          <label className={styles.fieldLabel}>
            {t("settings:staff.form_role")}
          </label>
          <select
            aria-label={t("settings:staff.form_role")}
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
            className={styles.formInput}
          >
            {data.enabled_roles.length === 0 && (
              <option value="">{t("settings:staff.form_no_roles")}</option>
            )}
            {data.enabled_roles.map((item) => (
              <option key={item.role} value={item.role}>
                {t(`common:role.${item.role}`)}
              </option>
            ))}
          </select>
          {role && <p className={styles.helpText}>{t(ROLE_HELP_KEYS[role])}</p>}
        </div>

        <div>
          <label className={styles.fieldLabel}>
            {t("settings:staff.form_branch")}
          </label>
          <select
            aria-label={t("settings:staff.form_branch")}
            value={tenantWide ? "" : branchId}
            onChange={(e) => setBranchId(e.target.value)}
            disabled={tenantWide}
            className={styles.formInput}
          >
            {tenantWide ? (
              <option value="">{t("settings:staff.form_all_branches")}</option>
            ) : (
              data.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {error && (
        <p role="alert" className={styles.inlineError}>
          {error}
        </p>
      )}

      <div className={styles.formFooter}>
        <button type="button" onClick={onCancel} className={styles.neutralBtn}>
          {t("common:actions.cancel")}
        </button>
        <button type="submit" disabled={busy} className={styles.primaryBtn}>
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span>
            {busy
              ? t("settings:staff.form_creating")
              : t("settings:staff.form_create")}
          </span>
        </button>
      </div>
    </form>
  );
}

function EditStaffForm({
  staff,
  data,
  onSaved,
  onCancel,
}: {
  staff: StaffRow;
  data: StaffListResponse;
  onSaved: (row: StaffRow) => void;
  onCancel: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [displayName, setDisplayName] = useState(staff.display_name);
  const [role, setRole] = useState<StaffRole | "owner">(staff.role);
  const [branchId, setBranchId] = useState(staff.branch?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tenantWide = role === "pathologist";

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const updated = await staffService.update(staff.id, {
        display_name: displayName.trim(),
        role: role === "owner" ? undefined : role,
        branch_id: tenantWide ? null : branchId || null,
      });
      onSaved(updated);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_save"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className={styles.formStack}
      data-testid="edit-staff-form"
    >
      <div>
        <label className={styles.fieldLabel}>
          {t("settings:staff.form_display_name")}
        </label>
        <input
          required
          aria-label={t("settings:staff.form_display_name")}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className={styles.formInput}
        />
      </div>

      <div className={styles.formGrid2}>
        <div>
          <label className={styles.fieldLabel}>
            {t("settings:staff.form_role")}
          </label>
          <select
            aria-label={t("settings:staff.form_role")}
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
            className={styles.formInput}
          >
            {data.enabled_roles.map((item) => (
              <option key={item.role} value={item.role}>
                {t(`common:role.${item.role}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={styles.fieldLabel}>
            {t("settings:staff.form_branch")}
          </label>
          <select
            aria-label={t("settings:staff.form_branch")}
            value={tenantWide ? "" : branchId}
            onChange={(e) => setBranchId(e.target.value)}
            disabled={tenantWide}
            className={styles.formInput}
          >
            {tenantWide ? (
              <option value="">{t("settings:staff.form_all_branches")}</option>
            ) : (
              data.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {error && (
        <p role="alert" className={styles.inlineError}>
          {error}
        </p>
      )}

      <div className={styles.formFooter}>
        <button type="button" onClick={onCancel} className={styles.neutralBtn}>
          {t("common:actions.cancel")}
        </button>
        <button type="submit" disabled={busy} className={styles.primaryBtn}>
          {busy ? t("settings:staff.saving") : t("settings:staff.save_changes")}
        </button>
      </div>
    </form>
  );
}

function DetailPanel({ detail }: { detail: StaffDetail }): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const timelineSteps = [
    {
      key: "created",
      label: t("settings:staff.step_created"),
      detail: detail.email,
      done: true,
    },
    {
      key: "totp",
      label: t("settings:staff.step_totp"),
      detail:
        detail.totp_status === "enabled"
          ? t("settings:staff.totp_enabled")
          : t("settings:staff.totp_disabled"),
      done: detail.totp_status === "enabled",
    },
    {
      key: "active",
      label: t("settings:staff.step_active"),
      detail:
        detail.status === "active"
          ? t("settings:staff.account_active")
          : t("settings:staff.account_deactivated"),
      done: detail.status === "active",
    },
  ];

  return (
    <div className={styles.formStack} data-testid="staff-detail">
      <div className={styles.detailGrid}>
        <div>
          <p className={styles.detailLabel}>{t("common:labels.name")}</p>
          <p className={styles.detailValue}>
            <bdi dir="ltr">{detail.display_name}</bdi>
          </p>
        </div>
        <div>
          <p className={styles.detailLabel}>{t("common:labels.email")}</p>
          <p className={styles.detailValue} dir="ltr">
            {detail.email}
          </p>
        </div>
        <div>
          <p className={styles.detailLabel}>{t("settings:staff.col_role")}</p>
          <p className={styles.detailValue}>
            {t(`common:role.${detail.role}`)}
          </p>
        </div>
        <div>
          <p className={styles.detailLabel}>{t("settings:staff.col_branch")}</p>
          <p className={styles.detailValue}>
            {detail.branch ? (
              <bdi dir="ltr">
                {detail.branch.code} — {detail.branch.name}
              </bdi>
            ) : (
              t("common:topbar.all_branches")
            )}
          </p>
        </div>
        <div>
          <p className={styles.detailLabel}>{t("common:labels.status")}</p>
          <p className={styles.detailValue}>
            {detail.status === "active"
              ? t("settings:staff.account_active")
              : t("settings:staff.account_deactivated")}
          </p>
        </div>
        <div>
          <p className={styles.detailLabel}>{t("settings:staff.totp_title")}</p>
          <p className={styles.detailValue}>
            {detail.totp_status === "enabled"
              ? t("settings:staff.totp_enabled")
              : t("settings:staff.totp_disabled")}
          </p>
        </div>
      </div>

      <div>
        <h3 className={styles.sectionHeading}>
          {t("settings:staff.timeline_title")}
        </h3>
        <ControlsTimeline
          steps={timelineSteps}
          pendingLabel={t("settings:staff.not_yet")}
        />
      </div>

      <div>
        <h3 className={styles.sectionHeading}>
          {t("settings:staff.audit_title")}
        </h3>
        {detail.audit_history.length === 0 ? (
          <p className={styles.helpText}>{t("settings:staff.audit_empty")}</p>
        ) : (
          <ul className={styles.auditList}>
            {detail.audit_history.map((row) => (
              <li key={row.id} className={styles.auditItem}>
                <div className={styles.auditTop}>
                  <span>{row.action}</span>
                  <span>
                    <bdi dir="ltr">
                      {row.at ? new Date(row.at).toLocaleString() : ""}
                    </bdi>
                  </span>
                </div>
                <pre className={styles.auditJson}>
                  {JSON.stringify({ before: row.before, after: row.after })}
                </pre>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function StaffScreen(): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const actorRole = useAuthStore((state) => state.user?.role);
  const [data, setData] = useState<StaffListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "" | "active" | "deactivated"
  >("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffRow | null>(null);
  const [detailRow, setDetailRow] = useState<StaffRow | null>(null);
  const [detail, setDetail] = useState<StaffDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [tempResult, setTempResult] =
    useState<StaffTempPasswordResponse | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [queryInput]);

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

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await staffService.list({
        q: debouncedQuery || undefined,
        status: statusFilter,
        limit: 50,
      });
      setData(result);
      setNextCursor(result.next_cursor);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_load"),
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, statusFilter, t]);

  const loadMore = async (): Promise<void> => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await staffService.list({
        q: debouncedQuery || undefined,
        status: statusFilter,
        cursor: nextCursor,
        limit: 50,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              results: [...prev.results, ...result.results],
              staff_count: result.staff_count,
            }
          : result,
      );
      setNextCursor(result.next_cursor);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_load_more"),
      );
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  const replaceRow = (row: StaffRow): void => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            results: prev.results.map((item) =>
              item.id === row.id ? row : item,
            ),
          }
        : prev,
    );
  };

  const handleCreated = (result: StaffTempPasswordResponse): void => {
    setCreateOpen(false);
    setTempResult(result);
    void load();
  };

  const executeConfirmedAction = async (): Promise<void> => {
    if (!confirmState) return;
    const { kind, row } = confirmState;
    setBusyRow(row.id);

    if (kind === "reset") {
      setBusyAction("reset");
      try {
        setTempResult(await staffService.resetPassword(row.id));
        setConfirmState(null);
        void load();
      } catch (err: unknown) {
        pushErrorToast(
          err instanceof ApiError
            ? messageForError(err, (key, options) =>
                t(`common:${key}`, options),
              )
            : t("settings:staff.error_reset"),
        );
      } finally {
        setBusyRow(null);
        setBusyAction(null);
      }
      return;
    }

    if (kind === "resetTotp") {
      setBusyAction("resetTotp");
      try {
        await staffService.resetTotp(row.id);
        setConfirmState(null);
        pushSuccessToast(
          t("settings:staff.notice_reset_totp", { name: row.display_name }),
        );
        void load();
      } catch (err: unknown) {
        pushErrorToast(
          err instanceof ApiError
            ? messageForError(err, (key, options) =>
                t(`common:${key}`, options),
              )
            : t("settings:staff.error_reset_totp"),
        );
      } finally {
        setBusyRow(null);
        setBusyAction(null);
      }
      return;
    }

    const action = row.is_active ? "deactivate" : "reactivate";
    setBusyAction(action);
    try {
      const updated = row.is_active
        ? await staffService.deactivate(row.id)
        : await staffService.reactivate(row.id);
      replaceRow(updated);
      setConfirmState(null);
      pushSuccessToast(
        t(
          updated.is_active
            ? "settings:staff.notice_reactivated"
            : "settings:staff.notice_deactivated",
          { name: updated.display_name },
        ),
      );
    } catch (err: unknown) {
      pushErrorToast(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_update"),
      );
    } finally {
      setBusyRow(null);
      setBusyAction(null);
    }
  };

  const openDetail = async (
    row: StaffRow,
    trigger?: HTMLElement | null,
  ): Promise<void> => {
    drawerTriggerRef.current = trigger ?? null;
    setDetailRow(row);
    setDetailLoading(true);
    setDetail(null);
    try {
      setDetail(await staffService.get(row.id));
    } catch (err: unknown) {
      pushErrorToast(
        err instanceof ApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:staff.error_profile"),
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const rows = data?.results ?? [];
    const q = queryInput.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === "active" && !row.is_active) return false;
      if (statusFilter === "deactivated" && row.is_active) return false;
      if (q) {
        return (
          row.display_name.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          row.role.toLowerCase().includes(q) ||
          (row.branch?.name ?? "").toLowerCase().includes(q) ||
          (row.branch?.code ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.results, queryInput, statusFilter]);

  const seatText = useMemo(() => {
    if (!data) return "";
    if (data.plan_staff_limit === null) {
      return t("settings:staff.seat_unlimited", { n: data.staff_count });
    }
    return t("settings:staff.seat_limit", {
      n: data.staff_count,
      limit: data.plan_staff_limit,
    });
  }, [data, t]);

  const kpiItems: KpiItem[] = useMemo(() => {
    const rows = data?.results ?? [];
    const activeCount = rows.filter((r) => r.is_active).length;
    const inactiveCount = rows.filter((r) => !r.is_active).length;
    const totpCount = rows.filter((r) => r.totp_status === "enabled").length;
    return [
      {
        key: "total",
        label: t("settings:staff.kpi_total"),
        value: data ? data.staff_count : "—",
      },
      {
        key: "active",
        label: t("settings:staff.kpi_active"),
        value: data ? activeCount : "—",
        tone: "success",
      },
      {
        key: "deactivated",
        label: t("settings:staff.kpi_deactivated"),
        value: data ? inactiveCount : "—",
        tone: inactiveCount > 0 ? "warning" : "default",
      },
      {
        key: "2fa",
        label: t("settings:staff.kpi_2fa"),
        value: data ? totpCount : "—",
      },
    ];
  }, [data, t]);

  const headerSummary = useMemo(() => {
    if (!data) return undefined;
    const inactiveCount = data.results.filter((r) => !r.is_active).length;
    return t("settings:staff.summary_line", {
      total: data.staff_count,
      roles: data.enabled_roles.length,
      inactive: inactiveCount,
    });
  }, [data, t]);

  const confirmDialogConfig = useMemo(() => {
    if (!confirmState) return null;
    const { kind, row } = confirmState;
    if (kind === "reset") {
      return {
        title: t("settings:staff.reset_password"),
        body: t("settings:staff.confirm_reset", { name: row.display_name }),
        confirmLabel: t("settings:staff.reset_password"),
      };
    }
    if (kind === "resetTotp") {
      return {
        title: t("settings:staff.reset_totp"),
        body: t("settings:staff.confirm_reset_totp", {
          name: row.display_name,
        }),
        confirmLabel: t("settings:staff.reset_totp"),
      };
    }
    return {
      title: row.is_active
        ? t("settings:staff.deactivate")
        : t("settings:staff.reactivate"),
      body: row.is_active
        ? t("settings:staff.confirm_deactivate", { name: row.display_name })
        : t("settings:staff.confirm_reactivate", { name: row.display_name }),
      confirmLabel: row.is_active
        ? t("settings:staff.deactivate")
        : t("settings:staff.reactivate"),
    };
  }, [confirmState, t]);

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("settings:staff.title")}
        subtitle={t("settings:staff.subtitle")}
        summary={headerSummary}
        actions={
          <button
            ref={addBtnRef}
            type="button"
            onClick={() => {
              setCreateOpen(true);
              setError(null);
            }}
            disabled={!data || data.enabled_roles.length === 0}
            className={styles.primaryBtn}
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:staff.add")}</span>
          </button>
        }
      />

      <ControlsKpiStrip items={kpiItems} />

      {data && (
        <div className={styles.seatBar}>
          <span className={styles.seatBadge}>
            <BadgeCheck className="w-4 h-4" aria-hidden="true" />
            <span>{seatText}</span>
          </span>
          <span className={styles.seatDivider}>|</span>
          <span>
            {t("settings:staff.enabled_roles")}{" "}
            <strong>
              {data.enabled_roles
                .map((role) => t(`common:role.${role.role}`))
                .join(", ") || t("settings:staff.no_roles")}
            </strong>
          </span>
        </div>
      )}

      {error && (
        <div role="alert" className={styles.errorCard}>
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className={styles.retryBtn}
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
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={t("settings:staff.search_placeholder")}
            aria-label={t("settings:staff.search_placeholder")}
            className={styles.searchInput}
          />
        </div>
        <div className={styles.toolbarRight}>
          <select
            value={statusFilter}
            aria-label={t("common:labels.status")}
            onChange={(e) =>
              setStatusFilter(e.target.value as "" | "active" | "deactivated")
            }
            className={styles.selectInput}
          >
            <option value="">{t("settings:staff.all_statuses")}</option>
            <option value="active">{t("settings:staff.account_active")}</option>
            <option value="deactivated">
              {t("settings:staff.account_deactivated")}
            </option>
          </select>
          <ControlsViewSwitcher
            view={viewMode}
            onChange={setViewMode}
            tableLabel={t("settings:staff.view_table")}
            cardsLabel={t("settings:staff.view_cards")}
            ariaLabel={t("settings:staff.view_switcher_aria")}
          />
        </div>
      </div>

      {loading ? (
        <div
          className={styles.skeletonStack}
          aria-label={t("common:empty.loading")}
        >
          {[0, 1, 2].map((index) => (
            <div key={index} className={styles.skeletonRow} />
          ))}
        </div>
      ) : (
        <div className={styles.directoryCard}>
          {data?.owner && (
            <div className={styles.ownerBar}>
              <div className={styles.ownerIdentity}>
                <span className={styles.avatarTile}>
                  {data.owner.display_name.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <p className={styles.staffName}>
                    <bdi dir="ltr">{data.owner.display_name}</bdi>
                    <span className={styles.ownerBadge}>
                      {t("settings:staff.owner_badge")}
                    </span>
                  </p>
                  <p className={styles.staffEmail} dir="ltr">
                    {data.owner.email}
                  </p>
                </div>
              </div>
              <span className={styles.ownerNote}>
                {t("settings:staff.owner_note")}
              </span>
            </div>
          )}

          {data && filteredRows.length === 0 ? (
            <div className={styles.emptyState}>
              <Users className="w-9 h-9" aria-hidden="true" />
              <p className={styles.emptyTitle}>
                {t("settings:staff.empty_title")}
              </p>
              <p className={styles.emptyBody}>
                {t("settings:staff.empty_body")}
              </p>
            </div>
          ) : viewMode === "cards" ? (
            <div className={styles.cardsGrid}>
              {filteredRows.map((row) => (
                <article key={row.id} className={styles.staffCard}>
                  <div className={styles.staffCardTop}>
                    <div className={styles.ownerIdentity}>
                      <span className={styles.avatarTile}>
                        {row.display_name.slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <p className={styles.staffName}>
                          <bdi dir="ltr">{row.display_name}</bdi>
                        </p>
                        <p className={styles.staffEmail} dir="ltr">
                          {row.email}
                        </p>
                      </div>
                    </div>
                    <span
                      className={[
                        styles.statusPill,
                        row.is_active
                          ? styles.statusActive
                          : styles.statusInactive,
                      ].join(" ")}
                    >
                      <span className={styles.statusDot} aria-hidden="true" />
                      <span>
                        {row.is_active
                          ? t("settings:staff.account_active")
                          : t("settings:staff.account_deactivated")}
                      </span>
                    </span>
                  </div>
                  <div className={styles.staffCardChips}>
                    <span className={styles.roleChip}>
                      {t(`common:role.${row.role}`)}
                    </span>
                    <span className={styles.branchChip}>
                      {row.branch ? (
                        <bdi dir="ltr">
                          {row.branch.code} — {row.branch.name}
                        </bdi>
                      ) : (
                        t("common:topbar.all_branches")
                      )}
                    </span>
                  </div>
                  <div className={styles.staffCardActions}>
                    <button
                      type="button"
                      onClick={(e) => void openDetail(row, e.currentTarget)}
                      className={styles.actionBtn}
                    >
                      {t("common:actions.view")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditTarget(row)}
                      className={styles.actionBtn}
                    >
                      {t("common:actions.edit")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead className={styles.thead}>
                  <tr>
                    <th className={styles.th}>{t("common:labels.name")}</th>
                    <th className={styles.th}>
                      {t("settings:staff.col_role")}
                    </th>
                    <th className={styles.th}>
                      {t("settings:staff.col_branch")}
                    </th>
                    <th className={styles.th}>{t("common:labels.status")}</th>
                    <th className={styles.th}>{t("settings:staff.col_2fa")}</th>
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("common:labels.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr
                      key={row.id}
                      className={styles.tbodyRow}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button")) return;
                        void openDetail(row, e.currentTarget);
                      }}
                    >
                      <td className={styles.td}>
                        <p className={styles.staffName}>
                          <bdi dir="ltr">{row.display_name}</bdi>
                        </p>
                        <p className={styles.staffEmail} dir="ltr">
                          {row.email}
                        </p>
                      </td>
                      <td className={styles.td}>
                        <span className={styles.roleChip}>
                          {t(`common:role.${row.role}`)}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span className={styles.branchChip}>
                          {row.branch ? (
                            <bdi dir="ltr">
                              {row.branch.code} — {row.branch.name}
                            </bdi>
                          ) : (
                            t("common:topbar.all_branches")
                          )}
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span
                          className={[
                            styles.statusPill,
                            row.is_active
                              ? styles.statusActive
                              : styles.statusInactive,
                          ].join(" ")}
                        >
                          <span
                            className={styles.statusDot}
                            aria-hidden="true"
                          />
                          <span>
                            {row.is_active
                              ? t("settings:staff.account_active")
                              : t("settings:staff.account_deactivated")}
                          </span>
                        </span>
                      </td>
                      <td className={styles.td}>
                        <span className={styles.totpBadge}>
                          {row.totp_status === "enabled"
                            ? t("settings:staff.totp_enabled")
                            : t("settings:staff.totp_disabled")}
                        </span>
                      </td>
                      <td className={`${styles.td} ${styles.tdEnd}`}>
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            onClick={(e) =>
                              void openDetail(row, e.currentTarget)
                            }
                            className={styles.actionBtn}
                          >
                            {t("common:actions.view")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditTarget(row)}
                            className={styles.actionBtn}
                          >
                            {t("common:actions.edit")}
                          </button>
                          {canResetAccount(actorRole, row) && (
                            <button
                              type="button"
                              disabled={busyRow === row.id}
                              onClick={() =>
                                setConfirmState({ kind: "reset", row })
                              }
                              className={styles.actionBtn}
                            >
                              {busyRow === row.id && busyAction === "reset"
                                ? t("settings:staff.resetting")
                                : t("settings:staff.reset_password")}
                            </button>
                          )}
                          {canResetAccount(actorRole, row) && (
                            <button
                              type="button"
                              disabled={busyRow === row.id}
                              onClick={() =>
                                setConfirmState({ kind: "resetTotp", row })
                              }
                              className={styles.actionBtn}
                            >
                              {busyRow === row.id && busyAction === "resetTotp"
                                ? t("settings:staff.resetting_totp")
                                : t("settings:staff.reset_totp")}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyRow === row.id}
                            onClick={() =>
                              setConfirmState({ kind: "toggleActive", row })
                            }
                            className={
                              row.is_active
                                ? styles.dangerOutlineBtn
                                : styles.actionBtn
                            }
                          >
                            {busyRow === row.id &&
                            (busyAction === "deactivate" ||
                              busyAction === "reactivate")
                              ? t("settings:staff.saving")
                              : row.is_active
                                ? t("settings:staff.deactivate")
                                : t("settings:staff.reactivate")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {nextCursor && (
        <div className={styles.loadMoreWrap}>
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className={styles.neutralBtn}
          >
            {loadingMore
              ? t("common:empty.loading")
              : t("settings:staff.load_more")}
          </button>
        </div>
      )}

      {createOpen && data && (
        <Modal
          title={t("settings:staff.modal_add_title")}
          subtitle={t("settings:staff.modal_add_subtitle")}
          onClose={() => setCreateOpen(false)}
          triggerRef={addBtnRef}
        >
          <CreateStaffForm
            data={data}
            onCreated={handleCreated}
            onCancel={() => setCreateOpen(false)}
          />
        </Modal>
      )}

      {editTarget && data && (
        <Modal
          title={t("settings:staff.modal_edit_title", {
            name: editTarget.display_name,
          })}
          subtitle={t("settings:staff.modal_edit_subtitle")}
          onClose={() => setEditTarget(null)}
        >
          <EditStaffForm
            staff={editTarget}
            data={data}
            onSaved={(row) => {
              setEditTarget(null);
              replaceRow(row);
              pushSuccessToast(
                t("settings:staff.notice_updated", { name: row.display_name }),
              );
              void load();
            }}
            onCancel={() => setEditTarget(null)}
          />
        </Modal>
      )}

      <ControlsDetailDrawer
        isOpen={Boolean(detailLoading || detailRow)}
        onClose={() => {
          setDetailRow(null);
          setDetail(null);
        }}
        title={
          detail
            ? detail.display_name
            : detailRow
              ? detailRow.display_name
              : t("settings:staff.profile_title")
        }
        subtitle={
          detail
            ? detail.email
            : (detailRow?.email ?? t("settings:staff.profile_loading"))
        }
        closeAriaLabel={t("common:actions.close")}
        triggerRef={drawerTriggerRef}
        footer={
          detailRow && (
            <>
              <button
                type="button"
                onClick={() => {
                  const row = detailRow;
                  setDetailRow(null);
                  setDetail(null);
                  setEditTarget(row);
                }}
                className={styles.neutralBtn}
              >
                {t("common:actions.edit")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const row = detailRow;
                  setDetailRow(null);
                  setDetail(null);
                  setConfirmState({ kind: "toggleActive", row });
                }}
                className={
                  detailRow.is_active
                    ? styles.dangerOutlineBtn
                    : styles.neutralBtn
                }
              >
                {detailRow.is_active
                  ? t("settings:staff.deactivate")
                  : t("settings:staff.reactivate")}
              </button>
            </>
          )
        }
      >
        {detailLoading ? (
          <div className={styles.skeletonRow} />
        ) : detail ? (
          <DetailPanel detail={detail} />
        ) : null}
      </ControlsDetailDrawer>

      {tempResult && (
        <Modal
          title={t("settings:staff.temp_modal_title")}
          subtitle={t("settings:staff.temp_modal_subtitle")}
          onClose={() => setTempResult(null)}
        >
          <TempPasswordPanel
            result={tempResult}
            onDone={() => {
              setTempResult(null);
              pushSuccessToast(t("settings:staff.temp_notice"));
            }}
          />
        </Modal>
      )}

      {confirmDialogConfig && (
        <ControlsConfirmModal
          isOpen={Boolean(confirmState)}
          title={confirmDialogConfig.title}
          body={confirmDialogConfig.body}
          confirmLabel={confirmDialogConfig.confirmLabel}
          cancelLabel={t("common:actions.cancel")}
          closeAriaLabel={t("common:actions.close")}
          busy={Boolean(busyRow)}
          onConfirm={() => void executeConfirmedAction()}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
export default StaffScreen;
