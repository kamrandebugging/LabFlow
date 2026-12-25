import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { FadeValue } from "../../components/ui/FadeValue";
import type { PatientSummary } from "../patients/types";
import type { ExceptionCounts } from "../reports/types";
import {
  formatCount,
  pktDateLabel,
  type SampleStatusCounts,
} from "./dashboardService";
import { TriageTube } from "../../components/ui/triage";
import styles from "./DashboardUI.module.css";

/**
 * Icons the dashboards may use. The icon font is a self-hosted subset, and a
 * name it does not contain is drawn as plain text across the card, so only
 * names checked against public/fonts belong here.
 */
export type DashboardIcon =
  | "account_balance_wallet"
  | "arrow_forward"
  | "assignment"
  | "block"
  | "check_circle"
  | "colorize"
  | "edit"
  | "hourglass_top"
  | "lab_profile"
  | "lock"
  | "monitor_heart"
  | "payments"
  | "pending"
  | "person_add"
  | "personal_injury"
  | "receipt_long"
  | "science"
  | "verified"
  | "warning";

const cx = (...names: Array<string | false | null | undefined>): string =>
  names.filter(Boolean).join(" ");

export function Icon({
  name,
  className,
}: {
  name: DashboardIcon;
  className?: string;
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cx("material-symbols-outlined", styles.icon, className)}
    >
      {name}
    </span>
  );
}

/**
 * The dashboard date line: the PKT calendar date, the "times are PKT" notice
 * and an optional screen scope. The date is isolated LTR so RTL never
 * re-orders the day, month or year.
 */
export function DashboardDateLine({
  prefix,
  suffix,
}: {
  prefix?: ReactNode;
  suffix?: string;
}): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <>
      {prefix ? <>{prefix} · </> : null}
      <bdi dir="ltr">{pktDateLabel()}</bdi>
      {` · ${t("dashboard.pkt_label")}`}
      {suffix ? ` · ${suffix}` : null}
    </>
  );
}

export interface DashboardHeaderProps {
  title: string;
  subtitle: ReactNode;
  badge?: string;
  actions?: ReactNode;
}

export function DashboardHeader({
  title,
  subtitle,
  badge,
  actions,
}: DashboardHeaderProps): JSX.Element {
  return (
    <div className={styles.header}>
      <div>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{title}</h1>
          {badge ? <Chip>{badge}</Chip> : null}
        </div>
        <p className={styles.subtitle}>{subtitle}</p>
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}

export function ActionLink({
  to,
  icon,
  primary = false,
  children,
}: {
  to: string;
  icon: DashboardIcon;
  primary?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <Link to={to} className={primary ? styles.primary : styles.secondary}>
      <Icon name={icon} />
      {children}
    </Link>
  );
}

export interface StatCardProps {
  testId?: string;
  label: string;
  value: string;
  loading?: boolean;
  hint?: ReactNode;
  icon?: DashboardIcon;
  tone?: "warning" | "danger" | "success";
  /** Money figures use the mono font; counts stay in Urbanist. */
  money?: boolean;
}

export function StatCard({
  testId,
  label,
  value,
  loading = false,
  hint,
  icon,
  tone,
  money = false,
}: StatCardProps): JSX.Element {
  return (
    <div data-testid={testId} className={styles.stat} aria-busy={loading}>
      <div className={styles.statHead}>
        <p className={styles.statLabel}>{label}</p>
        {icon ? (
          <span className={styles.statIcon}>
            <Icon name={icon} />
          </span>
        ) : null}
      </div>
      <p
        className={cx(
          styles.statValue,
          money && styles.money,
          !loading && tone && styles[tone],
        )}
      >
        {loading ? (
          <span
            aria-hidden="true"
            className={cx("veyla-skeleton", styles.loadingValue)}
          />
        ) : (
          <bdi>
            <FadeValue value={value} />
          </bdi>
        )}
      </p>
      {hint ? <p className={styles.statHint}>{hint}</p> : null}
    </div>
  );
}

export interface PanelProps {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  testId,
}: PanelProps): JSX.Element {
  return (
    <section data-testid={testId} className={styles.panel}>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>{title}</h2>
          {subtitle ? <p className={styles.panelSubtitle}>{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className={styles.panelBody}>{children}</div>
    </section>
  );
}

export function EmptyState({
  message,
  badge,
}: {
  message: string;
  badge?: string;
}): JSX.Element {
  return (
    <div role="status" className={styles.empty}>
      {badge ? <Chip>{badge}</Chip> : null}
      <p>{message}</p>
    </div>
  );
}

/** Flat grey rows; the message is for screen readers. */
export function LoadingRows({ message }: { message: string }): JSX.Element {
  return (
    <div role="status" className={styles.loading}>
      <span className="sr-only">{message}</span>
      {[0, 1, 2].map((row) => (
        <span
          key={row}
          aria-hidden="true"
          className={cx("veyla-skeleton", styles.loadingRow)}
        />
      ))}
    </div>
  );
}

/**
 * One read, four honest outcomes: still loading, failed (never shown as an
 * empty lab), genuinely empty, or the rows.
 */
export function ReadState<T>({
  loading,
  data,
  loadingText,
  failedText,
  emptyText,
  children,
}: {
  loading: boolean;
  data: T | null | undefined;
  loadingText: string;
  failedText: string;
  emptyText?: string;
  children: (data: T) => ReactNode;
}): JSX.Element {
  if (loading) return <LoadingRows message={loadingText} />;
  if (data === null || data === undefined) {
    return <EmptyState message={failedText} />;
  }
  if (emptyText && Array.isArray(data) && data.length === 0) {
    return <EmptyState message={emptyText} />;
  }
  return <>{children(data)}</>;
}

export function DashboardLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <Link to={to} className={styles.link}>
      {children}
      <Icon name="arrow_forward" className={styles.linkArrow} />
    </Link>
  );
}

export function RowLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <Link to={to} className={styles.rowLink}>
      <bdi>{children}</bdi>
    </Link>
  );
}

const CHIP_TONES = {
  warning: styles.chipWarning,
  danger: styles.chipDanger,
  success: styles.chipSuccess,
  info: styles.chipInfo,
  worst: styles.chipWorst,
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

export function Chip({
  tone,
  children,
}: {
  tone?: ChipTone;
  children: ReactNode;
}): JSX.Element {
  return (
    <span className={cx(styles.chip, tone && CHIP_TONES[tone])}>
      {children}
    </span>
  );
}

export interface TableColumn {
  key: string;
  label: string;
  /** Amounts and result values: end-aligned, so the digits line up. */
  end?: boolean;
}

export interface TableRow {
  id: string;
  cells: Record<string, ReactNode>;
}

/** A plain table that turns into labelled rows on a phone. */
export function DataTable({
  columns,
  rows,
}: {
  columns: TableColumn[];
  rows: TableRow[];
}): JSX.Element {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              className={column.end ? styles.end : undefined}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            {columns.map((column) => (
              <td
                key={column.key}
                data-label={column.label}
                className={column.end ? styles.end : undefined}
              >
                {row.cells[column.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Money({ children }: { children: ReactNode }): JSX.Element {
  return <bdi className={cx(styles.money, styles.nowrap)}>{children}</bdi>;
}

/** Ids and waiting times: one line, never re-ordered in RTL. */
export function Code({ children }: { children: ReactNode }): JSX.Element {
  return (
    <bdi dir="ltr" className={styles.nowrap}>
      {children}
    </bdi>
  );
}

/** A result with its unit, in the figure font and always LTR. */
export function ResultValue({
  value,
  unit,
}: {
  value: string;
  unit?: string | null;
}): JSX.Element {
  return (
    <bdi dir="ltr" className={styles.nowrap}>
      <span className={styles.money}>{value}</span>
      {unit ? ` ${unit}` : null}
    </bdi>
  );
}

export function ItemList({
  items,
}: {
  items: Array<{
    id: string;
    title: ReactNode;
    meta: ReactNode;
    end?: ReactNode;
  }>;
}): JSX.Element {
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.id} className={styles.item}>
          <div className={styles.itemText}>
            <p className={styles.itemTitle}>{item.title}</p>
            <p className={styles.itemMeta}>{item.meta}</p>
          </div>
          {item.end}
        </li>
      ))}
    </ul>
  );
}

export function TodayRegistrations({
  patients,
}: {
  patients: PatientSummary[];
}): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <DataTable
      columns={[
        { key: "patient", label: t("dashboard.table.patient") },
        { key: "mrn", label: t("dashboard.table.mrn") },
        { key: "branch", label: t("dashboard.table.branch") },
      ]}
      rows={patients.slice(0, 6).map((patient) => ({
        id: patient.id,
        cells: {
          patient: (
            <RowLink to={`/patients/${patient.id}`}>{patient.name}</RowLink>
          ),
          mrn: <Code>{patient.mrn}</Code>,
          branch: <bdi>{patient.branch_name ?? "—"}</bdi>,
        },
      }))}
    />
  );
}

export function SampleStatusGrid({
  counts,
}: {
  counts: SampleStatusCounts;
}): JSX.Element {
  const { t } = useTranslation("common");
  const rows: Array<[string, number]> = [
    ["collected", counts.collected],
    ["received", counts.received],
    ["in_process", counts.inProcess],
    ["ready", counts.ready],
    ["rejected", counts.rejected],
    ["cancelled", counts.cancelled],
  ];
  return (
    <dl className={styles.statusGrid}>
      {rows.map(([status, count]) => (
        <div key={status} className={styles.statusTile}>
          <dt>{t(`status.sample.${status}`)}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Open exceptions by kind. A kind with nothing open stays quiet. */
export function ExceptionSignals({
  counts,
}: {
  counts: ExceptionCounts;
}): JSX.Element {
  const { t } = useTranslation("common");
  const rows: Array<[string, number]> = [
    ["critical_unacknowledged", counts.critical_unacknowledged],
    ["late_transfers", counts.late_transfer],
    ["failed_deliveries", counts.failed_delivery],
    ["failed_generations", counts.failed_generation],
    ["stuck_samples", counts.stuck_sample],
  ];
  // Rare, so it is listed only when a service really is off.
  if (counts.integration_off)
    rows.push(["services_off", counts.integration_off]);
  return (
    <ul className={styles.list}>
      {rows.map(([kind, count]) => {
        const critical = kind === "critical_unacknowledged";
        const tone = critical
          ? "critical"
          : kind.startsWith("failed")
            ? "failure"
            : "delay";
        return (
          <li
            key={kind}
            className={cx(
              styles.signal,
              count > 0 && (critical ? styles.signalCritical : styles.signalOn),
            )}
          >
            <span className={styles.signalText}>
              <TriageTube tone={tone} size="sm" empty={count === 0} />
              <span>{t(`dashboard.counts.${kind}`, { count })}</span>
            </span>
            {critical && count > 0 ? (
              <Chip tone="worst">{t("dashboard.urgent")}</Chip>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const RING_SIZE = 148;
const RING_STROKE = 14;

/** What is waiting for approval, split into critical and routine results. */
export function ReviewQueueRing({
  critical,
  routine,
}: {
  critical: number;
  routine: number;
}): JSX.Element {
  const { t } = useTranslation("common");
  const total = critical + routine;
  const radius = (RING_SIZE - RING_STROKE) / 2;
  const length = 2 * Math.PI * radius;
  const criticalLength = total > 0 ? (critical / total) * length : 0;
  const arc = {
    cx: RING_SIZE / 2,
    cy: RING_SIZE / 2,
    r: radius,
    strokeWidth: RING_STROKE,
  };

  return (
    <div className={styles.queue}>
      <div className={styles.ring}>
        <svg
          width={RING_SIZE}
          height={RING_SIZE}
          aria-hidden="true"
          style={{ transform: "rotate(-90deg)" }}
        >
          <circle {...arc} className={styles.ringTrack} />
          <circle
            {...arc}
            className={styles.ringRoutine}
            strokeDasharray={`${total > 0 ? length : 0} ${length}`}
          />
          <circle
            {...arc}
            className={styles.ringCritical}
            strokeDasharray={`${criticalLength} ${length}`}
          />
        </svg>
        <div className={styles.ringText}>
          <strong>
            <FadeValue value={formatCount(total)} />
          </strong>
          <span>{t("status.pending")}</span>
        </div>
      </div>
      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <i
            className={styles.swatch}
            style={{ background: "var(--color-danger)" }}
          />
          {t("dashboard.queue.critical", { count: critical })}
        </span>
        <span className={styles.legendItem}>
          <i
            className={styles.swatch}
            style={{ background: "var(--chart-passed)" }}
          />
          {t("dashboard.queue.routine", { count: routine })}
        </span>
      </div>
    </div>
  );
}

/** What this role may and may not do. */
export function ScopeList({
  items,
}: {
  items: Array<{ allowed: boolean; text: string }>;
}): JSX.Element {
  return (
    <ul className={styles.scope}>
      {items.map((item) => (
        <li key={item.text}>
          <Icon
            name={item.allowed ? "check_circle" : "block"}
            className={item.allowed ? undefined : styles.denied}
          />
          <span>{item.text}</span>
        </li>
      ))}
    </ul>
  );
}
