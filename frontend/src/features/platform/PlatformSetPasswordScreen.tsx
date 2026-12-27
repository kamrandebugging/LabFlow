import type { FormEvent, ReactElement, ReactNode } from "react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { PASSWORD_MAX, PASSWORD_MIN } from "../enroll/enrollRules";
import {
  AUTH_FIELD,
  AUTH_LABEL,
  AUTH_LINK,
  AUTH_PRIMARY,
  AuthAlert,
  ConsoleAuthCard,
} from "./ConsoleAuthCard";
import { inviteLink, operatorResetLink, type EmailLink } from "./emailLinks";
import { platformAuthService } from "./platformAuthService";

type Phase = "password" | "no-token" | "dead-link" | "done";

interface SetPasswordProps {
  link: EmailLink;
  subtitle: string;
  /** Sends the password; resolves to what the last step should say. */
  save: (token: string, password: string) => Promise<ReactNode>;
  noToken: ReactNode;
  deadLink: ReactNode;
}

const TITLES: Record<Phase, string> = {
  password: "Set your password",
  "no-token": "Open the link in your email",
  "dead-link": "This link no longer works",
  done: "Your password is set",
};

/** How the server says that a link is used up, replaced or expired. */
const DEAD_LINK_CODES = ["invalid_credential", "invalid_reset_token"];

/** Where an emailed operator link lands: one new password, then sign-in. */
function SetPasswordScreen({
  link,
  subtitle,
  save,
  noToken,
  deadLink,
}: SetPasswordProps): ReactElement {
  const [phase, setPhase] = useState<Phase>(() =>
    link.read() ? "password" : "no-token",
  );
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [result, setResult] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The same tab can receive a second link without reloading.
  useEffect(() => {
    const open = (): void => {
      link.capture();
      setPhase(link.read() ? "password" : "no-token");
      setPassword("");
      setRepeat("");
      setError(null);
    };
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [link]);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const token = link.read();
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
      setResult(await save(token, password));
      link.forget();
      setPhase("done");
    } catch (failure) {
      const { status, code, message } = failure as Error & {
        status?: number;
        code?: string;
      };
      if (code && DEAD_LINK_CODES.includes(code)) {
        link.forget();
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
    <ConsoleAuthCard title={TITLES[phase]} subtitle={subtitle}>
      {phase === "password" ? (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="new-password" className={AUTH_LABEL}>
              New password
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              aria-describedby="new-password-hint"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={AUTH_FIELD}
            />
            <p
              id="new-password-hint"
              className="mt-1 text-xs text-on-surface-variant"
            >
              At least {PASSWORD_MIN} characters. A few unrelated words work
              well.
            </p>
          </div>

          <div>
            <label htmlFor="repeat-password" className={AUTH_LABEL}>
              Repeat password
            </label>
            <input
              id="repeat-password"
              type="password"
              autoComplete="new-password"
              required
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
              className={AUTH_FIELD}
            />
          </div>

          {error ? <AuthAlert message={error} /> : null}

          <button type="submit" disabled={busy} className={AUTH_PRIMARY}>
            {busy ? "Saving…" : "Set password"}
          </button>
        </form>
      ) : (
        <div role="status" className="space-y-4 text-sm text-on-surface">
          {phase === "done"
            ? result
            : phase === "dead-link"
              ? deadLink
              : noToken}
          <Link to="/platform/login" className={AUTH_PRIMARY}>
            Go to sign in
          </Link>
        </div>
      )}
    </ConsoleAuthCard>
  );
}

/**
 * An invited operator's link: the password activates the account. Two-factor
 * set-up follows at their first sign-in.
 */
export function PlatformInviteScreen(): ReactElement {
  return (
    <SetPasswordScreen
      link={inviteLink}
      subtitle="LabFlow Platform invitation"
      save={async (token, password) => {
        const { email } = await platformAuthService.acceptInvitation(
          token,
          password,
        );
        return (
          <p>
            Sign in as <strong className="break-all">{email}</strong> to set up
            two-factor authentication and finish joining.
          </p>
        );
      }}
      noToken={
        <p>
          This page needs the full link from your invitation email. If you
          reloaded the page, open the link in the email again.
        </p>
      }
      deadLink={
        <p>
          An invitation link works once, for 24 hours. Ask a Super Admin to
          invite you again if you have not set your password yet.
        </p>
      }
    />
  );
}

const askAgain = (
  <Link to="/platform/forgot-password" className={AUTH_LINK}>
    Ask for a new link
  </Link>
);

/** An operator's reset link. Two-factor sign-in stays as it was. */
export function PlatformResetPasswordScreen(): ReactElement {
  return (
    <SetPasswordScreen
      link={operatorResetLink}
      subtitle="LabFlow Platform password reset"
      save={async (token, password) => {
        await platformAuthService.confirmPasswordReset(token, password);
        return (
          <p>
            Your account was signed out everywhere. Sign in with the new
            password. Your two-factor authentication has not changed.
          </p>
        );
      }}
      noToken={
        <>
          <p>
            This page needs the full link from your reset email. If you reloaded
            the page, open the link in the email again.
          </p>
          {askAgain}
        </>
      }
      deadLink={
        <>
          <p>
            A reset link works once, for 60 minutes, and stops working when you
            ask for a newer one.
          </p>
          {askAgain}
        </>
      }
    />
  );
}
