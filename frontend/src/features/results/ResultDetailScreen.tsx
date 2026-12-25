/**
 * Screen 24: Result Detail (/results/:id).
 * Spec: Doc 03 §5.5 RS-4–RS-10. Roles: Pathologist, Technician; Manager
 * records critical notifications.
 *
 * The page reads in decision order: the value against its range, then, beside
 * it, whose it is and the decision. Red is reserved for critical, and the one
 * filled button is Submit decision.
 */

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  ArrowLeft,
  FileQuestion,
  PencilLine,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { statusLabel } from "../../lib/format";
import { useAuthStore } from "../auth/authStore";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import { DecisionForm, type DecisionInput } from "./detail/DecisionForm";
import { NotificationPanel } from "./detail/NotificationPanel";
import { VerdictPanel } from "./detail/VerdictPanel";
import { ResultsAlertModal } from "./ResultsAlertModal";
import { ResultsToastHost } from "./ResultsToastHost";
import {
  claimModal,
  pushErrorToast,
  pushSuccessToast,
  syncNotifications,
} from "./resultsNotifications";
import { resultsService } from "./resultsService";
import type { ResultDetailRecord } from "./types";
import { deskHome } from "./ui/deskHome";
import { DeskNotice } from "./ui/DeskNotice";
import desk from "./ui/desk.module.css";
import { PatientCard } from "./ui/PatientCard";
import { formatStamp } from "./worklistFormat";
import styles from "./ResultDetailScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };
const LEAVE_AFTER_MS = 1200;

const signed = (amount: string): string =>
  Number(amount) > 0 ? `+${amount}` : amount;

export function ResultDetailScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const role = user?.role;
  const canApprove = role === "pathologist" || role === "owner";
  const canAmend = canApprove || role === "technician";
  // Doc 03 §8.5: "no other role may" record a critical notification. The API
  // also lets the Owner through (RESULT_NOTIFY_ROLES); the documents do not.
  const canNotify = role === "manager" || role === "pathologist";
  const home = deskHome(role);

  const [detail, setDetail] = useState<ResultDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCriticalAlert, setShowCriticalAlert] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  // A late redirect must never fire after the user has already left.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [id],
  );
  const leaveSoon = (): void => {
    leaveTimer.current = setTimeout(() => navigate(home), LEAVE_AFTER_MS);
  };

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void (async () => {
      setLoading(true);
      setDetail(null);
      try {
        const data = await resultsService.getResultDetail(id);
        if (!active) return;
        if (data) setDetail(data);
        else pushErrorToast(t("results:detail.not_found_body"));
      } catch (err) {
        if (active) {
          pushErrorToast(describeError(err, "results:detail.load_error"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /**
   * Opening a critical result raises the blocking alert exactly once per result,
   * and republishes this result to the bell. Both read the record that is
   * already loaded; nothing is fetched here.
   */
  useEffect(() => {
    if (!detail?.is_critical || !id) return;
    syncNotifications([
      {
        id: `critical:${detail.id}`,
        kind: "critical",
        title: detail.test_name,
        detail: `${detail.patient_name} · ${detail.value}${detail.unit ? ` ${detail.unit}` : ""}`,
        href: `/results/${detail.id}`,
        at: Date.now(),
      },
    ]);
    if (claimModal(`detail:critical:${id}`)) setShowCriticalAlert(true);
  }, [detail, id]);

  const decide = async (input: DecisionInput): Promise<string | null> => {
    if (!id || !detail) return null;
    try {
      await resultsService.approveResult(id, {
        decision: input.decision,
        note: input.note || undefined,
        range_override: false,
        attestation: input.attestation,
      });
    } catch (err) {
      return describeError(err, "results:detail.decision_error");
    }
    if (input.decision === "approved") {
      pushSuccessToast(t("results:detail.decision_approved_success"));
      // The doctor still has to be told: stay on the page, and leave any
      // half-filled notification form as it is.
      if (detail.is_critical && !detail.critical_notification && canNotify) {
        setDetail({
          ...detail,
          status: "approved",
          approved_at: new Date().toISOString(),
        });
        return null;
      }
    } else {
      pushSuccessToast(t("results:detail.decision_rejected_success"));
      syncNotifications([
        {
          id: `rejection:${detail.id}`,
          kind: "rejection",
          title: detail.test_name,
          detail: `${detail.patient_name} · ${t("results:approvals.recollect_requested")}`,
          href: `/results/${detail.id}`,
          at: Date.now(),
        },
      ]);
    }
    leaveSoon();
    return null;
  };

  const withdraw = async (): Promise<void> => {
    if (!id) return;
    setWithdrawing(true);
    try {
      await resultsService.withdrawResult(id);
      setConfirmWithdraw(false);
      pushSuccessToast(t("results:detail.withdraw_success"));
      leaveSoon();
    } catch (err) {
      setConfirmWithdraw(false);
      pushErrorToast(describeError(err, "results:detail.withdraw_error"));
    } finally {
      setWithdrawing(false);
    }
  };

  const backLink = (className: string | undefined): JSX.Element => (
    <Link to={home} className={className}>
      <ArrowLeft
        className={[desk.icon, "rtl:rotate-180"].join(" ")}
        aria-hidden="true"
      />
      <span>
        {home === "/worklist"
          ? t("results:worklist.title")
          : home === "/results/approvals"
            ? t("common:nav.approvals")
            : t("common:actions.back")}
      </span>
    </Link>
  );

  if (loading) {
    return (
      <div className={desk.page}>
        <ResultsToastHost />
        <div role="status">
          <span className={desk.srOnly}>{t("results:detail.loading")}</span>
          <div className={desk.split} aria-hidden="true">
            <span className={[desk.skeleton, desk.skeletonPanel].join(" ")} />
            <span className={[desk.skeleton, desk.skeletonPanel].join(" ")} />
          </div>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={desk.page}>
        <ResultsToastHost />
        <DeskNotice
          icon={<FileQuestion />}
          title={t("results:detail.not_found_title")}
          body={t("results:detail.not_found_help")}
          action={backLink(desk.secondary)}
        />
      </div>
    );
  }

  const previous = detail.previous_result;
  const decided = detail.audit_history
    ?.filter((entry) => /^(approved|rejected)$/.test(entry.status))
    .at(-1);
  const isEntered = detail.status === "entered";
  const canWithdraw =
    isEntered && canAmend && detail.entered_by_name === user?.email;

  // Facts without data are left out rather than listed as "Not recorded".
  const facts = [
    { label: t("results:columns.accession"), value: detail.accession_id },
    { label: t("results:entry.mrn_label"), value: detail.patient_mrn },
    { label: t("results:detail.specimen"), value: detail.specimen_type },
    { label: t("results:test_code"), value: detail.test_code },
    {
      label: t("results:columns.entered_by"),
      value: detail.entered_by_name,
    },
    {
      label: t("results:detail.entered_at"),
      value: detail.entered_at ? formatStamp(detail.entered_at) : "",
    },
    { label: t("results:detail.method_label"), value: detail.method },
    { label: t("results:detail.analyzer_label"), value: detail.analyzer },
  ].filter((fact) => fact.value?.trim());

  return (
    <div className={desk.page}>
      <ResultsToastHost />

      <header className={desk.header}>
        <div>
          {backLink(desk.backLink)}
          <h1 className={[desk.title, styles.title].join(" ")}>
            <bdi dir="ltr">{detail.test_name}</bdi>
            {detail.supersedes ? (
              <span className={desk.chip}>{t("results:amendment")}</span>
            ) : null}
            {isEntered ? null : (
              <span className={desk.chip}>
                {statusLabel("result", detail.status, (key) =>
                  t(`common:${key}`),
                )}
              </span>
            )}
          </h1>
        </div>
        <div className={desk.headerActions}>
          {canWithdraw ? (
            <button
              type="button"
              onClick={() => setConfirmWithdraw(true)}
              disabled={withdrawing}
              className={desk.secondary}
            >
              <RotateCcw className={desk.icon} aria-hidden="true" />
              <span>{t("results:detail.withdraw")}</span>
            </button>
          ) : null}
          {/* The server amends approved results only. */}
          {canAmend && detail.status === "approved" ? (
            <Link to={`/results/${id}/amend`} className={desk.secondary}>
              <PencilLine className={desk.icon} aria-hidden="true" />
              <span>{t("results:amend_result")}</span>
            </Link>
          ) : null}
        </div>
      </header>

      <div className={desk.split}>
        <div className={desk.column}>
          <VerdictPanel detail={detail} />

          {detail.supersedes ? (
            <section
              className={[desk.card, desk.panel, styles.stack].join(" ")}
              aria-labelledby="amendment-title"
            >
              <h2 id="amendment-title" className={desk.panelTitle}>
                <PencilLine className={desk.icon} aria-hidden="true" />
                {t("results:amend.reason")}
              </h2>
              <p className={styles.record}>
                <bdi>
                  {detail.amend_reason || t("common:labels.not_recorded")}
                </bdi>
              </p>
              <Link
                to={`/results/${detail.supersedes}`}
                className={[desk.quiet, styles.previousLink].join(" ")}
              >
                {t("results:detail.open_original")}
              </Link>
            </section>
          ) : null}

          {previous ? (
            <section
              className={[desk.card, desk.panel, styles.stack].join(" ")}
              aria-labelledby="delta-title"
              data-testid="previous-result"
            >
              <h2 id="delta-title" className={desk.panelTitle}>
                <TrendingUp className={desk.icon} aria-hidden="true" />
                {t("results:detail.delta_title")}
              </h2>
              <div className={styles.record}>
                <p className={styles.recordName}>
                  {/* Plain text, not markup: a value such as "<0.5" must survive. */}
                  {t("results:detail.previous_approved", {
                    value: [previous.value, previous.unit]
                      .filter(Boolean)
                      .join(" "),
                  })}
                </p>
                <p>
                  {t("results:entry.collected_label")}{" "}
                  <bdi dir="ltr">{formatStamp(previous.collected_at)}</bdi>
                </p>
                {previous.delta_absolute ? (
                  <p>
                    {t("results:detail.shift_rate_label")}{" "}
                    <bdi dir="ltr" className={styles.mono}>
                      {signed(previous.delta_absolute)}
                      {previous.delta_percent
                        ? ` (${signed(previous.delta_percent)}%)`
                        : ""}
                    </bdi>
                  </p>
                ) : null}
              </div>
              <Link
                to={`/results/${previous.result_id}`}
                className={[desk.quiet, styles.previousLink].join(" ")}
              >
                {t("results:detail.open_previous")}
              </Link>
            </section>
          ) : null}

          {detail.is_critical || detail.critical_notification ? (
            <NotificationPanel
              detail={detail}
              canNotify={canNotify}
              onRecorded={(record) =>
                setDetail((current) =>
                  current?.id === record.result_id
                    ? { ...current, critical_notification: record }
                    : current,
                )
              }
            />
          ) : null}
        </div>

        <div className={[desk.column, desk.sideColumn].join(" ")}>
          <PatientCard
            className={desk.patientFirst}
            name={detail.patient_name}
            sex={detail.patient_sex}
            age={detail.patient_age_years}
            facts={facts}
          />
          <section
            className={[desk.card, desk.panel, styles.stack].join(" ")}
            aria-labelledby="decision-title"
          >
            <h2 id="decision-title" className={desk.panelTitle}>
              {t("results:detail.decision_title")}
            </h2>
            {canApprove && isEntered ? (
              <DecisionForm
                // A reused route never carries over an attestation.
                key={detail.id}
                isAmendment={Boolean(detail.supersedes)}
                onDecide={decide}
              />
            ) : (
              <>
                {decided ? (
                  <div className={styles.record} data-testid="decision-record">
                    <p className={styles.recordName}>
                      {decided.status === "rejected"
                        ? t("common:status.result.rejected")
                        : t("common:status.result.approved")}
                    </p>
                    {decided.note ? (
                      <p>
                        <bdi>{decided.note}</bdi>
                      </p>
                    ) : null}
                    <p>
                      <bdi dir="ltr">
                        {[decided.actor_name, formatStamp(decided.timestamp)]
                          .filter(Boolean)
                          .join(" · ")}
                      </bdi>
                    </p>
                  </div>
                ) : null}
                <p className={styles.muted}>
                  {!canApprove
                    ? t("results:detail.read_only")
                    : detail.status === "approved"
                      ? t("results:detail.already_decided")
                      : t("results:detail.no_longer_open")}
                </p>
              </>
            )}
          </section>
        </div>
      </div>

      <ControlsConfirmModal
        isOpen={confirmWithdraw}
        title={t("results:detail.withdraw_confirm_title")}
        body={t("results:detail.withdraw_confirm_body")}
        confirmLabel={t("results:detail.withdraw")}
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={withdrawing}
        onConfirm={() => void withdraw()}
        onCancel={() => setConfirmWithdraw(false)}
      />

      {/* Blocking alert: this opened result is critical. */}
      {showCriticalAlert ? (
        <ResultsAlertModal
          variant="critical"
          eyebrow={t("results:notify.critical_eyebrow")}
          title={t("results:notify.critical_title")}
          value={detail.value}
          unit={detail.unit}
          flag={t("results:detail.flag_critical")}
          lines={[
            <>
              {t("results:columns.patient")}{" "}
              <bdi dir="ltr">{detail.patient_name}</bdi> ·{" "}
              <bdi dir="ltr">{detail.patient_mrn}</bdi>
            </>,
            <>
              <bdi dir="ltr">{detail.test_name}</bdi> ·{" "}
              <bdi dir="ltr">{detail.accession_id}</bdi>
            </>,
          ]}
          protocol={
            <Trans
              i18nKey="results:approvals.critical_protocol"
              components={BDI}
            />
          }
          actionLabel={t("results:notify.review_result")}
          onAction={() => setShowCriticalAlert(false)}
          onDismiss={() => setShowCriticalAlert(false)}
        />
      ) : null}
    </div>
  );
}

export default ResultDetailScreen;
