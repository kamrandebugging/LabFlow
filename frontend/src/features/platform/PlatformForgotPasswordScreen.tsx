import type { FormEvent, ReactElement } from "react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import {
  AUTH_FIELD,
  AUTH_LABEL,
  AUTH_LINK,
  AUTH_PRIMARY,
  AuthAlert,
  ConsoleAuthCard,
} from "./ConsoleAuthCard";
import { platformAuthService } from "./platformAuthService";

/**
 * Asks for a reset link. The server gives the same answer whether or not the
 * account exists, and so does this page.
 */
export function PlatformForgotPasswordScreen(): ReactElement {
  const typed = (useLocation().state as { email?: string } | null)?.email;
  const [email, setEmail] = useState(typed ?? "");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (!/^\S+@\S+$/.test(email.trim())) {
      setError("Enter the email address you sign in with.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await platformAuthService.requestPasswordReset(email.trim());
      setSent(true);
    } catch {
      setError("LabFlow could not be reached. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConsoleAuthCard
      title={sent ? "Check your email" : "Forgot your password?"}
      subtitle="LabFlow Platform password reset"
    >
      {sent ? (
        <div role="status" className="space-y-4 text-sm text-on-surface">
          <p>
            If <strong className="break-all">{email.trim()}</strong> belongs to
            an active operator, a reset link is on its way. It works once, for
            60 minutes.
          </p>
          <p className="text-xs text-on-surface-variant">
            No email after a few minutes? Check the address and your spam
            folder. If you have already asked several times, wait an hour before
            you try again.
          </p>
          <Link to="/platform/login" className={AUTH_PRIMARY}>
            Go to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="forgot-email" className={AUTH_LABEL}>
              Operator email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={AUTH_FIELD}
            />
          </div>

          {error ? <AuthAlert message={error} /> : null}

          <button type="submit" disabled={busy} className={AUTH_PRIMARY}>
            {busy ? "Sending…" : "Email me a reset link"}
          </button>
          <Link to="/platform/login" className={AUTH_LINK}>
            Back to sign in
          </Link>
        </form>
      )}
    </ConsoleAuthCard>
  );
}
