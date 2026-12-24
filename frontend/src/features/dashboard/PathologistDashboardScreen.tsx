import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { resultsService } from "../results/resultsService";
import {
  attention,
  criticalFirst,
  formatCount,
  isTodayInPkt,
} from "./dashboardService";
import {
  Chip,
  Code,
  DashboardDateLine,
  DashboardHeader,
  DashboardLink,
  DataTable,
  Panel,
  ReadState,
  ResultValue,
  RowLink,
  ScopeList,
  StatCard,
} from "./DashboardUI";
import styles from "./DashboardUI.module.css";
import { settled, useDashboardData } from "./useDashboardData";

const ROWS = 6;

async function loadPathologist(signal: AbortSignal) {
  const [approvals, approved] = await Promise.allSettled([
    resultsService.getApprovalsQueue(signal),
    resultsService.listResults("approved", signal),
  ]);
  return {
    approvals: settled(approvals),
    approved:
      settled(approved)
        ?.filter((result) => Boolean(result.approved_at))
        .sort(
          (a, b) =>
            Date.parse(b.approved_at ?? "") - Date.parse(a.approved_at ?? ""),
        ) ?? null,
  };
}

export function PathologistDashboardScreen(): ReactElement {
  const { t } = useTranslation("common");
  const { data, loading } = useDashboardData(loadPathologist);

  const waiting = data?.approvals?.length;
  const critical = data?.approvals?.filter((item) => item.is_critical).length;
  const routine =
    waiting === undefined || critical === undefined
      ? undefined
      : waiting - critical;
  const approvedToday = data?.approved?.filter((result) =>
    isTodayInPkt(result.approved_at),
  ).length;

  return (
    <div className={styles.page}>
      <DashboardHeader
        title={t("dashboard.pathologist.title")}
        subtitle={
          <DashboardDateLine
            suffix={t("dashboard.pathologist.subtitle_suffix")}
          />
        }
        badge={t("role.pathologist")}
      />

      <div className={styles.stats}>
        <StatCard
          testId="stat-awaiting-verification"
          label={t("dashboard.stat.results_awaiting_verification")}
          value={formatCount(waiting)}
          loading={loading}
          hint={t("dashboard.hint.awaiting_verification")}
          icon="pending"
        />
        <StatCard
          testId="stat-critical"
          label={t("status.flag.critical")}
          value={formatCount(critical)}
          loading={loading}
          hint={t("dashboard.hint.critical")}
          icon="monitor_heart"
          tone={attention(critical, "danger")}
        />
        <StatCard
          testId="stat-routine"
          label={t("dashboard.stat.routine")}
          value={formatCount(routine)}
          loading={loading}
          hint={t("dashboard.hint.routine")}
          icon="assignment"
        />
        <StatCard
          testId="stat-recent-approvals"
          label={t("dashboard.stat.approved_today")}
          value={formatCount(approvedToday)}
          loading={loading}
          hint={t("dashboard.hint.approved_today")}
          icon="verified"
        />
      </div>

      <Panel
        title={t("dashboard.pathologist.priority_queue")}
        subtitle={t("dashboard.pathologist.priority_subtitle")}
        testId="panel-approvals"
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
          emptyText={t("dashboard.empty.no_awaiting_verification")}
        >
          {(queue) => (
            <DataTable
              columns={[
                { key: "patient", label: t("dashboard.table.patient") },
                { key: "accession", label: t("dashboard.table.accession") },
                { key: "test", label: t("dashboard.table.test") },
                { key: "by", label: t("dashboard.table.entered_by") },
                { key: "waiting", label: t("dashboard.table.waiting") },
                {
                  key: "value",
                  label: t("dashboard.table.value"),
                  end: true,
                },
              ]}
              rows={criticalFirst(queue)
                .slice(0, ROWS)
                .map((item) => ({
                  id: item.result_id,
                  cells: {
                    patient: (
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
                    accession: <Code>{item.accession_id}</Code>,
                    test: <bdi>{item.test_name}</bdi>,
                    by: <bdi>{item.entered_by_name}</bdi>,
                    waiting: <Code>{item.waiting_time}</Code>,
                    value: <ResultValue value={item.value} unit={item.unit} />,
                  },
                }))}
            />
          )}
        </ReadState>
      </Panel>

      <div className={styles.columnsWide}>
        <Panel
          title={t("dashboard.pathologist.recent_title")}
          subtitle={t("dashboard.pathologist.recent_subtitle")}
          testId="panel-recent-approvals"
        >
          <ReadState
            loading={loading}
            data={data?.approved}
            loadingText={t("dashboard.loading.recent_approvals")}
            failedText={t("dashboard.unavailable.results")}
            emptyText={t("dashboard.empty.no_recent_approvals")}
          >
            {(approved) => (
              <DataTable
                columns={[
                  { key: "patient", label: t("dashboard.table.patient") },
                  { key: "accession", label: t("dashboard.table.accession") },
                  { key: "test", label: t("dashboard.table.test") },
                  {
                    key: "value",
                    label: t("dashboard.table.value"),
                    end: true,
                  },
                ]}
                rows={approved.slice(0, ROWS).map((result) => ({
                  id: result.id,
                  cells: {
                    patient: (
                      <RowLink to={`/results/${result.id}`}>
                        {result.patient_name}
                      </RowLink>
                    ),
                    accession: <Code>{result.accession_id}</Code>,
                    test: <bdi>{result.test_name}</bdi>,
                    value: (
                      <ResultValue value={result.value} unit={result.unit} />
                    ),
                  },
                }))}
              />
            )}
          </ReadState>
        </Panel>

        <Panel
          title={t("dashboard.pathologist.scope_title")}
          subtitle={t("dashboard.scope.subtitle")}
        >
          <ScopeList
            items={[
              {
                allowed: true,
                text: t("dashboard.scope.pathologist_approve"),
              },
              {
                allowed: true,
                text: t("dashboard.scope.pathologist_reference"),
              },
              {
                allowed: false,
                text: t("dashboard.scope.pathologist_billing"),
              },
            ]}
          />
        </Panel>
      </div>
    </div>
  );
}
