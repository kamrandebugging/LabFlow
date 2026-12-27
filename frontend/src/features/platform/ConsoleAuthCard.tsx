import type { ReactElement, ReactNode } from "react";

import { ThemeToggle } from "../../components/ui/ThemeToggle";

export const AUTH_FIELD =
  "w-full rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
export const AUTH_LABEL =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-on-surface-variant";
export const AUTH_PRIMARY =
  "block w-full rounded-lg bg-primary px-4 py-2 text-center text-sm font-semibold text-on-primary hover:bg-primary/90 disabled:opacity-60";
export const AUTH_LINK =
  "block w-fit text-xs font-semibold text-primary underline-offset-2 hover:underline";

/** The frame of the console pages that are used without being signed in. */
export function ConsoleAuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}): ReactElement {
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
              {title}
            </h1>
            <p className="text-xs text-on-surface-variant">{subtitle}</p>
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}

export function AuthAlert({ message }: { message: string }): ReactElement {
  return (
    <p
      role="alert"
      className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
    >
      {message}
    </p>
  );
}
