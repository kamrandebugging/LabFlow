import type { ReactElement } from "react";
import { Trans, useTranslation } from "react-i18next";

import { patientService } from "../patients/patientService";
import { sampleService } from "../samples/sampleService";
import {
  attention,
  formatCount,
  formatDayCount,
  formatPkr,
  listOpenInvoices,
  outstandingBalance,
  registeredToday,
  shortDate,
} from "./dashboardService";
import {
  Chip,
  Code,
  DashboardDateLine,
  DashboardHeader,
  DashboardLink,
  DataTable,
  ItemList,
  Money,
  Panel,
  ReadState,
  RowLink,
  StatCard,
  TodayRegistrations,
} from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { settled, useDashboardData } from "./useDashboardData";

const ROWS = 6;

async function loadReception(signal: AbortSignal) {
  const [patients, invoices, samples, awaiting] = await Promise.allSettled([
    patientService.listPatients({ signal }),
    listOpenInvoices(signal),
    sampleService.listSamples({ status: "collected" }, signal),
    sampleService.listAwaitingCollection(signal),
  ]);
  const openInvoices = settled(invoices);
  const balances = openInvoices?.map(outstandingBalance) ?? null;
  return {
    todayPatients: registeredToday(settled(patients)),
    openInvoices,
    // One unknown balance makes the total unknown, not smaller.
    outstanding:
      balances === null || balances.includes(null)
        ? null
        : balances.reduce<number>((sum, value) => sum + (value ?? 0), 0),
    collected: settled(samples),
    awaiting: settled(awaiting),
  };
}

export function ReceptionistDashboardScreen(): ReactElement {
  const { t, i18n } = useTranslation("common");
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { data, loading } = useDashboardData(loadReception);
  const outstanding = data?.outstanding ?? null;

  return (
    <div className={styles.page}>
      <DashboardHeader
        title={t("dashboard.reception.title")}
        subtitle={
          <DashboardDateLine
            suffix={t("dashboard.reception.subtitle_suffix")}
          />
        }
        badge={t("dashboard.reception.badge")}
      />

      <div className={styles.stats}>
        <StatCard
          testId="stat-registrations-today"
          label={t("dashboard.stat.registrations_today")}
          value={formatDayCount(data?.todayPatients)}
          loading={loading}
          hint={t("dashboard.hint.registrations_reception")}
          icon="person_add"
        />
        <StatCard
          testId="stat-unpaid-invoices"
          label={t("dashboard.stat.unpaid_invoices")}
          value={formatCount(data?.openInvoices?.length)}
          loading={loading}
          hint={
            loading ? null : outstanding === null ? (
              t("dashboard.stat.outstanding_unavailable")
            ) : (
              <Trans
                i18nKey="dashboard.stat.outstanding"
                values={{ amount: formatPkr(outstanding, lang) }}
                components={{ amt: <Money>{null}</Money> }}
              />
            )
          }
          icon="receipt_long"
          tone={attention(data?.openInvoices?.length, "warning")}
        />
        <StatCard
          testId="stat-awaiting-receipt"
          label={t("dashboard.stat.collected_awaiting_receipt")}
          value={formatCount(data?.collected?.total)}
          loading={loading}
          hint={t("dashboard.hint.collected_awaiting_receipt")}
          icon="science"
        />
        <StatCard
          testId="stat-awaiting-collection"
          label={t("dashboard.stat.awaiting_collection")}
          value={formatCount(data?.awaiting?.total)}
          loading={loading}
          hint={t("dashboard.hint.awaiting_collection")}
          icon="pending"
        />
      </div>

      <div className={styles.columns}>
        <Panel
          title={t("dashboard.panel.today_registrations")}
          subtitle={t("dashboard.panel.today_registrations_subtitle")}
          testId="panel-today-registrations"
          action={
            <DashboardLink to="/patients">
              {t("dashboard.links.open_patients")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.todayPatients}
            loadingText={t("dashboard.loading.registrations")}
            failedText={t("dashboard.unavailable.patients")}
            emptyText={t("dashboard.empty.no_patients_today")}
          >
            {(patients) => <TodayRegistrations patients={patients} />}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.stat.unpaid_invoices")}
          subtitle={t("dashboard.reception.unpaid_subtitle")}
          testId="panel-unpaid-invoices"
          action={
            <DashboardLink to="/invoices">
              {t("dashboard.links.open_invoices")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.openInvoices}
            loadingText={t("dashboard.loading.invoices")}
            failedText={t("dashboard.unavailable.invoices")}
            emptyText={t("dashboard.empty.no_unpaid_invoices")}
          >
            {(invoices) => (
              <DataTable
                columns={[
                  { key: "patient", label: t("dashboard.table.patient") },
                  { key: "mrn", label: t("dashboard.table.mrn") },
                  {
                    key: "balance",
                    label: t("dashboard.table.balance"),
                    end: true,
                  },
                ]}
                rows={invoices.slice(0, ROWS).map((invoice) => ({
                  id: invoice.id,
                  cells: {
                    patient: (
                      <RowLink to={`/invoices/${invoice.id}`}>
                        {invoice.patient_name ?? "—"}
                      </RowLink>
                    ),
                    mrn: <Code>{invoice.patient_mrn ?? "—"}</Code>,
                    balance: (
                      <Money>
                        {formatPkr(outstandingBalance(invoice), lang)}
                      </Money>
                    ),
                  },
                }))}
              />
            )}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.reception.awaiting_receipt_title")}
          subtitle={t("dashboard.reception.awaiting_receipt_subtitle")}
          testId="panel-awaiting-receipt"
          action={
            <DashboardLink to="/samples">
              {t("dashboard.links.open_samples")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.collected?.results}
            loadingText={t("dashboard.loading.sample_handoff")}
            failedText={t("dashboard.unavailable.samples")}
            emptyText={t("dashboard.empty.no_collected_waiting")}
          >
            {(samples) => {
              const shown = samples.slice(0, ROWS);
              const total = data?.collected?.total ?? shown.length;
              return (
                <>
                  <ItemList
                    items={shown.map((sample) => ({
                      id: sample.id,
                      title: (
                        <RowLink to={`/samples/${sample.id}`}>
                          {sample.patient_name}
                        </RowLink>
                      ),
                      meta: <Code>{sample.accession_id}</Code>,
                      end: (
                        <Chip tone="warning">
                          {t("status.sample.collected")}
                        </Chip>
                      ),
                    }))}
                  />
                  {total > shown.length ? (
                    <p className={styles.more}>
                      {t("dashboard.reception.showing_first", {
                        shown: shown.length,
                        total,
                      })}
                    </p>
                  ) : null}
                </>
              );
            }}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.stat.awaiting_collection")}
          subtitle={t("dashboard.reception.awaiting_collection_subtitle")}
          testId="panel-awaiting-collection"
          action={
            <DashboardLink to="/samples/collect/step1">
              {t("dashboard.links.collect_sample")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.awaiting?.results}
            loadingText={t("dashboard.loading.collection_queue")}
            failedText={t("dashboard.unavailable.samples")}
            emptyText={t("dashboard.empty.no_awaiting_collection")}
          >
            {(items) => (
              <ItemList
                items={items.slice(0, ROWS).map((item) => ({
                  id: item.invoice_item_id,
                  title: <bdi>{item.patient_name}</bdi>,
                  meta: (
                    <>
                      <Code>{item.patient_mrn}</Code> ·{" "}
                      <bdi>
                        {item.test_name ?? item.panel_name ?? item.description}
                      </bdi>
                    </>
                  ),
                  end: <Code>{shortDate(item.ordered_at)}</Code>,
                }))}
              />
            )}
          </ReadState>
        </Panel>
      </div>
    </div>
  );
}
