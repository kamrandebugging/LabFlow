import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { resultsService } from "../results/resultsService";
import {
  attention,
  fetchSampleStatusCounts,
  formatCount,
} from "./dashboardService";
import {
  Chip,
  type ChipTone,
  Code,
  DashboardDateLine,
  DashboardHeader,
  DashboardLink,
  DataTable,
  ItemList,
  Panel,
  ReadState,
  ResultValue,
  RowLink,
  ScopeList,
  StatCard,
} from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { settled, useDashboardData } from "./useDashboardData";

const STATUS_TONE: Record<string, ChipTone> = {
  received: "info",
  in_process: "warning",
  ready: "success",
  rejected: "danger",
};

async function loadTechnician(signal: AbortSignal) {
  const [worklist, counts, entered] = await Promise.allSettled([
    resultsService.getWorklist({ signal }),
    fetchSampleStatusCounts(signal),
    resultsService.listResults("entered", signal),
  ]);
  return {
    worklist: settled(worklist),
    counts: settled(counts),
    critical: settled(entered)?.filter((result) => result.is_critical) ?? null,
  };
}

export function TechnicianDashboardScreen(): ReactElement {
  const { t } = useTranslation("common");
  const { data, loading } = useDashboardData(loadTechnician);

  const counts = data?.counts;
  const onBench = counts ? counts.received + counts.inProcess : null;
  const onWorklist =
    counts && onBench !== null
      ? onBench + counts.collected + counts.rejected
      : null;

  return (
    <div className={styles.page}>
      <DashboardHeader
        title={t("dashboard.technician.title")}
        subtitle={
          <DashboardDateLine
            suffix={t("dashboard.technician.subtitle_suffix")}
          />
        }
        badge={t("dashboard.technician.badge")}
      />

      <div className={styles.stats}>
        <StatCard
          testId="stat-worklist"
          label={t("nav.worklist")}
          value={formatCount(onWorklist)}
          loading={loading}
          hint={t("dashboard.hint.worklist")}
          icon="assignment"
        />
        <StatCard
          testId="stat-awaiting-receipt"
          label={t("dashboard.stat.awaiting_receipt")}
          value={formatCount(counts?.collected)}
          loading={loading}
          hint={t("dashboard.hint.awaiting_receipt")}
          icon="hourglass_top"
          tone={attention(counts?.collected, "warning")}
        />
        <StatCard
          testId="stat-awaiting-result-entry"
          label={t("dashboard.stat.awaiting_result_entry")}
          value={formatCount(onBench)}
          loading={loading}
          hint={t("dashboard.hint.awaiting_result_entry")}
          icon="edit"
        />
        <StatCard
          testId="stat-critical-pending"
          label={t("dashboard.stat.critical_pending")}
          value={formatCount(data?.critical?.length)}
          loading={loading}
          hint={t("dashboard.hint.critical_pending")}
          icon="monitor_heart"
          tone={attention(data?.critical?.length, "danger")}
        />
      </div>

      <Panel
        title={t("nav.worklist")}
        subtitle={t("dashboard.technician.worklist_subtitle")}
        testId="panel-worklist"
        action={
          <DashboardLink to="/worklist">
            {t("dashboard.links.open_worklist")}
          </DashboardLink>
        }
      >
        <ReadState
          loading={loading}
          data={data?.worklist}
          loadingText={t("dashboard.loading.worklist")}
          failedText={t("dashboard.unavailable.worklist")}
          emptyText={t("dashboard.empty.no_bench_samples")}
        >
          {(worklist) => (
            <DataTable
              columns={[
                { key: "patient", label: t("dashboard.table.patient") },
                { key: "accession", label: t("dashboard.table.accession") },
                { key: "tests", label: t("dashboard.table.tests") },
                { key: "waiting", label: t("dashboard.table.waiting") },
                { key: "status", label: t("labels.status") },
              ]}
              rows={worklist.slice(0, 6).map((item) => {
                const status = item.sample_status ?? item.status;
                return {
                  id: item.sample_id,
                  cells: {
                    patient: (
                      <RowLink to={`/samples/${item.sample_id}`}>
                        {item.patient_name}
                      </RowLink>
                    ),
                    accession: <Code>{item.accession_id}</Code>,
                    tests: (
                      <bdi>
                        {item.tests.length ? item.tests.join(", ") : "—"}
                      </bdi>
                    ),
                    waiting: <Code>{item.waiting_time}</Code>,
                    status: (
                      <Chip tone={STATUS_TONE[status]}>
                        {t(`status.sample.${status}`)}
                      </Chip>
                    ),
                  },
                };
              })}
            />
          )}
        </ReadState>
      </Panel>

      <div className={styles.columns}>
        <Panel
          title={t("dashboard.technician.critical_title")}
          subtitle={t("dashboard.technician.critical_subtitle")}
          testId="panel-critical-results"
        >
          <ReadState
            loading={loading}
            data={data?.critical}
            loadingText={t("dashboard.loading.critical_results")}
            failedText={t("dashboard.unavailable.results")}
            emptyText={t("dashboard.empty.no_critical_pending")}
          >
            {(results) => (
              <ItemList
                items={results.slice(0, 6).map((result) => ({
                  id: result.id,
                  title: (
                    <RowLink to={`/results/${result.id}`}>
                      {result.patient_name}
                    </RowLink>
                  ),
                  meta: (
                    <>
                      <bdi>{result.test_name}</bdi> ·{" "}
                      <ResultValue value={result.value} unit={result.unit} />
                    </>
                  ),
                  end: <Chip tone="danger">{t("status.flag.critical")}</Chip>,
                }))}
              />
            )}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.technician.scope_title")}
          subtitle={t("dashboard.scope.subtitle")}
        >
          <ScopeList
            items={[
              { allowed: true, text: t("dashboard.scope.technician_receive") },
              {
                allowed: false,
                text: t("dashboard.scope.technician_billing_hidden"),
              },
              {
                allowed: false,
                text: t("dashboard.scope.technician_approval_owner"),
              },
            ]}
          />
        </Panel>
      </div>
    </div>
  );
}
