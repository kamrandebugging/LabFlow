import type { ReactElement } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { qrPath } from "../../lib/qrPath";
import { platformAuthService } from "./platformAuthService";
import { usePlatformAuthStore } from "./platformAuthStore";
import { ThemeToggle } from "../../components/ui/ThemeToggle";

/**
 * Mandatory TOTP enrolment.
 *
 * Reached automatically after a password-only login: until enrolment is
 * complete every platform write answers 403 totp_required server-side, so the
 * UI offers nothing else.
 */
export function PlatformEnrollScreen(): ReactElement {
  const navigate = useNavigate();
  const platformUser = usePlatformAuthStore((state) => state.platformUser);
  const applySession = usePlatformAuthStore((state) => state.applySession);
  const accessToken = usePlatformAuthStore((state) => state.accessToken);

  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Each request replaces the pending secret on the server, so StrictMode's
  // second effect must reuse the first request instead of racing it.
  const enrolment = useRef<ReturnType<
    typeof platformAuthService.enrollTotp
  > | null>(null);
  const qr = useMemo(
    () => (otpauthUri ? qrPath(otpauthUri) : null),
    [otpauthUri],
  );

  useEffect(() => {
    let cancelled = false;
    enrolment.current ??= platformAuthService.enrollTotp(
      usePlatformAuthStore.getState().accessToken,
    );
    enrolment.current
      .then((result) => {
        if (cancelled) return;
        setSecret(result.secret);
        setOtpauthUri(result.otpauth_uri);
      })
      .catch(() => {
        if (!cancelled)
          setError("Could not start enrolment. Please sign in again.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyKey = () => {
    if (secret) {
      void navigator.clipboard.writeText(secret);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    }
  };

  const handleCopyCodes = () => {
    if (backupCodes) {
      void navigator.clipboard.writeText(backupCodes.join("\n"));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    }
  };

  const handleConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const codes = await platformAuthService.confirmEnrollment(
        code.trim(),
        accessToken,
      );
      setBackupCodes(codes);
    } catch {
      setError(
        "That code did not match. Check the device clock and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleContinue = () => {
    // Reflect the new state locally without needing another login. Not before
    // this click: PlatformGuard leaves this screen as soon as the account is
    // enrolled, and the backup codes are shown only here.
    if (accessToken && platformUser) {
      applySession({
        access: accessToken,
        expires_in: 900,
        user: { ...platformUser, totp_enabled: true },
      });
    }
    navigate("/platform/overview", { replace: true });
  };

  return (
    <div
      className="relative flex min-h-screen items-center justify-center bg-surface px-4 py-10"
      style={{
        fontFamily: "'Urbanist', 'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-lg rounded-2xl bg-surface-container-lowest p-8 shadow-xl border border-outline-variant/40">
        <div className="mb-5 flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-primary" aria-hidden="true" />
          <div>
            <p
              className="text-lg font-bold leading-tight text-on-surface"
              style={{
                fontFamily: "'Plus Jakarta Sans', 'Urbanist', sans-serif",
              }}
            >
              Enable two-factor authentication
            </p>
            <p className="text-xs text-on-surface-variant">
              Required before any platform action can be performed.
            </p>
          </div>
        </div>

        {backupCodes ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-secondary/40 bg-secondary/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-on-surface">
                  Save these backup codes now
                </p>
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors shadow-xs"
                  title="Copy all backup codes"
                >
                  {copiedCodes ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-primary" />
                      <span className="text-primary font-bold">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-on-surface-variant" />
                      <span>Copy codes</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1 text-xs text-on-surface-variant">
                Each code works once. They are shown only on this screen.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-1 font-mono text-xs text-on-surface">
                {backupCodes.map((backupCode) => (
                  <span key={backupCode}>{backupCode}</span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={handleContinue}
              className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90"
            >
              I have saved my codes — continue
            </button>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4" noValidate>
            <div className="rounded-lg border border-outline-variant/60 bg-surface-container-low p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                Add this account to your authenticator
              </p>
              {qr ? (
                <svg
                  className="mx-auto mt-3 h-48 w-48 rounded"
                  viewBox={`0 0 ${qr.size} ${qr.size}`}
                  role="img"
                  aria-label="QR code for your authenticator app"
                  shapeRendering="crispEdges"
                >
                  <rect width={qr.size} height={qr.size} fill="#ffffff" />
                  <path d={qr.path} fill="#151112" />
                </svg>
              ) : (
                <p className="mt-2 text-xs text-on-surface-variant">
                  Preparing…
                </p>
              )}
              {secret ? (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-on-surface-variant">
                    Manual key:{" "}
                    <span className="font-mono text-on-surface font-medium select-all">
                      {secret}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest px-2 py-0.5 text-xs font-medium text-on-surface hover:bg-surface-container hover:text-on-surface transition-colors shadow-xs"
                    title="Copy manual key"
                  >
                    {copiedKey ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-primary" />
                        <span className="text-primary font-semibold">
                          Copied
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-on-surface-variant" />
                        <span>Copy key</span>
                      </>
                    )}
                  </button>
                </div>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="enroll-code"
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-on-surface-variant"
              >
                Code from the app
              </label>
              <input
                id="enroll-code"
                inputMode="numeric"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-center font-mono text-lg tracking-[0.4em] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder="000000"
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

            <button
              type="submit"
              disabled={busy || !secret}
              className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:opacity-60"
            >
              {busy ? "Activating…" : "Activate two-factor"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
