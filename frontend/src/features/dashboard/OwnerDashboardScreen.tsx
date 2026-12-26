import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { useAuthStore } from "../auth/authStore";
import type { InvoiceSummary } from "../billing/types";
import { useFeature } from "../layout/labStatus";
import { partnersService } from "../partners/partnersService";
import { reportsService } from "../reports/reportsService";
import { resultsService } from "../results/resultsService";
import { ChecksPerDayPanel } from "./ChecksPerDayPanel";
import {
  ActionLink,
  Chip,
  Code,
  DashboardDateLine,
  DashboardHeader,
  DashboardLink,
  EmptyState,
  ExceptionSignals,
  ItemList,
  Panel,
  ReadState,
  ReviewQueueRing,
  RowLink,
  SampleStatusGrid,
  StatCard,
} from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { StaffPasswordSection } from "./StaffPasswordSection";
import {
  attention,
  criticalFirst,
  fetchSampleStatusCounts,
  formatCount,
  formatPkr,
  isTodayInPkt,
  listAllInvoices,
} from "./dashboardService";
import { settled, useDashboardData } from "./useDashboardData";

interface TodayBilling {
  count: number;
  invoiced: number;
  /** Null when a row does not say what was paid: a dash, never a guess. */
  collected: number | null;
}

/** Today's invoices, leaving out cancelled ones as the server totals do. */
function todayBilling(invoices: InvoiceSummary[]): TodayBilling {
  const today = invoices.filter(
    (invoice) =>
      isTodayInPkt(invoice.created_at) &&
      !["cancelled", "voided"].includes(invoice.status),
  );
  const paid = today.map((invoice) =>
    Number.parseFloat(invoice.net_paid ?? ""),
  );
  return {
    count: today.length,
    invoiced: today.reduce(
      (sum, invoice) => sum + Number.parseFloat(invoice.total || "0"),
      0,
    ),
    collected: paid.some(Number.isNaN)
      ? null
      : paid.reduce((sum, value) => sum + value, 0),
  };
}

async function loadOwner(signal: AbortSignal) {
  const [invoices, samples, approvals, settlements, exceptions] =
    await Promise.allSettled([
      listAllInvoices({ signal }),
      fetchSampleStatusCounts(signal),
      resultsService.getApprovalsQueue(signal),
      partnersService.getSettlements({ status: "draft", signal }),
      reportsService.getExceptions(signal),
    ]);
  const rows = settled(invoices);
  return {
    billing: rows ? todayBilling(rows) : null,
    samples: settled(samples),
    approvals: settled(approvals),
    drafts: settled(settlements)?.results.length ?? null,
    exceptions: settled(exceptions)?.counts ?? null,
  };
}

export function OwnerDashboardScreen(): ReactElement {
  const { t, i18n } = useTranslation("common");
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const user = useAuthStore((state) => state.user);
  const analyticsOn = useFeature("advanced_analytics");
  const settlementsOn = useFeature("settlements");
  const { data, loading } = useDashboardData(loadOwner);

  const name = user?.display_name || user?.name || t("role.owner");
  const pending = data?.approvals?.length ?? null;

  return (
    <div className={styles.page}>
      <DashboardHeader
        title={t("dashboard.owner.title")}
        subtitle={
          <DashboardDateLine
            prefix={<bdi>{t("dashboard.owner.welcome", { name })}</bdi>}
          />
        }
        actions={
          <>
            <ActionLink to="/reports" icon="lab_profile">
              {t("dashboard.owner.open_reports")}
            </ActionLink>
            <ActionLink to="/samples/collect/step1" icon="colorize" primary>
              {t("dashboard.owner.start_check")}
            </ActionLink>
          </>
        }
      />

      <div className={styles.stats}>
        <StatCard
          testId="kpi-invoices-count"
          label={t("dashboard.owner.invoices_label")}
          value={formatCount(data?.billing?.count)}
          loading={loading}
          hint={t("dashboard.owner.invoices_hint")}
          icon="receipt_long"
        />
        <StatCard
          testId="kpi-invoiced-total"
          label={t("dashboard.owner.invoiced_total")}
          value={formatPkr(data?.billing?.invoiced, lang)}
          loading={loading}
          hint={t("dashboard.owner.invoiced_hint")}
          icon="payments"
        />
        <StatCard
          testId="kpi-collections-today"
          label={t("dashboard.owner.collections_today")}
          value={formatPkr(data?.billing?.collected, lang)}
          loading={loading}
          hint={t("dashboard.owner.collections_hint")}
          icon="account_balance_wallet"
        />
        <StatCard
          testId="kpi-pending-approvals"
          label={t("dashboard.stat.pending_approvals")}
          value={formatCount(pending)}
          loading={loading}
          hint={t("dashboard.owner.pending_hint")}
          icon="verified"
          tone={attention(pending, "warning")}
        />
      </div>

      {analyticsOn ? <ChecksPerDayPanel /> : null}

      <div className={`${styles.columnsWide} ${styles.narrowFirst}`}>
        <Panel
          title={t("dashboard.queue.title")}
          subtitle={t("dashboard.queue.subtitle")}
        >
          <ReadState
            loading={loading}
            data={data?.approvals}
            loadingText={t("dashboard.loading.approvals")}
            failedText={t("dashboard.unavailable.approvals")}
          >
            {(queue) => {
              const critical = queue.filter((item) => item.is_critical).length;
              return (
                <ReviewQueueRing
                  critical={critical}
                  routine={queue.length - critical}
                />
              );
            }}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.queue.next_title")}
          subtitle={t("dashboard.queue.next_subtitle")}
          action={
            <DashboardLink to="/results/approvals">
              {t("dashboard.links.open_approvals")}
            </DashboardLink>
          }
        >
          <ReadState
            loading={loading}
            data={data?.approvals}
            loadingText={t("dashboard.loading.approvals")}
            failedText={t("dashboard.unavailable.approvals")}
            emptyText={t("dashboard.queue.clear")}
          >
            {(queue) => (
              <ItemList
                items={criticalFirst(queue)
                  .slice(0, 4)
                  .map((item) => ({
                    id: item.result_id,
                    title: (
                      <span className={styles.withChip}>
                        <RowLink to={`/results/${item.result_id}`}>
                          {item.patient_name}
                        </RowLink>
                        {item.is_critical ? (
                          <Chip tone="danger">
                            {t("dashboard.critical_badge")}
                          </Chip>
                        ) : null}
                      </span>
                    ),
                    meta: (
                      <>
                        <bdi>{item.test_name}</bdi> ·{" "}
                        <Code>{item.accession_id}</Code>
                      </>
                    ),
                    end: <Code>{item.waiting_time}</Code>,
                  }))}
              />
            )}
          </ReadState>
        </Panel>
      </div>

      <Panel
        title={t("dashboard.samples_by_status")}
        subtitle={t("dashboard.samples.all_time")}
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

      <div className={styles.columns}>
        <Panel
          title={t("dashboard.exceptions")}
          subtitle={t("dashboard.owner.exceptions_subtitle")}
          action={
            <DashboardLink to="/exceptions">
              {t("dashboard.view_all")}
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

        {settlementsOn ? (
          <Panel
            title={t("dashboard.owner.settlements")}
            subtitle={t("dashboard.owner.draft_settlements")}
            action={
              <DashboardLink to="/settlements">
                {t("dashboard.links.review_settlements")}
              </DashboardLink>
            }
          >
            <ReadState
              loading={loading}
              data={data?.drafts}
              loadingText={t("dashboard.loading.settlements")}
              failedText={t("dashboard.unavailable.settlements")}
            >
              {(drafts) => (
                <>
                  <p className={styles.bigNumber}>{drafts}</p>
                  <p className={styles.itemMeta}>
                    {t("dashboard.owner.drafts", { count: drafts })}
                  </p>
                </>
              )}
            </ReadState>
          </Panel>
        ) : null}
      </div>

      {/* The API has no source for these two, so they say so. */}
      <div className={styles.columns}>
        {(["channel", "turnaround"] as const).map((kind) => (
          <Panel
            key={kind}
            title={t(`dashboard.owner.${kind}_title`)}
            subtitle={t(`dashboard.owner.${kind}_subtitle`)}
          >
            <EmptyState
              badge={t("dashboard.not_available")}
              message={t(`dashboard.owner.${kind}_empty`)}
            />
          </Panel>
        ))}
      </div>

      <StaffPasswordSection />
    </div>
  );
}
