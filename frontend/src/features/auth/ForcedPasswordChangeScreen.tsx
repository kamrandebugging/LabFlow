import type { ReactElement } from "react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useAuthStore } from "./authStore";
import { needsTotpEnrolment, roleHome } from "./access";
import { accountService, AccountApiError } from "../settings/accountService";

/**
 * Full-screen gate for a temporary-password session.
 *
 * The backend refuses business endpoints while `password_is_temporary` is true
 * (S7); this screen is the only route the user can meaningfully use. It is not
 * dismissible, unlike the old warning modal.
 */
export function ForcedPasswordChangeScreen(): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const setSession = useAuthStore((state) => state.setSession);
  const logout = useAuthStore((state) => state.logout);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 12) {
      setError(t("auth:forced.err_min"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("auth:forced.err_match"));
      return;
    }
    setBusy(true);
    try {
      await accountService.changePassword(currentPassword, newPassword);
      if (user) {
        setSession(accessToken ?? "", {
          ...user,
          must_change_password: false,
        });
      }
      if (needsTotpEnrolment(user?.role, user?.totp_enabled)) {
        navigate("/login/enroll", { replace: true });
      } else {
        navigate(roleHome(user?.role), { replace: true });
      }
    } catch (err: unknown) {
      setError(
        err instanceof AccountApiError
          ? t("auth:forced.err_change")
          : t("auth:forced.err_change"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--color-well)] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[color:var(--color-border)] bg-[var(--color-surface)] p-6 shadow-lg">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-warning-tint)]">
            <span className="material-symbols-outlined text-[24px] text-[color:var(--color-warning)]">
              lock
            </span>
          </span>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[color:var(--color-text)]">
              {t("auth:forced.title")}
            </h1>
            <p className="mt-1 text-sm text-[color:var(--color-body)]">
              {t("auth:forced.subtitle")}
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[color:var(--color-body)]">
              {t("auth:forced.current")}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm focus:border-[color:var(--ring-color)] focus:outline-none focus:ring-1 focus:ring-[color:var(--ring-color)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[color:var(--color-body)]">
              {t("auth:forced.new")}
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm focus:border-[color:var(--ring-color)] focus:outline-none focus:ring-1 focus:ring-[color:var(--ring-color)]"
            />
            <p className="mt-1 text-[11px] text-[color:var(--color-text-muted)]">
              {t("auth:forced.min")}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[color:var(--color-body)]">
              {t("auth:forced.confirm")}
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-[color:var(--color-border)] px-3 py-2 text-sm focus:border-[color:var(--ring-color)] focus:outline-none focus:ring-1 focus:ring-[color:var(--ring-color)]"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[color:var(--color-danger-border)] bg-[var(--color-danger-tint)] px-3 py-2 text-xs text-[color:var(--color-danger)]"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                void logout().then(() => navigate("/login", { replace: true }));
              }}
              className="text-xs font-semibold text-[color:var(--color-text-muted)] hover:text-[color:var(--color-danger)]"
            >
              {t("auth:forced.sign_out")}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[var(--color-veyla-worst-bg)] px-5 py-2.5 text-sm font-semibold text-[color:var(--color-veyla-worst-text)] hover:opacity-90 disabled:opacity-60"
            >
              {busy ? t("common:actions.saving") : t("auth:forced.save")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
