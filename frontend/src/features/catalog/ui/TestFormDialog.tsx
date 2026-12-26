import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { catalogService } from "../catalogService";
import type { DiagnosticTest, TestUpdateInput } from "../types";
import { CatalogDialog } from "./CatalogDialog";
import { Notice } from "./CatalogFrame";
import { describeError, errorCode } from "./catalogErrors";
import { departmentLabel } from "./departments";
import type { TestDraft } from "./drafts";
import { SaveButton, TextField } from "./fields";
import { focusFirstError } from "./focusFirstError";
import { cleanAmount, isAmount, sameAmount } from "./money";
import ui from "./catalog.module.css";
import styles from "./TestFormDialog.module.css";

/** Select value for "type a new department". Never sent to the server. */
const NEW_DEPARTMENT = "__new_department__";

type FieldErrors = Partial<
  Record<"name" | "code" | "newDepartment" | "price", string>
>;

interface TestFormDialogProps {
  /** The test being edited; leave out to add one. */
  test?: DiagnosticTest;
  draft: TestDraft;
  onDraft: (draft: TestDraft) => void;
  suggestedDepartment: string | null;
  departments: { own: string[]; common: string[] };
  service: typeof catalogService;
  onClose: () => void;
  onAdded: (test: DiagnosticTest) => void;
  /** The test exists but its price was refused. */
  onAddedWithoutPrice: (name: string) => void;
  onUpdated: (test: DiagnosticTest, message: string) => void;
  /** Something was saved but the popup stays open: re-read the list. */
  onPartlySaved: () => void;
}

/** Add a test, or change one. Same fields, so it is learned once. */
export function TestFormDialog({
  test,
  draft,
  onDraft,
  suggestedDepartment,
  departments,
  service,
  onClose,
  onAdded,
  onAddedWithoutPrice,
  onUpdated,
  onPartlySaved,
}: TestFormDialogProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const formId = useId();
  const departmentId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const stopRef = useRef<HTMLButtonElement>(null);

  const department = draft.department ?? suggestedDepartment ?? "";
  const isNewDepartment = department === NEW_DEPARTMENT;
  const set = (change: Partial<TestDraft>): void => {
    onDraft({ ...draft, ...change });
    // A message goes away once its field is being fixed.
    setErrors((previous) => {
      const next = { ...previous };
      for (const key of Object.keys(change))
        delete next[key as keyof FieldErrors];
      return next;
    });
  };

  function check(): FieldErrors {
    const found: FieldErrors = {};
    if (!draft.name.trim()) found.name = t("settings:catalog.error_name");
    if (!draft.code.trim()) found.code = t("settings:catalog.error_code");
    if (isNewDepartment && !draft.newDepartment.trim())
      found.newDepartment = t("settings:catalog.error_department");
    if (draft.price.trim() && !isAmount(draft.price))
      found.price = t("settings:catalog.error_price");
    else if (test?.price && !draft.price.trim())
      found.price = t("settings:catalog.error_price_removed");
    return found;
  }

  async function add(category: string | null): Promise<void> {
    try {
      const created = await service.createTest({
        code: draft.code.trim().toUpperCase(),
        name: draft.name.trim(),
        category,
        unit: draft.unit.trim() || null,
        initial_price: cleanAmount(draft.price) || undefined,
      });
      onAdded(created);
    } catch (error) {
      const code = errorCode(error);
      if (code === "price_not_saved") {
        onAddedWithoutPrice(draft.name.trim());
        return;
      }
      if (code === "duplicate_code") {
        setErrors({ code: t("settings:catalog.error_code_taken") });
        focusFirstError(formRef.current);
        return;
      }
      setProblem(describeError(error, t, "settings:catalog.error_create"));
    }
  }

  async function change(
    current: DiagnosticTest,
    category: string | null,
  ): Promise<void> {
    const changes: TestUpdateInput = {};
    if (draft.name.trim() !== current.name) changes.name = draft.name.trim();
    if (category !== (current.category || null)) changes.category = category;
    const unit = draft.unit.trim() || null;
    if (unit !== (current.unit || null)) changes.unit = unit;
    const newPrice = sameAmount(draft.price, current.price)
      ? null
      : cleanAmount(draft.price);

    let updated = current;
    try {
      if (Object.keys(changes).length > 0) {
        updated = {
          ...current,
          ...(await service.updateTest(current.id, changes)),
        };
      }
    } catch (error) {
      setProblem(describeError(error, t, "settings:catalog.error_update"));
      return;
    }
    if (newPrice) {
      try {
        await service.setTestPrice(current.id, { amount: newPrice });
        updated = { ...updated, price: newPrice, is_panel_only: false };
      } catch {
        // The rest is saved; say which part is not, so it is not typed twice.
        setProblem(t("settings:catalog.error_price_save"));
        onPartlySaved();
        return;
      }
    }
    onUpdated(updated, t("settings:catalog.toast_updated"));
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const found = check();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstError(formRef.current);
      return;
    }
    const category =
      (isNewDepartment ? draft.newDepartment : department).trim() || null;
    setSaving(true);
    await (test ? change(test, category) : add(category));
    setSaving(false);
  }

  async function setActive(isActive: boolean): Promise<void> {
    if (!test || saving) return;
    setProblem(null);
    setSaving(true);
    try {
      const saved = await service.updateTest(test.id, { is_active: isActive });
      onUpdated(
        { ...test, ...saved },
        t(
          isActive
            ? "settings:catalog.toast_activated"
            : "settings:catalog.toast_deactivated",
        ),
      );
    } catch (error) {
      setProblem(describeError(error, t, "settings:catalog.error_update"));
    }
    setSaving(false);
  }

  const panelCodes = test?.panel_codes ?? [];

  return (
    <CatalogDialog
      title={t(
        test ? "settings:catalog.edit_title" : "settings:catalog.add_title",
      )}
      subtitle={
        test ? (
          <bdi dir="ltr">
            {test.name} ({test.code})
          </bdi>
        ) : (
          t("settings:catalog.add_subtitle")
        )
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={ui.secondary}>
            {t("common:actions.cancel")}
          </button>
          <SaveButton saving={saving} form={formId}>
            {t(
              test ? "settings:catalog.save_edit" : "settings:catalog.save_new",
            )}
          </SaveButton>
        </>
      }
    >
      <form
        id={formId}
        ref={formRef}
        noValidate
        onSubmit={(event) => void submit(event)}
        className={styles.form}
      >
        {problem ? <Notice>{problem}</Notice> : null}

        <TextField
          label={t("settings:catalog.name_label")}
          value={draft.name}
          onValue={(name) => set({ name })}
          placeholder={t("settings:catalog.name_placeholder")}
          maxLength={255}
          error={errors.name}
          autoFocusFirst
        />

        <div className={styles.pair}>
          <TextField
            label={t("settings:catalog.code_label")}
            value={draft.code}
            onValue={(code) => set({ code: code.toUpperCase() })}
            placeholder={t("settings:catalog.code_placeholder")}
            maxLength={64}
            dir="ltr"
            readOnly={Boolean(test)}
            error={errors.code}
            hint={t(
              test
                ? "settings:catalog.code_fixed_hint"
                : "settings:catalog.code_hint",
            )}
          />
          <div className={ui.field}>
            <label htmlFor={departmentId} className={ui.label}>
              {t("settings:catalog.dept_label")}
            </label>
            <select
              id={departmentId}
              value={department}
              onChange={(event) => set({ department: event.target.value })}
              className={ui.input}
            >
              <option value="">{t("settings:catalog.no_department")}</option>
              {departments.own.length > 0 ? (
                <optgroup label={t("settings:catalog.dept_group_own")}>
                  {departments.own.map((name) => (
                    <option key={name} value={name}>
                      {departmentLabel(name, t)}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label={t("settings:catalog.dept_group_common")}>
                {departments.common.map((name) => (
                  <option key={name} value={name}>
                    {departmentLabel(name, t)}
                  </option>
                ))}
              </optgroup>
              <option value={NEW_DEPARTMENT}>
                {t("settings:catalog.dept_other")}
              </option>
            </select>
          </div>
        </div>

        {isNewDepartment ? (
          <TextField
            label={t("settings:catalog.dept_new_label")}
            value={draft.newDepartment}
            onValue={(newDepartment) => set({ newDepartment })}
            maxLength={128}
            error={errors.newDepartment}
          />
        ) : null}

        <div className={styles.pair}>
          <TextField
            label={t("settings:catalog.unit_label")}
            optional
            value={draft.unit}
            onValue={(unit) => set({ unit })}
            placeholder={t("settings:catalog.unit_placeholder")}
            maxLength={64}
            dir="ltr"
            hint={t("settings:catalog.unit_hint")}
          />
          <TextField
            label={t("settings:catalog.price_label")}
            optional={!test?.price}
            figure
            value={draft.price}
            onValue={(price) => set({ price })}
            placeholder={t("settings:catalog.price_placeholder")}
            inputMode="decimal"
            dir="ltr"
            error={errors.price}
            hint={t(
              test
                ? "settings:catalog.price_edit_hint"
                : "settings:catalog.price_hint",
            )}
          />
        </div>
      </form>

      {test ? (
        <section className={styles.stop} aria-labelledby={`${formId}-stop`}>
          <div className={styles.stopText}>
            <h3 id={`${formId}-stop`} className={styles.stopTitle}>
              {t(
                test.is_active
                  ? "settings:catalog.stop_title"
                  : "settings:catalog.resume_title",
              )}
            </h3>
            <p className={ui.hint}>
              {t(
                test.is_active
                  ? "settings:catalog.stop_body"
                  : "settings:catalog.resume_body",
              )}
              {test.is_active && panelCodes.length > 0 ? (
                <>
                  {" "}
                  {t("settings:catalog.stop_panels", {
                    codes: panelCodes.join(", "),
                  })}
                </>
              ) : null}
            </p>
          </div>
          {!test.is_active ? (
            <button
              type="button"
              onClick={() => void setActive(true)}
              className={ui.secondary}
            >
              {t("settings:catalog.activate")}
            </button>
          ) : confirmingStop ? (
            <div className={styles.stopConfirm}>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setConfirmingStop(false);
                  requestAnimationFrame(() => stopRef.current?.focus());
                }}
                className={ui.secondary}
              >
                {t("settings:catalog.stop_cancel")}
              </button>
              <button
                type="button"
                onClick={() => void setActive(false)}
                className={ui.dangerFill}
              >
                {t("settings:catalog.stop_confirm")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              ref={stopRef}
              onClick={() => setConfirmingStop(true)}
              className={ui.danger}
            >
              {t("settings:catalog.deactivate")}
            </button>
          )}
        </section>
      ) : null}
    </CatalogDialog>
  );
}
