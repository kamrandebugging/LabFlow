import type { ReactElement } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { qrPath } from "../../lib/qrPath";
import { platformAuthService } from "./platformAuthService";
import { usePlatformAuthStore } from "./platformAuthStore";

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
      className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10"
      style={{
        fontFamily: "'Urbanist', 'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-xl">
        <div className="mb-5 flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-[#0E6B3A]" aria-hidden="true" />
          <div>
            <p
              className="text-lg font-bold leading-tight text-slate-900"
              style={{
                fontFamily: "'Plus Jakarta Sans', 'Urbanist', sans-serif",
              }}
            >
              Enable two-factor authentication
            </p>
            <p className="text-xs text-slate-500">
              Required before any platform action can be performed.
            </p>
          </div>
        </div>

        {backupCodes ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-amber-900">
                  Save these backup codes now
                </p>
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100/70 transition-colors shadow-xs"
                  title="Copy all backup codes"
                >
                  {copiedCodes ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-emerald-700 font-bold">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-amber-800" />
                      <span>Copy codes</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1 text-xs text-amber-800">
                Each code works once. They are shown only on this screen.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-1 font-mono text-xs text-amber-950">
                {backupCodes.map((backupCode) => (
                  <span key={backupCode}>{backupCode}</span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={handleContinue}
              className="w-full rounded-lg bg-[#0E6B3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A522C]"
            >
              I have saved my codes — continue
            </button>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4" noValidate>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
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
                <p className="mt-2 text-xs text-slate-500">Preparing…</p>
              )}
              {secret ? (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">
                    Manual key:{" "}
                    <span className="font-mono text-slate-800 font-medium select-all">
                      {secret}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors shadow-xs"
                    title="Copy manual key"
                  >
                    {copiedKey ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700 font-semibold">
                          Copied
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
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
                className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Code from the app
              </label>
              <input
                id="enroll-code"
                inputMode="numeric"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.4em] focus:border-[#0E6B3A] focus:outline-none focus:ring-1 focus:ring-[#0E6B3A]"
                placeholder="000000"
              />
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={busy || !secret}
              className="w-full rounded-lg bg-[#0E6B3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A522C] disabled:opacity-60"
            >
              {busy ? "Activating…" : "Activate two-factor"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
