import type { FormEvent, ReactElement } from "react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { ThemeToggle } from "../../components/ui/ThemeToggle";
import { PASSWORD_MAX, PASSWORD_MIN } from "../enroll/enrollRules";
import {
  captureInviteLink,
  forgetInviteToken,
  readInviteToken,
} from "./inviteLink";
import { platformAuthService } from "./platformAuthService";

type Phase = "password" | "no-token" | "dead-link" | "done";

const phaseNow = (): Phase => (readInviteToken() ? "password" : "no-token");

const TITLES: Record<Phase, string> = {
  password: "Set your password",
  "no-token": "Open the link in your email",
  "dead-link": "This link no longer works",
  done: "Your password is set",
};

const FIELD =
  "w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const LABEL =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-on-surface-variant";
const PRIMARY =
  "block w-full rounded-lg bg-primary px-4 py-2 text-center text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:opacity-60";

/**
 * Where an invited operator's email link lands: they set a password, which
 * activates the account. Two-factor set-up follows at their first sign-in.
 */
export function PlatformInviteScreen(): ReactElement {
  const [phase, setPhase] = useState<Phase>(phaseNow);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The same tab can receive a second link without reloading.
  useEffect(() => {
    const open = (): void => {
      captureInviteLink();
      setPhase(phaseNow());
      setPassword("");
      setRepeat("");
      setError(null);
    };
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const token = readInviteToken();
    if (busy || !token) return;
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      setError(
        `Use between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters for the password.`,
      );
      return;
    }
    if (password !== repeat) {
      setError("The two passwords are not the same.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await platformAuthService.acceptInvitation(
        token,
        password,
      );
      forgetInviteToken();
      setEmail(result.email);
      setPhase("done");
    } catch (failure) {
      const { status, code, message } = failure as Error & {
        status?: number;
        code?: string;
      };
      if (code === "invalid_credential") {
        forgetInviteToken();
        setPhase("dead-link");
      } else if (status && status < 500) {
        // The server's password rules, in its own words.
        setError(message);
      } else {
        setError("LabFlow could not be reached. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main
      className="relative flex min-h-screen items-center justify-center bg-surface px-4"
      style={{
        fontFamily: "'Urbanist', 'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-sm rounded-xl bg-surface-container-lowest p-8 shadow-xl border border-outline-variant/40">
        <div className="mb-6 flex items-center gap-3">
          <img
            src="/logo.svg"
            alt="LabFlow"
            className="h-8 w-8 rounded object-contain"
          />
          <div>
            <h1
              className="text-lg font-bold leading-tight text-on-surface"
              style={{
                fontFamily: "'Plus Jakarta Sans', 'Urbanist', sans-serif",
              }}
            >
              {TITLES[phase]}
            </h1>
            <p className="text-xs text-on-surface-variant">
              LabFlow Platform invitation
            </p>
          </div>
        </div>

        {phase === "password" ? (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="invite-password" className={LABEL}>
                New password
              </label>
              <input
                id="invite-password"
                type="password"
                autoComplete="new-password"
                required
                aria-describedby="invite-password-hint"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={FIELD}
              />
              <p
                id="invite-password-hint"
                className="mt-1 text-xs text-on-surface-variant"
              >
                At least {PASSWORD_MIN} characters. A few unrelated words work
                well.
              </p>
            </div>

            <div>
              <label htmlFor="invite-repeat" className={LABEL}>
                Repeat password
              </label>
              <input
                id="invite-repeat"
                type="password"
                autoComplete="new-password"
                required
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
                className={FIELD}
              />
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
              >
                {error}
              </p>
            ) : null}

            <button type="submit" disabled={busy} className={PRIMARY}>
              {busy ? "Saving…" : "Set password"}
            </button>
          </form>
        ) : (
          <div role="status" className="space-y-4 text-sm text-on-surface">
            {phase === "done" ? (
              <p>
                Sign in as <strong className="break-all">{email}</strong> to set
                up two-factor authentication and finish joining.
              </p>
            ) : phase === "dead-link" ? (
              <p>
                An invitation link works once, for 24 hours. Ask a Super Admin
                to invite you again if you have not set your password yet.
              </p>
            ) : (
              <p>
                This page needs the full link from your invitation email. If you
                reloaded the page, open the link in the email again.
              </p>
            )}
            <Link to="/platform/login" className={PRIMARY}>
              Go to sign in
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
