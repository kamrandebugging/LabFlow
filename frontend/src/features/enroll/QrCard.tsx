import { useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";

import { qrPath } from "../../lib/qrPath";
import styles from "./EnrollScreen.module.css";

/** The authenticator secret as a scannable code and as a key to type. */
export function QrCard({
  secret,
  otpauthUri,
}: {
  secret: string;
  otpauthUri: string;
}): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const [copied, setCopied] = useState(false);
  const { size, path } = useMemo(() => qrPath(otpauthUri), [otpauthUri]);

  const copy = (): void => {
    void navigator.clipboard?.writeText(secret).then(() => setCopied(true));
  };

  return (
    <div className={styles.qrCard}>
      <div className={styles.qrFrame}>
        <svg
          className={styles.qr}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={t("auth:join.qr_alt")}
          shapeRendering="crispEdges"
        >
          <rect width={size} height={size} fill="#ffffff" />
          <path d={path} fill="#151112" />
        </svg>
      </div>
      <div className={styles.keyRow}>
        <code className={styles.key} dir="ltr">
          {secret.match(/.{1,4}/g)?.join(" ")}
        </code>
        <button type="button" className={styles.keyCopy} onClick={copy}>
          {copied ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
          <span>
            {copied ? t("common:toast.copied") : t("auth:join.copy_key")}
          </span>
        </button>
      </div>
      <p className={styles.qrHint}>{t("auth:join.qr_hint")}</p>
    </div>
  );
}
