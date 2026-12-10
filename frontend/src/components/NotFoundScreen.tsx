import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useAuthStore } from "../features/auth/authStore";
import { roleHome } from "../features/auth/access";

/**
 * Task 19: an unknown URL shows a real 404 instead of silently bouncing a
 * signed-in user to the login screen.
 */
export function NotFoundScreen(): ReactElement {
  const { t } = useTranslation("common");
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const home = accessToken && user ? roleHome(user.role) : "/login";

  return (
    <main
      role="main"
      className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center"
    >
      <p className="text-sm font-bold uppercase tracking-wider opacity-60">
        404
      </p>
      <h1 className="text-2xl font-bold">
        {t("not_found.title", "Page not found")}
      </h1>
      <p className="opacity-70">
        {t("not_found.body", "This page does not exist or has moved.")}
      </p>
      <Link to={home} className="underline font-semibold">
        {accessToken && user
          ? t("not_found.home", "Go to your dashboard")
          : t("not_found.login", "Go to sign in")}
      </Link>
    </main>
  );
}
