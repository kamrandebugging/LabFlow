import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import styles from "./AuthShell.module.css";

export interface AuthShellProps {
  labName: string;
  /** Small uppercase line above the identity side, e.g. the lab's city. */
  eyebrow?: string;
  /** Extra identity-side content, shown under the tagline. */
  identityExtra?: ReactNode;
  /** Replaces the lab-name block on the identity side (e.g. a QR card). */
  identity?: ReactNode;
  /** Controls pinned to the top corner of the page. */
  controls?: ReactNode;
  /**
   * Plays the error shake on the form panel. It plays when this turns true, so
   * set it back to false before asking for another shake.
   */
  shake?: boolean;
  /** Plays the success exit before the host screen navigates away. */
  exiting?: boolean;
  /** Direct children rise one after another, so pass them unwrapped. */
  children: ReactNode;
}

/** The lab name with its last word in the accent colour. */
function LabName({ name }: { name: string }): ReactElement {
  const cut = name.lastIndexOf(" ");
  return (
    <p className={styles.labName}>
      {cut > 0 ? (
        <>
          {name.slice(0, cut + 1)}
          <span className={styles.labNameAccent}>{name.slice(cut + 1)}</span>
        </>
      ) : (
        name
      )}
    </p>
  );
}

/**
 * Direction A "Mint slab" frame shared by the auth screens. The theme's
 * circular reveal comes from `revealThemeChange`; the shell adds no colour
 * transitions of its own.
 */
export function AuthShell({
  labName,
  eyebrow,
  identityExtra,
  identity,
  controls,
  shake = false,
  exiting = false,
  children,
}: AuthShellProps): ReactElement {
  const { t } = useTranslation("auth");

  return (
    <div className={styles.field}>
      <div className={styles.ghost} aria-hidden="true">
        {labName}
      </div>
      {controls ? <div className={styles.controls}>{controls}</div> : null}
      <div
        className={
          exiting ? `${styles.slab} ${styles.exit}` : (styles.slab ?? "")
        }
      >
        <div className={styles.identity}>
          {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
          {identity ?? (
            <div className={styles.identityBody}>
              <LabName name={labName} />
              <p className={styles.tagline}>{t("shell.tagline")}</p>
              {identityExtra}
              <div className={styles.barcode} aria-hidden="true" />
              <p className={styles.barcodeText}>{t("shell.barcode")}</p>
            </div>
          )}
          <p className={styles.credit}>{t("shell.credit")}</p>
        </div>
        <main
          className={
            shake ? `${styles.panel} ${styles.shake}` : (styles.panel ?? "")
          }
        >
          {/* Narrow screens hide the slab side, so the lab is named here. */}
          <p className={styles.panelLab}>{labName}</p>
          {children}
        </main>
      </div>
    </div>
  );
}

/** Initials tile with a name and a line under it, on the identity side. */
export function IdentityChip({
  mark,
  title,
  detail,
}: {
  mark: ReactNode;
  title: string;
  detail: string;
}): ReactElement {
  return (
    <div className={styles.chip}>
      <span className={styles.chipMark} aria-hidden="true">
        {mark}
      </span>
      <span className={styles.chipText}>
        <strong>
          <bdi>{title}</bdi>
        </strong>
        <span>{detail}</span>
      </span>
    </div>
  );
}
