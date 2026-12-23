import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { VeylaDrawer } from "../patients/VeylaDrawer";
import { Notice, Skeleton } from "./InboxParts";
import { cx } from "./inboxText";
import { inboxService } from "./inboxService";
import type { MessageTemplate } from "./types";
import styles from "./InboxScreen.module.css";

interface Props {
  triggerRef: RefObject<HTMLElement>;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSend: (templateId: string, params: string[]) => void;
}

/** Only templates Meta has approved; staff fill the blanks and see the result. */
export function TemplatePicker({
  triggerRef,
  busy,
  error,
  onClose,
  onSend,
}: Props): JSX.Element {
  const { t } = useTranslation("inbox");
  const [chosen, setChosen] = useState<MessageTemplate | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const templates = useQuery({
    queryKey: ["inbox", "templates"],
    queryFn: ({ signal }) => inboxService.templates(signal),
  });
  const ready = chosen !== null && params.every((value) => value.trim());

  return createPortal(
    <VeylaDrawer
      open
      width="narrow"
      title={t("templates.title")}
      subtitle={t("templates.subtitle")}
      triggerRef={triggerRef}
      onClose={onClose}
      footer={
        <button
          type="button"
          className={styles.primary}
          disabled={!ready || busy}
          onClick={() =>
            chosen &&
            onSend(
              chosen.id,
              params.map((value) => value.trim()),
            )
          }
        >
          {t(busy ? "templates.sending" : "templates.send")}
        </button>
      }
    >
      <div className={styles.drawerStack}>
        {templates.isPending ? (
          <Skeleton rows={3} />
        ) : templates.isError ? (
          <Notice icon="cloud_off" title={t("templates.failed")} />
        ) : templates.data.results.length === 0 ? (
          <Notice icon="description" title={t("templates.empty")} />
        ) : (
          templates.data.results.map((template) => (
            <button
              key={template.id}
              type="button"
              aria-pressed={chosen?.id === template.id}
              className={cx(
                styles.template,
                chosen?.id === template.id && styles.templateChosen,
              )}
              onClick={() => {
                setChosen(template);
                setParams(Array<string>(template.param_count).fill(""));
              }}
            >
              <span className={styles.templateName}>
                <bdi>{template.name}</bdi> · {template.language}
              </span>
              <span dir="auto" className={styles.templateBody}>
                {template === chosen
                  ? fill(template.body, params)
                  : template.body}
              </span>
            </button>
          ))
        )}
        {params.map((value, index) => (
          <label key={index} className={styles.field}>
            <span>{t("templates.blank", { number: index + 1 })}</span>
            <input
              dir="auto"
              value={value}
              maxLength={500}
              onChange={(event) =>
                setParams(
                  params.map((old, i) =>
                    i === index ? event.target.value : old,
                  ),
                )
              }
            />
          </label>
        ))}
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
      </div>
    </VeylaDrawer>,
    document.body,
  );
}

function fill(body: string, params: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (blank, number: string) => params[Number(number) - 1]?.trim() || blank,
  );
}
