import { useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import qrcode from "qrcode-generator";

import styles from "./EnrollScreen.module.css";

/** Quiet zone, in modules, that scanners expect around a code. */
const QUIET = 2;

/** One path of 1x1 squares for every dark module. */
function qrPath(text: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (qr.isDark(row, column)) {
        path += `M${column + QUIET} ${row + QUIET}h1v1h-1z`;
      }
    }
  }
  return { size: count + QUIET * 2, path };
}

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
