import type { ReactElement, ReactNode } from "react";

import styles from "./AuthShell.module.css";

export interface AuthShellProps {
  labName: string;
  branchName?: string;
  /** Extra identity-side content, shown under the branch name. */
  identityExtra?: ReactNode;
  /**
   * Plays the error shake on the form panel. It plays when this turns true, so
   * set it back to false before asking for another shake.
   */
  shake?: boolean;
  /** Direct children rise one after another, so pass them unwrapped. */
  children: ReactNode;
}

/**
 * Direction A "Mint slab" frame shared by the auth screens. The theme's
 * circular reveal comes from `revealThemeChange`; the shell adds no colour
 * transitions of its own.
 */
export function AuthShell({
  labName,
  branchName,
  identityExtra,
  shake = false,
  children,
}: AuthShellProps): ReactElement {
  return (
    <div className={styles.field}>
      <div className={styles.ghost} aria-hidden="true">
        {labName}
      </div>
      <div className={styles.slab}>
        <div className={styles.identity}>
          <div className={styles.identityBody}>
            <p className={styles.labName}>{labName}</p>
            {branchName ? (
              <p className={styles.branchName}>{branchName}</p>
            ) : null}
            {identityExtra}
          </div>
          <p className={styles.credit}>Software by LabFlow</p>
        </div>
        <main
          className={
            shake ? `${styles.panel} ${styles.shake}` : (styles.panel ?? "")
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
