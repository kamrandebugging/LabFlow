import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { VeylaToggle } from "../../components/ui/VeylaToggle";
import { messageForError } from "../../lib/errors";
import { formatDate, formatMoney } from "../../lib/format";
import { Icon, Notice, Skeleton } from "./InboxParts";
import { cx, formatNumber } from "./inboxText";
import { inboxService } from "./inboxService";
import type { PanelPatient } from "./types";
import styles from "./InboxScreen.module.css";

export function PatientPanel({
  conversationId,
  onBack,
}: {
  conversationId: string;
  onBack: () => void;
}): JSX.Element {
  const { t } = useTranslation("inbox");
  const patients = useQuery({
    queryKey: ["inbox", "patients", conversationId],
    queryFn: ({ signal }) => inboxService.patients(conversationId, signal),
  });
  const rows = patients.data?.results;
  return (
    <section aria-label={t("patient.label")} className={styles.panel}>
      <header className={styles.panelHead}>
        <button
          type="button"
          className={cx(styles.iconButton, styles.onlyNoPanel)}
          aria-label={t("patient.back")}
          onClick={onBack}
        >
          <Icon name="arrow_back" flip />
        </button>
        <h2 tabIndex={-1} data-view-heading className={styles.panelTitle}>
          {t("patient.title")}
        </h2>
      </header>
      <div className={styles.panelScroll}>
        {rows === undefined ? (
          patients.isError ? (
            <Notice icon="error" title={t("patient.failed")} />
          ) : (
            <Skeleton rows={5} />
          )
        ) : rows.length === 0 ? (
          <Notice icon="person_search" title={t("patient.unknown")}>
            <p>{t("patient.unknown_hint")}</p>
          </Notice>
        ) : (
          <>
            {rows.length > 1 ? (
              <p className={styles.shared}>
                {t("patient.shared", { count: rows.length })}
              </p>
            ) : null}
            {rows.map((patient) => (
              <Patient
                key={patient.id}
                patient={patient}
                conversationId={conversationId}
              />
            ))}
          </>
        )}
      </div>
    </section>
  );
}

function Patient({
  patient,
  conversationId,
}: {
  patient: PanelPatient;
  conversationId: string;
}): JSX.Element {
  const { t, i18n } = useTranslation(["inbox", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const queryClient = useQueryClient();
  const optIn = useMutation({
    mutationFn: (next: boolean) =>
      inboxService.setOptIn(conversationId, patient.id, next),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["inbox", "patients", conversationId],
      }),
  });
  return (
    <article className={styles.patient}>
      <h3 className={styles.patientName}>
        <Link to={`/patients/${patient.id}`}>
          <bdi>{patient.name}</bdi>
        </Link>
      </h3>
      <dl className={styles.facts}>
        <div>
          <dt>MRN</dt>
          <dd>
            <bdi dir="ltr">{patient.mrn}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t("patient.phone")}</dt>
          <dd>
            <bdi dir="ltr">{patient.phone}</bdi>
          </dd>
        </div>
        {patient.whatsapp_numbers.map((number) => (
          <div key={number}>
            <dt>{t("patient.whatsapp_number")}</dt>
            <dd>
              <bdi dir="ltr">{formatNumber(number)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div className={styles.optIn}>
        <div>
          <p className={styles.optInTitle}>{t("patient.opt_in")}</p>
          <p className={styles.hint}>{t("patient.opt_in_hint")}</p>
        </div>
        <VeylaToggle
          checked={patient.opted_in}
          disabled={optIn.isPending}
          label={t("patient.opt_in")}
          onChange={(next) => optIn.mutate(next)}
        />
      </div>
      {optIn.isError ? (
        <p role="alert" className={styles.error}>
          {messageForError(optIn.error, t)}
        </p>
      ) : null}

      <h4 className={styles.sectionTitle}>{t("patient.reports")}</h4>
      {patient.reports.length === 0 ? (
        <p className={styles.hint}>{t("patient.no_reports")}</p>
      ) : (
        <ul className={styles.records}>
          {patient.reports.map((report) => (
            <li key={report.id}>
              <Link to={`/reports/${report.id}`}>
                <bdi dir="ltr">{report.accession_id}</bdi>
              </Link>
              <span>{t(`common:status.report.${report.status}`)}</span>
              <span dir="ltr" className={styles.hint}>
                {formatDate(report.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h4 className={styles.sectionTitle}>{t("patient.invoices")}</h4>
      {patient.invoices.length === 0 ? (
        <p className={styles.hint}>{t("patient.no_invoices")}</p>
      ) : (
        <ul className={styles.records}>
          {patient.invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link to={`/invoices/${invoice.id}`}>
                <bdi className={styles.money}>
                  {formatMoney(invoice.total, lang)}
                </bdi>
              </Link>
              <span>
                {t(
                  invoice.status === "voided"
                    ? "patient.voided"
                    : `common:status.invoice.${invoice.status}`,
                )}
              </span>
              <span dir="ltr" className={styles.hint}>
                {formatDate(invoice.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
