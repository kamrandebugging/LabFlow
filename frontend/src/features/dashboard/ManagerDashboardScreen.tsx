import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { billingService } from "../billing/billingService";
import { patientService } from "../patients/patientService";
import { reportsService } from "../reports/reportsService";
import { resultsService } from "../results/resultsService";
import {
  attention,
  fetchSampleStatusCounts,
  formatCount,
  formatDayCount,
  formatPkr,
  registeredToday,
} from "./dashboardService";
import {
  DashboardDateLine,
  DashboardHeader,
  DashboardLink,
  ExceptionSignals,
  Panel,
  ReadState,
  SampleStatusGrid,
  ScopeList,
  StatCard,
  TodayRegistrations,
} from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { StaffPasswordSection } from "./StaffPasswordSection";
import { settled, useDashboardData } from "./useDashboardData";

async function loadManager(signal: AbortSignal) {
  const [patients, invoices, approvals, exceptions, samples] =
    await Promise.allSettled([
      patientService.listPatients({ signal }),
      billingService.listInvoices({ limit: 1, signal }),
      resultsService.getApprovalsQueue(signal),
      reportsService.getExceptions(signal),
      fetchSampleStatusCounts(signal),
    ]);
  return {
    todayPatients: registeredToday(settled(patients)),
    billedToday: settled(invoices)?.daily_total ?? null,
    pendingApprovals: settled(approvals)?.length ?? null,
    exceptions: settled(exceptions)?.counts ?? null,
    samples: settled(samples),
  };
}

export function ManagerDashboardScreen(): ReactElement {
  const { t, i18n } = useTranslation("common");
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { data, loading } = useDashboardData(loadManager);

  return (
    <div className={styles.page}>
      <DashboardHeader
        title={t("dashboard.manager.title")}
        subtitle={
          <DashboardDateLine suffix={t("dashboard.manager.subtitle_suffix")} />
        }
        badge={t("dashboard.manager.badge")}
      />

      <div className={styles.stats}>
        <StatCard
          testId="stat-registrations-today"
          label={t("dashboard.stat.registrations_today")}
          value={formatDayCount(data?.todayPatients)}
          loading={loading}
          hint={t("dashboard.hint.registrations_manager")}
          icon="personal_injury"
        />
        <StatCard
          testId="stat-revenue-today"
          label={t("dashboard.stat.revenue_today")}
          value={formatPkr(data?.billedToday, lang)}
          money
          loading={loading}
          hint={t("dashboard.hint.revenue_today")}
          icon="payments"
        />
        <StatCard
          testId="stat-pending-approvals"
          label={t("dashboard.stat.pending_approvals")}
          value={formatCount(data?.pendingApprovals)}
          loading={loading}
          hint={t("dashboard.hint.pending_approvals")}
          icon="verified"
          tone={attention(data?.pendingApprovals, "warning")}
        />
        <StatCard
          testId="stat-exceptions"
          label={t("dashboard.exceptions")}
          value={formatCount(data?.exceptions?.total)}
          loading={loading}
          hint={t("dashboard.hint.exceptions")}
          icon="warning"
          tone={attention(data?.exceptions?.total, "danger")}
        />
      </div>

      <div className={styles.columnsWide}>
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
          title={t("dashboard.exceptions")}
          subtitle={t("dashboard.manager.triage_subtitle")}
          testId="panel-exceptions"
          action={
            <DashboardLink to="/exceptions">
              {t("dashboard.links.open_exceptions")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.exceptions}
            loadingText={t("dashboard.loading.exception_counts")}
            failedText={t("dashboard.unavailable.exceptions")}
          >
            {(counts) => <ExceptionSignals counts={counts} />}
          </ReadState>
        </Panel>
      </div>

      <div className={styles.columnsWide}>
        <Panel
          title={t("dashboard.samples_by_status")}
          subtitle={t("dashboard.samples.all_time")}
          testId="panel-samples-by-status"
          action={
            <DashboardLink to="/samples">
              {t("dashboard.links.open_samples")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.samples}
            loadingText={t("dashboard.loading.sample_counts")}
            failedText={t("dashboard.unavailable.samples")}
          >
            {(counts) => <SampleStatusGrid counts={counts} />}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.manager.scope_title")}
          subtitle={t("dashboard.manager.scope_subtitle")}
        >
          <ScopeList
            items={[
              { allowed: false, text: t("dashboard.scope.manager_restricted") },
              {
                allowed: false,
                text: t("dashboard.scope.manager_catalog_owner"),
              },
              {
                allowed: false,
                text: t("dashboard.scope.manager_partner_ledger"),
              },
            ]}
          />
        </Panel>
      </div>

      <StaffPasswordSection />
    </div>
  );
}
