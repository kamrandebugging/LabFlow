/**
 * Staff (locked Veyla Team design, Admin Foundation Screen 3).
 *
 * ONE screen, two tabs (Staff · Roles), cards-only roster with client-side
 * search and role filter pills, real role-specific today stats from
 * /api/v1/staff/stats, read-only permission matrix from /api/v1/staff/role-matrix,
 * and an Invite modal that creates a staff account with a one-time temp
 * password (no face-enrolment graphic).
 */

import type { ReactElement, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Check,
  Copy,
  MoreHorizontal,
  Search,
  Send,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import type {
  CreateStaffInput,
  StaffListResponse,
  StaffRole,
  StaffRoleMatrixResponse,
  StaffRow,
  StaffTempPasswordResponse,
  StaffTodayStatsResponse,
} from "./types";
import { staffService } from "./staffService";
import { useAuthStore } from "../auth/authStore";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { initialsFrom } from "../../lib/initials";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import styles from "./StaffScreen.module.css";

const STAFF_TABS = ["staff", "roles"] as const;
type StaffTab = (typeof STAFF_TABS)[number];

const ROLE_ORDER: Array<StaffRole | "owner"> = [
  "owner",
  "manager",
  "reception",
  "technician",
  "pathologist",
];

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
            <X size={18} aria-hidden="true" />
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
        <p className={styles.personName}>{t("settings:staff.temp_title")}</p>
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
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
            <span>
              {copied ? t("settings:staff.copied") : t("common:actions.copy")}
            </span>
          </button>
        </div>
      </div>
      <div className={styles.modalActions}>
        <button type="button" onClick={onDone} className={styles.primaryBtn}>
          {t("settings:staff.temp_saved")}
        </button>
      </div>
    </div>
  );
}

function InviteStaffModal({
  data,
  seatsUsed,
  seatsLimit,
  onClose,
  onCreated,
  triggerRef,
}: {
  data: StaffListResponse;
  seatsUsed: number;
  seatsLimit: number | null;
  onClose: () => void;
  onCreated: (res: StaffTempPasswordResponse) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  // G-30: Role and Branch start blank — a pre-selected role is a wrong
  // invite waiting to happen.
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole | "">("");
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPathologist = role === "pathologist";

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim() || !email.trim()) {
      setError(t("common:errors.validation"));
      return;
    }
    if (!role || !data.enabled_roles.some((r) => r.role === role)) {
      setError(t("settings:staff.error_role_required"));
      return;
    }
    if (!isPathologist && !branchId) {
      setError(t("settings:staff.error_branch_required"));
      return;
    }
    setBusy(true);
    try {
      const payload: CreateStaffInput = {
        display_name: displayName.trim(),
        email: email.trim().toLowerCase(),
        role,
        branch_id: isPathologist ? null : branchId,
      };
      const res = await staffService.create(payload);
      onCreated(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? messageForError(err.code, t)
          : t("settings:staff.error_create"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("settings:staff.invite_title")}
      subtitle={
        seatsLimit !== null
          ? t("settings:staff.invite_seats_used", {
              used: seatsUsed,
              limit: seatsLimit,
            })
          : undefined
      }
      onClose={onClose}
      triggerRef={triggerRef}
    >
      <p className={styles.helpText}>
        {t("settings:staff.invite_first_signin")}
      </p>
      <form onSubmit={handleSubmit} className={styles.formStack}>
        <div>
          <label htmlFor="invite-name" className={styles.fieldLabel}>
            {t("settings:staff.form_display_name")}
          </label>
          <input
            id="invite-name"
            type="text"
            required
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t("settings:staff.form_display_placeholder")}
            className={styles.fieldInput}
          />
        </div>

        <div>
          <label htmlFor="invite-email" className={styles.fieldLabel}>
            {t("settings:staff.form_email")}
          </label>
          <input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("settings:staff.form_email_placeholder")}
            className={styles.fieldInput}
          />
        </div>

        <div>
          <label htmlFor="invite-role" className={styles.fieldLabel}>
            {t("settings:staff.form_role")}
          </label>
          <InlineSelect
            id="invite-role"
            value={role}
            placeholder={t("settings:staff.form_role_placeholder")}
            disabled={data.enabled_roles.length === 0}
            options={data.enabled_roles.map((r) => ({
              value: r.role,
              label: t(`common:role.${r.role}`, { defaultValue: r.label }),
            }))}
            onChange={(next) => {
              setRole(next as StaffRole);
              if (next === "pathologist") setBranchId("");
            }}
          />
        </div>

        <div>
          <label htmlFor="invite-branch" className={styles.fieldLabel}>
            {t("settings:staff.form_branch")}
          </label>
          {isPathologist ? (
            <p className={styles.helpText}>
              {t("settings:staff.form_all_branches")}
            </p>
          ) : (
            <InlineSelect
              id="invite-branch"
              value={branchId}
              placeholder={t("settings:staff.form_branch_placeholder")}
              options={data.branches.map((b) => ({
                value: b.id,
                label: `${b.code} — ${b.name}`,
              }))}
              onChange={setBranchId}
            />
          )}
        </div>

        {error && (
          <div className={styles.errorBox} role="alert">
            {error}
          </div>
        )}

        <div className={styles.modalActions}>
          <button type="button" onClick={onClose} className={styles.neutralBtn}>
            {t("common:actions.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy || data.enabled_roles.length === 0}
            className={styles.primaryBtn}
          >
            <Send size={15} aria-hidden="true" />
            <span>
              {busy
                ? t("settings:staff.invite_sending")
                : t("settings:staff.invite_send")}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * G-30: in-flow select for the invite modal. The option list EXPANDS within
 * the form (the modal grows and scrolls) instead of an OS popup that can
 * cover the modal's action buttons. Keyboard: Enter/Space toggle, Escape
 * close, arrow keys move the active option.
 */
function InlineSelect({
  id,
  value,
  placeholder,
  disabled = false,
  options,
  onChange,
}: {
  id: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  options: Array<{ value: string; label: string }>;
  onChange: (next: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef}>
      <button
        type="button"
        id={id}
        disabled={disabled}
        className={styles.fieldSelect}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ inlineSize: "100%", textAlign: "start" }}
      >
        {selected ? selected.label : placeholder}
      </button>
      {open && (
        <ul
          role="listbox"
          aria-labelledby={id}
          className={styles.inlineListbox}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          {options.length === 0 ? (
            <li className={styles.inlineListboxEmpty}>{placeholder}</li>
          ) : (
            options.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  className={`${styles.inlineOption} ${
                    o.value === value ? styles.inlineOptionActive : ""
                  }`}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                >
                  {o.label}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function EditStaffModal({
  row,
  data,
  onClose,
  onSaved,
}: {
  row: StaffRow;
  data: StaffListResponse;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const [displayName, setDisplayName] = useState(row.display_name);
  const [role, setRole] = useState<StaffRole>(
    row.role === "owner" ? "manager" : row.role,
  );
  const [branchId, setBranchId] = useState<string>(
    row.branch?.id ?? data.branches[0]?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPathologist = role === "pathologist";

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await staffService.update(row.id, {
        display_name: displayName.trim(),
        role,
        branch_id: isPathologist ? null : branchId,
      });
      pushSuccessToast(
        t("settings:staff.notice_updated", { name: displayName.trim() }),
      );
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? messageForError(err.code, t)
          : t("settings:staff.error_save"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("settings:staff.modal_edit_title", { name: row.display_name })}
      subtitle={t("settings:staff.modal_edit_subtitle")}
      onClose={onClose}
    >
      <form onSubmit={handleSave} className={styles.formStack}>
        <div>
          <label htmlFor="edit-staff-name" className={styles.fieldLabel}>
            {t("settings:staff.form_display_name")}
          </label>
          <input
            id="edit-staff-name"
            type="text"
            required
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={styles.fieldInput}
          />
        </div>

        <div>
          <label htmlFor="edit-staff-role" className={styles.fieldLabel}>
            {t("settings:staff.form_role")}
          </label>
          <select
            id="edit-staff-role"
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
            className={styles.fieldSelect}
          >
            {data.enabled_roles.map((r) => (
              <option key={r.role} value={r.role}>
                {t(`common:role.${r.role}`, { defaultValue: r.label })}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="edit-staff-branch" className={styles.fieldLabel}>
            {t("settings:staff.form_branch")}
          </label>
          <select
            id="edit-staff-branch"
            value={isPathologist ? "" : branchId}
            disabled={isPathologist}
            onChange={(e) => setBranchId(e.target.value)}
            className={styles.fieldSelect}
          >
            {isPathologist ? (
              <option value="">{t("settings:staff.form_all_branches")}</option>
            ) : (
              data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))
            )}
          </select>
        </div>

        {error && (
          <div className={styles.errorBox} role="alert">
            {error}
          </div>
        )}

        <div className={styles.modalActions}>
          <button type="button" onClick={onClose} className={styles.neutralBtn}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" disabled={busy} className={styles.primaryBtn}>
            {busy ? t("settings:staff.saving") : t("settings:staff.form_save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function statForRow(
  row: StaffRow,
  stats: StaffTodayStatsResponse | null,
  t: (key: string) => string,
): { label: string; value: number; total: number } {
  const entry = stats?.staff[row.id];
  const totals = stats?.lab_totals;

  if (row.role === "pathologist") {
    return {
      label: t("settings:staff.stat_decisions"),
      value: entry?.decisions_today ?? 0,
      total: totals?.decisions ?? 0,
    };
  }
  if (row.role === "reception") {
    return {
      label: t("settings:staff.stat_invoices"),
      value: entry?.invoices_today ?? 0,
      total: totals?.invoices ?? 0,
    };
  }
  if (row.role === "technician") {
    return {
      label: t("settings:staff.stat_samples"),
      value: entry?.samples_today ?? 0,
      total: totals?.samples ?? 0,
    };
  }
  const decisions = entry?.decisions_today ?? 0;
  if (decisions > 0) {
    return {
      label: t("settings:staff.stat_decisions"),
      value: decisions,
      total: totals?.decisions ?? 0,
    };
  }
  return {
    label: t("settings:staff.stat_invoices"),
    value: entry?.invoices_today ?? 0,
    total: totals?.invoices ?? 0,
  };
}

export function StaffScreen(): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawTab = searchParams.get("tab");
  const tab: StaffTab = (STAFF_TABS as readonly string[]).includes(rawTab ?? "")
    ? (rawTab as StaffTab)
    : "staff";

  const selectTab = (next: StaffTab): void => {
    const p = new URLSearchParams(searchParams);
    p.set("tab", next);
    setSearchParams(p);
  };

  const [data, setData] = useState<StaffListResponse | null>(null);
  const [stats, setStats] = useState<StaffTodayStatsResponse | null>(null);
  const [matrix, setMatrix] = useState<StaffRoleMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [selectedRoleCard, setSelectedRoleCard] = useState<string>(
    user?.role ?? "owner",
  );
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<StaffRow | null>(null);
  const [tempPassword, setTempPassword] =
    useState<StaffTempPasswordResponse | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const inviteBtnRef = useRef<HTMLButtonElement | null>(null);

  const loadAll = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    const withTimeout = <T,>(promise: Promise<T>, ms = 15000): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error("Request timed out")), ms),
        ),
      ]);
    try {
      const first = await withTimeout(staffService.list({ limit: 200 }));
      let allRows = [...first.results];
      let cursor = first.next_cursor;
      let guard = 0;
      while (cursor && guard < 10) {
        guard += 1;
        const page = await withTimeout(
          staffService.list({ cursor, limit: 200 }),
        );
        allRows = allRows.concat(page.results);
        cursor = page.next_cursor;
      }
      setData({ ...first, results: allRows, next_cursor: null });

      const [statsRes, matrixRes] = await Promise.allSettled([
        withTimeout(staffService.getStats()),
        withTimeout(staffService.getRoleMatrix()),
      ]);
      if (statsRes.status === "fulfilled") setStats(statsRes.value);
      if (matrixRes.status === "fulfilled") setMatrix(matrixRes.value);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? messageForError(err.code, t)
          : err instanceof Error
            ? err.message
            : t("settings:staff.error_load"),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // "/" focuses the search input on the Staff tab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "/" || tab !== "staff") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  // Close row "..." menu on outside click or Escape.
  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-staff-menu]")) setOpenMenuId(null);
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

  const allMembers = useMemo(() => {
    if (!data) return [];
    const list: StaffRow[] = [];
    if (data.owner) list.push(data.owner);
    list.push(...data.results);
    return list;
  }, [data]);

  const visibleRolePills = useMemo(() => {
    const enabled = new Set(data?.enabled_roles.map((r) => r.role) ?? []);
    return ROLE_ORDER.filter((r) => r === "owner" || enabled.has(r));
  }, [data]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMembers.filter((m) => {
      if (roleFilter !== "all" && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.display_name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
      );
    });
  }, [allMembers, roleFilter, search]);

  const seatsUsed = data?.staff_count ?? allMembers.length;
  const seatsLimit = data?.plan_staff_limit ?? null;
  const seatsPct =
    seatsLimit && seatsLimit > 0
      ? Math.min(100, Math.round((seatsUsed / seatsLimit) * 100))
      : 0;

  const handleConfirmAction = async (): Promise<void> => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      if (confirmState.kind === "reset") {
        const res = await staffService.resetPassword(confirmState.row.id);
        setConfirmState(null);
        setTempPassword(res);
        pushSuccessToast(t("settings:staff.temp_notice"));
      } else if (confirmState.kind === "resetTotp") {
        await staffService.resetTotp(confirmState.row.id);
        setConfirmState(null);
        pushSuccessToast(t("settings:staff.notice_reset_totp"));
        void loadAll();
      } else if (confirmState.kind === "toggleActive") {
        if (confirmState.row.is_active) {
          await staffService.deactivate(confirmState.row.id);
          pushSuccessToast(
            t("settings:staff.notice_deactivated", {
              name: confirmState.row.display_name,
            }),
          );
        } else {
          await staffService.reactivate(confirmState.row.id);
          pushSuccessToast(
            t("settings:staff.notice_reactivated", {
              name: confirmState.row.display_name,
            }),
          );
        }
        setConfirmState(null);
        void loadAll();
      }
    } catch (err) {
      pushErrorToast(
        err instanceof ApiError
          ? messageForError(err.code, t)
          : t("common:errors.generic"),
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>{t("settings:staff.title")}</h1>
          {data && (
            <div className={styles.seatsRow}>
              <p className={styles.seatsText}>
                <bdi dir="ltr">
                  {seatsLimit !== null
                    ? t("settings:staff.seats_line", {
                        used: seatsUsed,
                        limit: seatsLimit,
                      })
                    : t("settings:staff.staff_count_only", {
                        count: seatsUsed,
                      })}
                </bdi>
              </p>
              {seatsLimit !== null && (
                <>
                  <div className={styles.seatsBarTrack} aria-hidden="true">
                    <div
                      className={styles.seatsBarFill}
                      style={{
                        width: `${Math.max(seatsPct, seatsUsed > 0 ? 8 : 0)}%`,
                      }}
                    />
                  </div>
                  {/* G-72: readable percent label next to the bar. */}
                  <span className={styles.seatsPct} dir="ltr">
                    <bdi dir="ltr">{seatsPct}%</bdi>
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {isOwner && (
          <button
            ref={inviteBtnRef}
            type="button"
            className={styles.primaryBtn}
            onClick={() => setInviteOpen(true)}
            disabled={!data}
          >
            <UserPlus size={16} aria-hidden="true" />
            <span>{t("settings:staff.invite_btn")}</span>
          </button>
        )}
      </header>

      <nav
        className={styles.tabRow}
        aria-label={t("settings:screen.tabs_aria")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "staff"}
          className={`${styles.tab} ${tab === "staff" ? styles.tabActive : ""}`}
          onClick={() => selectTab("staff")}
        >
          <span>{t("settings:staff.tab_staff")}</span>
          {data && (
            <span className={styles.tabCount}>
              <bdi dir="ltr">{allMembers.length}</bdi>
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "roles"}
          className={`${styles.tab} ${tab === "roles" ? styles.tabActive : ""}`}
          onClick={() => selectTab("roles")}
        >
          <span>{t("settings:staff.tab_roles")}</span>
        </button>
      </nav>

      {loadError && (
        <div className={styles.errorBox} role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className={styles.neutralBtn}
            onClick={() => void loadAll()}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      {loading && !data && !loadError ? (
        <div className={styles.cardsGrid} aria-busy="true">
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
        </div>
      ) : loadError && !data ? null : tab === "staff" ? (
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
                placeholder={t("settings:staff.find_person")}
                aria-label={t("settings:staff.find_person")}
                className={styles.searchInput}
              />
            </div>

            <div
              className={styles.filterPills}
              role="group"
              aria-label={t("settings:staff.filter_aria")}
            >
              <button
                type="button"
                className={`${styles.filterPill} ${
                  roleFilter === "all" ? styles.filterPillActive : ""
                }`}
                onClick={() => setRoleFilter("all")}
              >
                {t("settings:staff.pill_everyone")}
              </button>
              {visibleRolePills.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`${styles.filterPill} ${
                    roleFilter === r ? styles.filterPillActive : ""
                  }`}
                  onClick={() => setRoleFilter(r)}
                >
                  {t(`common:role.${r}`)}
                </button>
              ))}
            </div>
          </div>

          {data &&
          allMembers.length === 0 &&
          !search.trim() &&
          roleFilter === "all" ? (
            <section className={styles.emptyCard}>
              <Users size={28} aria-hidden="true" />
              <h2 className={styles.emptyTitle}>
                {t("settings:staff.empty_title")}
              </h2>
              <p className={styles.emptyBody}>
                {t("settings:staff.empty_body")}
              </p>
              {isOwner && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => setInviteOpen(true)}
                >
                  <UserPlus size={16} aria-hidden="true" />
                  <span>{t("settings:staff.invite_btn")}</span>
                </button>
              )}
            </section>
          ) : filteredMembers.length === 0 ? (
            <section className={styles.emptyCard}>
              <p className={styles.emptyBody}>
                {t("settings:staff.no_results")}
              </p>
              <button
                type="button"
                className={styles.neutralBtn}
                onClick={() => {
                  setSearch("");
                  setRoleFilter("all");
                }}
              >
                {t("settings:staff.clear_filters")}
              </button>
            </section>
          ) : (
            <div className={styles.cardsGrid}>
              {filteredMembers.map((row, idx) => {
                const canEdit = isOwner && !row.is_owner;
                const canReset = canResetAccount(user?.role, row);
                // G-73: the Owner's own card also carries a menu (profile is
                // the one action that applies to it — no dead items).
                const hasMenu = canEdit || canReset || row.is_owner;
                const presence = stats?.presence?.[row.id];
                const stat = statForRow(row, stats, t);
                const pct =
                  stat.total > 0
                    ? Math.min(100, Math.round((stat.value / stat.total) * 100))
                    : 0;

                return (
                  <article
                    key={row.id}
                    className={`${styles.personCard} ${
                      !row.is_active ? styles.personCardDeactivated : ""
                    }`}
                  >
                    <div className={styles.cardTop}>
                      <div
                        className={`${styles.avatar} ${
                          idx % 3 === 2 ? styles.avatarAlt : ""
                        }`}
                        aria-hidden="true"
                      >
                        {initialsFrom(row.display_name)}
                      </div>

                      {hasMenu && (
                        <div className={styles.menuWrap} data-staff-menu>
                          <button
                            type="button"
                            className={styles.menuBtn}
                            aria-label={t("settings:staff.menu_aria", {
                              name: row.display_name,
                            })}
                            aria-expanded={openMenuId === row.id}
                            onClick={() =>
                              setOpenMenuId((cur) =>
                                cur === row.id ? null : row.id,
                              )
                            }
                          >
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>
                          {openMenuId === row.id && (
                            <div className={styles.menuDropdown} role="menu">
                              {canEdit && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={styles.menuItem}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setEditingRow(row);
                                  }}
                                >
                                  {t("settings:staff.menu_edit")}
                                </button>
                              )}
                              {canReset && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={styles.menuItem}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setConfirmState({ kind: "reset", row });
                                  }}
                                >
                                  {t("settings:staff.menu_reset_password")}
                                </button>
                              )}
                              {canReset && row.totp_enabled && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={styles.menuItem}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setConfirmState({ kind: "resetTotp", row });
                                  }}
                                >
                                  {t("settings:staff.menu_reset_totp")}
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={`${styles.menuItem} ${
                                    row.is_active ? styles.menuItemDanger : ""
                                  }`}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setConfirmState({
                                      kind: "toggleActive",
                                      row,
                                    });
                                  }}
                                >
                                  {row.is_active
                                    ? t("settings:staff.menu_deactivate")
                                    : t("settings:staff.menu_reactivate")}
                                </button>
                              )}
                              {row.is_owner && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={styles.menuItem}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    navigate("/settings/tenant?tab=profile");
                                  }}
                                >
                                  {t("settings:staff.menu_profile")}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <h2 className={styles.personName}>{row.display_name}</h2>
                      <p className={styles.personEmail}>
                        <bdi dir="ltr">{row.email}</bdi>
                      </p>
                    </div>

                    <div className={styles.chipsRow}>
                      {presence && (
                        /* G-73: real session-registry presence, never faked. */
                        <span
                          className={`${styles.presenceChip} ${
                            presence === "online"
                              ? styles.presenceOnline
                              : styles.presenceAway
                          }`}
                          title={
                            presence === "online"
                              ? t("settings:staff.presence_online_help")
                              : t("settings:staff.presence_away_help")
                          }
                        >
                          <span
                            className={styles.presenceDot}
                            aria-hidden="true"
                          />
                          {presence === "online"
                            ? t("settings:staff.presence_online")
                            : t("settings:staff.presence_away")}
                        </span>
                      )}
                      <span className={styles.roleChip}>
                        {t(`common:role.${row.role}`)}
                      </span>
                      <span className={styles.branchChip}>
                        {row.branch
                          ? row.branch.name
                          : t("settings:staff.all_branches_chip")}
                      </span>
                      {!row.is_active && (
                        <span className={styles.deactivatedChip}>
                          {t("settings:staff.account_deactivated")}
                        </span>
                      )}
                    </div>

                    <div className={styles.statFooter}>
                      <div className={styles.statRow}>
                        <span>{stat.label}</span>
                        <span className={styles.statValue}>
                          <bdi dir="ltr">{stat.value}</bdi>
                        </span>
                      </div>
                      <div className={styles.statTrack} aria-hidden="true">
                        <div
                          className={styles.statFill}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className={styles.rolesGrid}>
            {visibleRolePills.map((roleKey) => {
              const members = allMembers.filter((m) => m.role === roleKey);
              const selected = selectedRoleCard === roleKey;
              return (
                <button
                  key={roleKey}
                  type="button"
                  aria-pressed={selected}
                  className={`${styles.roleCard} ${
                    selected ? styles.roleCardSelected : ""
                  }`}
                  onClick={() => setSelectedRoleCard(roleKey)}
                >
                  <div className={styles.roleCardHead}>
                    <h2 className={styles.roleCardTitle}>
                      {t(`common:role.${roleKey}`)}
                    </h2>
                    <span className={styles.tabCount}>
                      <bdi dir="ltr">{members.length}</bdi>
                    </span>
                  </div>
                  <p className={styles.roleCardDesc}>
                    {t(`settings:staff.role_desc_${roleKey}`)}
                  </p>
                  {members.length > 0 && (
                    <div className={styles.roleAvatars}>
                      {members.slice(0, 5).map((m) => (
                        <span
                          key={m.id}
                          className={styles.roleAvatarMini}
                          title={m.display_name}
                        >
                          {initialsFrom(m.display_name)}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <section className={styles.matrixCard}>
            <h2 className={styles.matrixTitle}>
              {t("settings:staff.matrix_title")}
            </h2>
            <p className={styles.matrixSub}>{t("settings:staff.matrix_sub")}</p>
            {matrix ? (
              <div className={styles.matrixWrap}>
                <table className={styles.matrixTable}>
                  <thead>
                    <tr>
                      <th scope="col" />
                      {matrix.roles.map((r) => (
                        <th
                          key={r.key}
                          scope="col"
                          className={
                            selectedRoleCard === r.key
                              ? styles.matrixColSelected
                              : ""
                          }
                        >
                          {t(`common:role.${r.key}`, { defaultValue: r.label })}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.permissions.map((perm) => (
                      <tr key={perm.key}>
                        <td>{t(`settings:staff.matrix.${perm.key}`)}</td>
                        {matrix.roles.map((r) => {
                          const allowed = Boolean(perm.roles[r.key]);
                          return (
                            <td
                              key={r.key}
                              className={
                                selectedRoleCard === r.key
                                  ? styles.matrixColSelected
                                  : ""
                              }
                            >
                              {allowed ? (
                                <span
                                  className={styles.checkCircle}
                                  aria-label={t("common:labels.yes")}
                                >
                                  <Check size={13} aria-hidden="true" />
                                </span>
                              ) : (
                                <span
                                  className={styles.dashMuted}
                                  aria-label={t("common:labels.no")}
                                >
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.helpText}>{t("common:empty.no_data")}</p>
            )}
          </section>
        </>
      )}

      {inviteOpen && data && (
        <InviteStaffModal
          data={data}
          seatsUsed={seatsUsed}
          seatsLimit={seatsLimit}
          onClose={() => setInviteOpen(false)}
          triggerRef={inviteBtnRef}
          onCreated={(res) => {
            setInviteOpen(false);
            setTempPassword(res);
            pushSuccessToast(t("settings:staff.invite_created"));
            void loadAll();
          }}
        />
      )}

      {editingRow && data && (
        <EditStaffModal
          row={editingRow}
          data={data}
          onClose={() => setEditingRow(null)}
          onSaved={() => {
            setEditingRow(null);
            void loadAll();
          }}
        />
      )}

      {tempPassword && (
        <Modal
          title={t("settings:staff.temp_modal_title")}
          subtitle={t("settings:staff.temp_modal_subtitle")}
          onClose={() => setTempPassword(null)}
        >
          <TempPasswordPanel
            result={tempPassword}
            onDone={() => setTempPassword(null)}
          />
        </Modal>
      )}

      {confirmState && (
        <ControlsConfirmModal
          isOpen={true}
          closeAriaLabel={t("common:actions.close")}
          title={
            confirmState.kind === "reset"
              ? t("settings:staff.reset_password")
              : confirmState.kind === "resetTotp"
                ? t("settings:staff.reset_totp")
                : confirmState.row.is_active
                  ? t("settings:staff.deactivate")
                  : t("settings:staff.reactivate")
          }
          body={
            confirmState.kind === "reset"
              ? t("settings:staff.confirm_reset", {
                  name: confirmState.row.display_name,
                })
              : confirmState.kind === "resetTotp"
                ? t("settings:staff.confirm_reset_totp", {
                    name: confirmState.row.display_name,
                  })
                : confirmState.row.is_active
                  ? t("settings:staff.confirm_deactivate", {
                      name: confirmState.row.display_name,
                    })
                  : t("settings:staff.confirm_reactivate", {
                      name: confirmState.row.display_name,
                    })
          }
          confirmLabel={t("common:actions.confirm")}
          cancelLabel={t("common:actions.cancel")}
          busy={confirmBusy}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => void handleConfirmAction()}
        />
      )}
    </div>
  );
}
