/** How each exception kind reads in the triage queue. No data is made up here:
 * a fact the API does not send is left out. */
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { statusLabel } from "../../lib/format";
import { detail } from "./exceptionModel";
import type { ExceptionItem } from "./types";
import styles from "./ExceptionsScreen.module.css";

export interface ExceptionView {
  title: ReactNode;
  titleNote?: ReactNode;
  subject: ReactNode;
  subjectNote?: ReactNode;
  href: string;
  actionLabel: string;
}

export function describeException(
  item: ExceptionItem,
  t: TFunction<["reports", "common"]>,
): ExceptionView {
  const mrn = detail(item, "patient_mrn");
  const patient = {
    title: item.patient_name ? (
      <bdi>{item.patient_name}</bdi>
    ) : (
      t("reports:triage.no_patient")
    ),
    titleNote: mrn ? <bdi dir="ltr">{mrn}</bdi> : undefined,
  };

  switch (item.kind) {
    case "critical_unacknowledged": {
      const test = detail(item, "test_name");
      return {
        ...patient,
        subject: test ? (
          <>
            <bdi>{test}</bdi>{" "}
            <bdi dir="ltr" className={styles.criticalValue}>
              {detail(item, "value")} {detail(item, "unit")}
            </bdi>
          </>
        ) : (
          <bdi>{item.title}</bdi>
        ),
        subjectNote: t("reports:exceptions.issue_critical"),
        href: `/results/${detail(item, "result_id") || item.reference_id}`,
        actionLabel: t("reports:exceptions.review_result"),
      };
    }
    case "failed_generation": {
      const reason = detail(item, "generation_error");
      return {
        ...patient,
        subject: t("reports:triage.issue_generation"),
        subjectNote: reason ? <bdi>{reason}</bdi> : undefined,
        href: `/reports/${item.reference_id}`,
        actionLabel: t("reports:exceptions.open_report"),
      };
    }
    case "failed_delivery": {
      const channel = detail(item, "channel");
      const contact = detail(item, "contact");
      const reason = detail(item, "last_error");
      return {
        ...patient,
        subject:
          channel === "whatsapp" || channel === "email"
            ? t("reports:triage.issue_delivery_via", {
                channel: t(`reports:list.${channel}`),
              })
            : t("reports:triage.issue_delivery"),
        subjectNote: (
          <>
            {contact ? (
              <bdi dir="ltr">{contact}</bdi>
            ) : (
              t("reports:exceptions.no_destination")
            )}
            {reason ? (
              <>
                {" · "}
                <bdi>{reason}</bdi>
              </>
            ) : null}
          </>
        ),
        href: `/reports/${item.reference_id}`,
        actionLabel: t("reports:exceptions.open_report"),
      };
    }
    case "late_transfer": {
      const from = detail(item, "from_branch");
      const to = detail(item, "to_branch");
      return {
        ...patient,
        subject: t("reports:triage.issue_transfer"),
        subjectNote:
          from && to ? t("reports:triage.route", { from, to }) : undefined,
        href: `/samples/${item.reference_id}`,
        actionLabel: t("reports:exceptions.track_sample"),
      };
    }
    case "stuck_sample":
      return {
        ...patient,
        subject: t("reports:triage.issue_stuck"),
        subjectNote: `${t("common:labels.status")}: ${statusLabel(
          "sample",
          (detail(item, "sample_status") || "pending").toLowerCase(),
          (key) => t(`common:${key}`),
        )}`,
        href: `/samples/${item.reference_id}`,
        actionLabel: t("reports:exceptions.open_sample"),
      };
    case "integration_off":
      return {
        title: <bdi className={styles.service}>{item.reference_code}</bdi>,
        subject: t("reports:triage.issue_service"),
        href: "/settings/integrations",
        actionLabel: t("reports:triage.open_services"),
      };
  }
}
