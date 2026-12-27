import { useEffect, type ReactElement } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useAuthStore } from "../features/auth/authStore";
import { roleHome } from "../features/auth/access";
import { usePlatformAuthStore } from "../features/platform/platformAuthStore";
import { isPlatformRoute } from "../i18n";

/**
 * Task 19: an unknown URL shows a real 404 instead of silently bouncing a
 * signed-in user to the login screen. It follows the theme of where it is, and
 * points at a page that exists there.
 */
export function NotFoundScreen({
  onLab = true,
}: {
  /** False on the platform's own address, where no lab screen exists. */
  onLab?: boolean;
}): ReactElement {
  const { t, i18n } = useTranslation("common");
  const { pathname } = useLocation();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const isOperator = usePlatformAuthStore((state) => state.isAuthenticated);
  const restoreOperator = usePlatformAuthStore((state) => state.restore);

  const onConsole = isPlatformRoute(pathname);
  // The console and LabFlow's own pages are English only.
  const say = onLab && !onConsole ? t : i18n.getFixedT("en", "common");

  useEffect(() => {
    if (onConsole) void restoreOperator();
  }, [onConsole, restoreOperator]);

  const [to, label] = onConsole
    ? isOperator
      ? ["/platform/overview", "Go to the platform overview"]
      : ["/platform/login", "Go to platform sign in"]
    : !onLab
      ? ["/", say("address.home")]
      : accessToken && user
        ? [roleHome(user.role), say("not_found.home")]
        : ["/login", say("not_found.login")];

  return (
    <main
      role="main"
      className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center bg-[color:var(--color-bg)] text-[color:var(--color-text)]"
    >
      <p className="text-sm font-bold uppercase tracking-wider text-[color:var(--color-text-muted)]">
        404
      </p>
      <h1 className="text-2xl font-bold">{say("not_found.title")}</h1>
      <p className="text-[color:var(--color-text-muted)]">
        {say("not_found.body")}
      </p>
      <Link to={to} className="underline font-semibold">
        {label}
      </Link>
    </main>
  );
}
