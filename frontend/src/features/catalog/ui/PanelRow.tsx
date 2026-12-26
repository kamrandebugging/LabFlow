import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { formatMoney } from "../../../lib/format";
import type { DiagnosticPanel } from "../types";
import { Notice } from "./CatalogFrame";
import { describeError } from "./catalogErrors";
import { SaveButton, TextField } from "./fields";
import { focusFirstError } from "./focusFirstError";
import { cleanAmount, isAmount, sameAmount } from "./money";
import ui from "./catalog.module.css";
import styles from "../TestPanelsScreen.module.css";

const PREVIEW_COUNT = 3;

/** One panel. The row is a button; what it holds opens underneath. */
export function PanelRow({
  panel,
  isOpen,
  onToggle,
  onDeactivate,
  onActivate,
  onPrice,
}: {
  panel: DiagnosticPanel;
  isOpen: boolean;
  onToggle: () => void;
  onDeactivate: () => void;
  onActivate: () => Promise<void>;
  onPrice: (amount: string) => Promise<void>;
}): JSX.Element {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const contentId = useId();
  const [activating, setActivating] = useState(false);
  const tests = panel.tests ?? [];
  const count = tests.length || panel.test_ids?.length || 0;
  const hidden = count - Math.min(PREVIEW_COUNT, tests.length);

  async function activate(): Promise<void> {
    if (activating) return;
    setActivating(true);
    await onActivate();
    setActivating(false);
  }

  return (
    <li
      className={styles.item}
      data-inactive={!panel.is_active || undefined}
      data-testid={`panel-row-${panel.code}`}
    >
      <div className={styles.itemHead}>
        <h2 className={styles.itemTitle}>
          <button
            type="button"
            data-panel-toggle={panel.id}
            aria-expanded={isOpen}
            aria-controls={isOpen ? contentId : undefined}
            onClick={onToggle}
            className={styles.toggle}
          >
            <ChevronDown className={styles.arrow} aria-hidden="true" />
            <span className={styles.identity}>
              <bdi dir="ltr" className={styles.name}>
                {panel.name}
              </bdi>{" "}
              <span className={styles.meta}>
                <bdi dir="ltr">{panel.code}</bdi>{" "}
                {!panel.is_active ? (
                  <span className={ui.chip}>{t("common:status.inactive")}</span>
                ) : null}
              </span>
            </span>{" "}
            <span className={styles.inside}>
              <strong>{t("settings:panels.test_count", { count })}</strong>
              {!isOpen && tests.length > 0 ? (
                <>
                  {": "}
                  {tests.slice(0, PREVIEW_COUNT).map((test, index) => (
                    <span key={test.id}>
                      {index > 0 ? t("settings:ranges.list_separator") : ""}
                      <bdi dir="ltr">{test.name}</bdi>
                    </span>
                  ))}
                  {hidden > 0 ? (
                    <> {t("settings:panels.more", { count: hidden })}</>
                  ) : null}
                </>
              ) : null}
            </span>{" "}
            <span className={styles.priceCell}>
              {panel.price ? (
                <bdi dir="ltr" className={ui.figure}>
                  {formatMoney(panel.price, lang)}
                </bdi>
              ) : (
                <span className={styles.none}>
                  {t("settings:catalog.price_none")}
                </span>
              )}
            </span>
          </button>
        </h2>
        {!panel.is_active ? (
          <button
            type="button"
            onClick={() => void activate()}
            aria-disabled={activating || undefined}
            className={ui.secondary}
          >
            {t("settings:panels.activate")}
            <span className={ui.srOnly}> {panel.name}</span>
          </button>
        ) : null}
      </div>

      {isOpen ? (
        <div id={contentId} className={styles.open}>
          <div>
            <h3 className={styles.openTitle}>
              {t("settings:panels.inside_title")}
            </h3>
            <ul className={styles.tests}>
              {tests.map((test) => (
                <li key={test.id} className={styles.testItem}>
                  <bdi dir="ltr">{test.name}</bdi>{" "}
                  <span className={styles.testCode}>
                    <bdi dir="ltr">{test.code}</bdi>
                    {!test.is_active ? (
                      <>
                        {" "}
                        <span className={ui.chip}>
                          {t("common:status.inactive")}
                        </span>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <PanelPrice price={panel.price ?? null} onPrice={onPrice} />

          {panel.is_active ? (
            <div className={styles.stop}>
              <div className={styles.stopText}>
                <h3 className={styles.stopTitle}>
                  {t("settings:panels.stop_title")}
                </h3>
                <p className={ui.hint}>{t("settings:panels.stop_body")}</p>
              </div>
              <button
                type="button"
                onClick={onDeactivate}
                aria-haspopup="dialog"
                className={ui.danger}
              >
                {t("settings:panels.deactivate")}
                <span className={ui.srOnly}> {panel.name}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function PanelPrice({
  price,
  onPrice,
}: {
  price: string | null;
  onPrice: (amount: string) => Promise<void>;
}): JSX.Element {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);

  function close(): void {
    setValue(null);
    setError(undefined);
    setProblem(null);
    requestAnimationFrame(() => changeRef.current?.focus());
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving || value === null) return;
    if (!isAmount(value)) {
      setError(t("settings:catalog.error_price"));
      focusFirstError(formRef.current);
      return;
    }
    if (sameAmount(value, price)) {
      close();
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await onPrice(cleanAmount(value));
      close();
    } catch (failure) {
      setProblem(describeError(failure, t, "settings:panels.price_failed"));
    }
    setSaving(false);
  }

  if (value === null) {
    return (
      <p className={styles.priceLine}>
        <span>
          {t("settings:panels.price_line")}{" "}
          {price ? (
            <bdi dir="ltr" className={ui.figure}>
              {formatMoney(price, lang)}
            </bdi>
          ) : (
            t("settings:panels.price_missing")
          )}
        </span>
        <button
          type="button"
          ref={changeRef}
          onClick={() => setValue(price ?? "")}
          className={ui.secondary}
        >
          {t(
            price
              ? "settings:panels.price_change"
              : "settings:panels.price_set",
          )}
        </button>
      </p>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      {problem ? <Notice>{problem}</Notice> : null}
      <div className={styles.priceForm}>
        <TextField
          label={t("settings:panels.price_label")}
          value={value}
          onValue={(next) => {
            setValue(next);
            setError(undefined);
          }}
          inputMode="decimal"
          dir="ltr"
          figure
          autoFocus
          error={error}
        />
        <SaveButton saving={saving}>
          {t("settings:panels.price_save")}
        </SaveButton>
        <button type="button" onClick={close} className={ui.secondary}>
          {t("common:actions.cancel")}
        </button>
      </div>
    </form>
  );
}
