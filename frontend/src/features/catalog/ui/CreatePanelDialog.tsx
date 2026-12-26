import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { catalogService } from "../catalogService";
import type { DiagnosticPanel, DiagnosticTest } from "../types";
import { CatalogDialog } from "./CatalogDialog";
import { CatalogSearch, Notice } from "./CatalogFrame";
import { describeError, errorCode } from "./catalogErrors";
import { departmentLabel, groupByDepartment } from "./departments";
import type { PanelDraft } from "./drafts";
import { SaveButton, TextField } from "./fields";
import { focusFirstError } from "./focusFirstError";
import { cleanAmount, isAmount } from "./money";
import ui from "./catalog.module.css";
import styles from "./CreatePanelDialog.module.css";

type FieldErrors = Partial<Record<"name" | "code" | "price" | "tests", string>>;

/** Name it, price it, tick its tests. The picked tests stay in view. */
export function CreatePanelDialog({
  draft,
  onDraft,
  tests,
  testsLoading,
  service,
  onClose,
  onCreated,
  onCreatedWithoutPrice,
}: {
  draft: PanelDraft;
  onDraft: (draft: PanelDraft) => void;
  tests: DiagnosticTest[];
  testsLoading: boolean;
  service: typeof catalogService;
  onClose: () => void;
  onCreated: (panel: DiagnosticPanel) => void;
  /** The panel exists but its price was refused. */
  onCreatedWithoutPrice: (name: string) => void;
}): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [search, setSearch] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (change: Partial<PanelDraft>): void => {
    onDraft({ ...draft, ...change });
    // A message goes away once its field is being fixed.
    setErrors((previous) => ({
      ...previous,
      ...("name" in change ? { name: undefined } : {}),
      ...("code" in change ? { code: undefined } : {}),
      ...("price" in change ? { price: undefined } : {}),
      ...("testIds" in change ? { tests: undefined } : {}),
    }));
  };
  const setTests = (testIds: string[]): void => set({ testIds });

  const picked = useMemo(() => {
    const byId = new Map(tests.map((test) => [test.id, test]));
    return draft.testIds.flatMap((id) => byId.get(id) ?? []);
  }, [draft.testIds, tests]);
  const pickedIds = useMemo(() => new Set(draft.testIds), [draft.testIds]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return words
      ? tests.filter((test) =>
          [test.name, test.code, test.category ?? ""].some((value) =>
            value.toLowerCase().includes(words),
          ),
        )
      : tests;
  }, [search, tests]);
  const groups = useMemo(() => groupByDepartment(shown), [shown]);

  function toggle(id: string): void {
    setTests(
      pickedIds.has(id)
        ? draft.testIds.filter((other) => other !== id)
        : [...draft.testIds, id],
    );
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const found: FieldErrors = {};
    if (!draft.name.trim()) found.name = t("settings:panels.error_name");
    if (!draft.code.trim()) found.code = t("settings:panels.error_code");
    if (draft.price.trim() && !isAmount(draft.price))
      found.price = t("settings:catalog.error_price");
    if (draft.testIds.length === 0)
      found.tests = t("settings:panels.error_select");
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstError(formRef.current);
      return;
    }

    setSaving(true);
    try {
      const created = await service.createPanel({
        code: draft.code.trim().toUpperCase(),
        name: draft.name.trim(),
        test_ids: draft.testIds,
        initial_price: cleanAmount(draft.price) || undefined,
        is_active: true,
      });
      onCreated(created);
      return;
    } catch (error) {
      const code = errorCode(error);
      const message = error instanceof Error ? error.message : "";
      const is = (name: string): boolean =>
        code === name || message.includes(name);
      if (is("price_not_saved")) {
        onCreatedWithoutPrice(draft.name.trim());
        return;
      }
      if (is("duplicate_code")) {
        setErrors({ code: t("settings:panels.error_code_taken") });
        focusFirstError(formRef.current);
      } else if (is("empty_panel")) {
        setErrors({ tests: t("settings:panels.error_empty") });
        focusFirstError(formRef.current);
      } else if (is("inactive_component")) {
        setProblem(t("settings:panels.error_inactive"));
      } else {
        setProblem(describeError(error, t, "settings:panels.error_create"));
      }
    }
    setSaving(false);
  }

  return (
    <CatalogDialog
      size="large"
      title={t("settings:panels.create")}
      subtitle={t("settings:panels.create_lead")}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={ui.secondary}>
            {t("common:actions.cancel")}
          </button>
          <SaveButton saving={saving} form={formId}>
            {t("settings:panels.save")}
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
        {problem ? (
          <div className={styles.wide}>
            <Notice>{problem}</Notice>
          </div>
        ) : null}

        <div className={styles.about}>
          <TextField
            label={t("settings:panels.name_label")}
            value={draft.name}
            onValue={(name) => set({ name })}
            placeholder={t("settings:panels.name_placeholder")}
            maxLength={255}
            error={errors.name}
            autoFocusFirst
          />
          <TextField
            label={t("settings:panels.code_label")}
            value={draft.code}
            onValue={(code) => set({ code: code.toUpperCase() })}
            placeholder={t("settings:panels.code_placeholder")}
            maxLength={64}
            dir="ltr"
            error={errors.code}
          />
          <TextField
            label={t("settings:panels.price_label")}
            optional
            figure
            value={draft.price}
            onValue={(price) => set({ price })}
            placeholder={t("settings:panels.price_placeholder")}
            inputMode="decimal"
            dir="ltr"
            error={errors.price}
            hint={t("settings:panels.price_hint")}
          />

          <section aria-labelledby={`${formId}-picked`}>
            <div className={styles.pickedHead}>
              <h3 id={`${formId}-picked`} className={styles.sectionTitle}>
                {t("settings:panels.picked", { count: draft.testIds.length })}
              </h3>
              {picked.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setTests([])}
                  className={ui.quiet}
                >
                  {t("settings:panels.clear_selection")}
                </button>
              ) : null}
            </div>
            {picked.length === 0 ? (
              <p className={ui.hint}>{t("settings:panels.picked_none")}</p>
            ) : (
              <ul className={styles.picked}>
                {picked.map((test) => (
                  <li key={test.id}>
                    <button
                      type="button"
                      onClick={() => toggle(test.id)}
                      aria-label={t("settings:panels.remove_test", {
                        name: test.name,
                      })}
                      className={styles.pickedItem}
                    >
                      <bdi dir="ltr">{test.name}</bdi>
                      <X className={styles.pickedX} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <fieldset
          className={styles.picker}
          aria-describedby={errors.tests ? `${formId}-tests-error` : undefined}
        >
          <legend className={styles.sectionTitle}>
            {t("settings:panels.select_tests")}
          </legend>
          {errors.tests ? (
            <p
              id={`${formId}-tests-error`}
              role="alert"
              className={ui.fieldError}
            >
              {errors.tests}
            </p>
          ) : null}
          <CatalogSearch
            value={search}
            onChange={setSearch}
            label={t("settings:panels.filter_tests_placeholder")}
          />
          {shown.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                setTests([
                  ...new Set([
                    ...draft.testIds,
                    ...shown.map((test) => test.id),
                  ]),
                ])
              }
              className={[ui.quiet, styles.pickAll].join(" ")}
            >
              {t("settings:panels.select_all_visible", { count: shown.length })}
            </button>
          ) : null}

          <div className={styles.options}>
            {testsLoading ? (
              <p className={styles.optionsEmpty} role="status">
                {t("settings:catalog.loading")}
              </p>
            ) : groups.length === 0 ? (
              <p className={styles.optionsEmpty}>
                {t(
                  tests.length === 0
                    ? "settings:panels.no_tests_yet"
                    : "settings:panels.no_tests",
                )}
              </p>
            ) : (
              groups.map((group) => (
                <div
                  key={group.category ?? ""}
                  role="group"
                  aria-label={departmentLabel(group.category, t)}
                >
                  <p className={styles.optionsGroup} aria-hidden="true">
                    {departmentLabel(group.category, t)}
                  </p>
                  {group.tests.map((test) => (
                    <label key={test.id} className={styles.option}>
                      <input
                        type="checkbox"
                        checked={pickedIds.has(test.id)}
                        onChange={() => toggle(test.id)}
                        aria-invalid={errors.tests ? true : undefined}
                        className={styles.checkbox}
                      />
                      <bdi dir="ltr">{test.name}</bdi>
                      <bdi dir="ltr" className={styles.optionCode}>
                        {test.code}
                      </bdi>
                    </label>
                  ))}
                </div>
              ))
            )}
          </div>
        </fieldset>
      </form>
    </CatalogDialog>
  );
}
