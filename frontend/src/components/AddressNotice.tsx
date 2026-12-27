import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

/**
 * Said instead of a sign-in page where there is no lab to sign in to: an
 * address no lab has, or LabFlow's own address. It names no lab.
 */
export function AddressNotice({
  kind,
}: {
  kind: "no-lab" | "use-lab";
}): ReactElement {
  const { t } = useTranslation("common");
  const host = window.location.host;

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center text-[color:var(--color-text)]">
      <h1 className="text-2xl font-bold">{t(`address.${kind}.title`)}</h1>
      <p className="max-w-md">
        {t(`address.${kind}.body`)}{" "}
        <bdi dir="ltr" className="font-semibold">
          {kind === "no-lab" ? host : `your-lab.${host}`}
        </bdi>
      </p>
      <p className="max-w-md text-[color:var(--color-text-muted)]">
        {t(`address.${kind}.help`)}
      </p>
      {kind === "use-lab" ? (
        <a href="/" className="underline font-semibold">
          {t("address.home")}
        </a>
      ) : null}
    </main>
  );
}
