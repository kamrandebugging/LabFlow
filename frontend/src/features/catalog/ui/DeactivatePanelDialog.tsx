import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DiagnosticPanel } from "../types";
import { CatalogDialog } from "./CatalogDialog";
import { Notice } from "./CatalogFrame";
import ui from "./catalog.module.css";
import styles from "./CreatePanelDialog.module.css";

/** Asks once. The safe answer has the focus and the backdrop does nothing. */
export function DeactivatePanelDialog({
  panel,
  onClose,
  onConfirm,
}: {
  panel: DiagnosticPanel;
  onClose: () => void;
  /** Resolves to a message when it failed. */
  onConfirm: () => Promise<string | null>;
}): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    const failure = await onConfirm();
    setSaving(false);
    setProblem(failure);
  }

  return (
    <CatalogDialog
      role="alertdialog"
      size="small"
      closeOnBackdrop={false}
      title={t("settings:panels.deactivate_confirm_title")}
      subtitle={
        <bdi dir="ltr">
          {panel.name} ({panel.code})
        </bdi>
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            className={ui.secondary}
          >
            {t("settings:panels.deactivate_cancel")}
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            aria-disabled={saving || undefined}
            className={ui.dangerFill}
          >
            {saving
              ? t("common:actions.saving")
              : t("settings:panels.deactivate_confirm")}
          </button>
        </>
      }
    >
      {problem ? <Notice>{problem}</Notice> : null}
      <p className={styles.confirmBody}>
        {t("settings:panels.deactivate_confirm_body")}
      </p>
    </CatalogDialog>
  );
}
