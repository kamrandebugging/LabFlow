/**
 * Screen 27: Report Detail Screen (/reports/:id).
 * Spec: Doc 03 §5.6, §6.7, 27-report-detail.html.
 * Icons: lucide-react exclusively. No emojis.
 */

import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Download,
  FileText,
  Link as LinkIcon,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { useFeature } from "../layout/labStatus";
import { reportsService } from "./reportsService";
import { formatDate, formatDateTime, statusLabel } from "../../lib/format";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import {
  ControlsConfirmModal,
  ControlsHeaderBand,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import type { DeliveryChannel, ReportDetail } from "./types";
import styles from "./ReportDetailScreen.module.css";

export function ReportDetailScreen(): JSX.Element | null {
  const { t } = useTranslation(["reports", "common"]);
  const { id } = useParams<{ id: string }>();

  const user = useAuthStore((state) => state.user);
  const userRole = user?.role?.toLowerCase() || "";

  const canRegenerate = ["owner", "manager", "pathologist"].includes(userRole);
  const canDeliver = ["owner", "manager", "reception"].includes(userRole);
  const canIssueToken = ["owner", "manager", "reception"].includes(userRole);
  const canRevokeToken = ["owner", "manager"].includes(userRole);

  const [report, setReport] = useState<ReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeLink, setActiveLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [issuingToken, setIssuingToken] = useState(false);
  const [revokingToken, setRevokingToken] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const [showDeliveryModal, setShowDeliveryModal] = useState(false);
  const whatsappOn = useFeature("automated_whatsapp");
  const [chosenChannel, setDeliveryChannel] =
    useState<DeliveryChannel>("whatsapp");
  const deliveryChannel: DeliveryChannel = whatsappOn ? chosenChannel : "email";
  const [isDelivering, setIsDelivering] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const deliverModalRef = useRef<HTMLDivElement>(null);
  useModalContract(
    showDeliveryModal,
    () => setShowDeliveryModal(false),
    deliverModalRef,
  );

  const fetchDetail = async (options?: { silent?: boolean }) => {
    if (!id) return;
    const silent = options?.silent ?? false;
    try {
      if (!silent) {
        setLoading(true);
      }
      setErrorMessage(null);
      const data = await reportsService.getReport(id);
      setReport(data);
    } catch (err) {
      if (!silent) {
        setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (report?.generation_status !== "running") return;
    const timer = window.setInterval(() => {
      void fetchDetail({ silent: true });
    }, 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report?.generation_status, id]);

  const patientAccessUrl = activeLink
    ? activeLink.startsWith("http")
      ? activeLink
      : `${window.location.origin}${activeLink.replace(/^\/api\/v1/, "")}`
    : null;

  const handleCopyLink = () => {
    if (!patientAccessUrl) return;
    void navigator.clipboard.writeText(patientAccessUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  const handleIssueToken = async () => {
    const targetId = report?.id ?? id;
    if (!targetId || !canIssueToken) return;
    try {
      setIssuingToken(true);
      setErrorMessage(null);
      const res = await reportsService.issueAccessToken(targetId);
      setActiveLink(res.link);
      pushSuccessToast(t("reports:detail.tokens_issued"));
      void fetchDetail({ silent: true });
    } catch (err) {
      setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setIssuingToken(false);
    }
  };

  const handleRevokeTokens = async () => {
    const targetId = report?.id ?? id;
    if (!targetId || !canRevokeToken) return;
    try {
      setRevokingToken(true);
      setErrorMessage(null);
      await reportsService.revokeAccessToken(targetId);
      setActiveLink(null);
      setConfirmRevoke(false);
      pushSuccessToast(t("reports:detail.tokens_revoked"));
      void fetchDetail({ silent: true });
    } catch (err) {
      setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setRevokingToken(false);
    }
  };

  const handleRegenerate = async () => {
    const targetId = report?.id ?? id;
    if (!targetId || !canRegenerate) return;
    try {
      setIsRegenerating(true);
      setErrorMessage(null);
      await reportsService.regenerateReport(targetId);
      pushSuccessToast(t("reports:detail.regenerate_success"));
      void fetchDetail({ silent: true });
    } catch (err) {
      setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleDeliverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !report) return;

    const contact = report.patient.contacts?.find(
      (c) => c.kind === deliveryChannel,
    );
    if (!contact) {
      setDeliveryError(
        t("reports:detail.no_contact_channel", {
          channel:
            deliveryChannel === "whatsapp"
              ? t("reports:list.whatsapp")
              : t("reports:list.email"),
        }),
      );
      return;
    }

    try {
      setIsDelivering(true);
      setDeliveryError(null);

      const res = await reportsService.deliverReport(report.id, {
        channel: deliveryChannel,
        contact_id: contact.id,
      });

      if (res.link) {
        setActiveLink(res.link);
      }

      pushSuccessToast(
        t("reports:detail.deliver_success", { channel: deliveryChannel }),
      );
      setShowDeliveryModal(false);
      void fetchDetail({ silent: true });
    } catch (err) {
      setDeliveryError(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setIsDelivering(false);
    }
  };

  const handleDownloadPdf = async () => {
    const targetId = report?.id ?? id;
    if (!report || !targetId || isDownloadingPdf) return;
    try {
      setIsDownloadingPdf(true);
      const blob = await reportsService.downloadReportPdf(targetId);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `${report.sample.accession_id}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(href);
    } catch {
      pushErrorToast(t("reports:detail.pdf_not_ready"));
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page} aria-busy="true">
        <div className={styles.skeletonPage}>
          <div className={styles.skeletonHeader} />
          <div className={styles.skeletonMetaRow}>
            <div className={styles.skeletonBlock} />
            <div className={styles.skeletonBlock} />
          </div>
          <div className={styles.skeletonCard} />
        </div>
      </div>
    );
  }

  if (errorMessage && !report) {
    return (
      <div className={styles.stateScreen}>
        <AlertCircle className="w-8 h-8" aria-hidden="true" />
        <h2 className={styles.sideTitle}>
          {t("reports:detail.not_found_title")}
        </h2>
        <p className={styles.sideSubtitle}>{errorMessage}</p>
        <Link to="/reports" className={styles.primaryBtn}>
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          <span>{t("reports:detail.back_to_reports")}</span>
        </Link>
      </div>
    );
  }

  if (!report) return null;

  const hasActiveToken = report.access_tokens.some((tok) => tok.is_active);
  const deliveryContactRecord =
    report.patient.contacts?.find((c) => c.kind === deliveryChannel) ?? null;
  const hasEmailContact =
    report.patient.contacts?.some((c) => c.kind === "email") ?? false;

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        backLink={
          <Link to="/reports" className={styles.backLink}>
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t("reports:list.title")}</span>
          </Link>
        }
        title={<bdi dir="ltr">{report.sample.accession_id}</bdi>}
        subtitle={`${report.patient.full_name} · ${report.patient.mrn}`}
        summary={statusLabel("report", report.status, (key) =>
          t(`common:${key}`),
        )}
        actions={
          <>
            {canRegenerate && (
              <button
                type="button"
                onClick={() => void handleRegenerate()}
                disabled={
                  isRegenerating || report.generation_status === "running"
                }
                className={styles.neutralBtn}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    isRegenerating || report.generation_status === "running"
                      ? styles.spinIcon
                      : ""
                  }`}
                  aria-hidden="true"
                />
                <span>{t("reports:detail.regenerate")}</span>
              </button>
            )}
            {canDeliver && (
              <button
                type="button"
                onClick={() => {
                  setDeliveryError(null);
                  setShowDeliveryModal(true);
                }}
                className={styles.primaryBtn}
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t("reports:detail.deliver")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={isDownloadingPdf}
              aria-busy={isDownloadingPdf}
              className={styles.neutralBtn}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("reports:detail.print_pdf")}</span>
            </button>
          </>
        }
      />

      {errorMessage && (
        <div role="alert" className={styles.alertCard}>
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className={styles.neutralBtn}
            aria-label={t("common:actions.close")}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {report.generation_status === "failed" && (
        <div role="alert" className={styles.alertCard}>
          <div>
            <strong>{t("reports:detail.gen_failed")}</strong>{" "}
            <span>
              {report.generation_error || t("reports:detail.gen_failed_body")}
            </span>
          </div>
          {canRegenerate && (
            <button
              type="button"
              onClick={() => void handleRegenerate()}
              disabled={isRegenerating}
              className={styles.dangerOutlineBtn}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRegenerating ? styles.spinIcon : ""}`}
                aria-hidden="true"
              />
              <span>{t("reports:detail.regenerate_pdf")}</span>
            </button>
          )}
        </div>
      )}

      {report.generation_status === "running" && (
        <div className={styles.runningCard}>
          <span>{t("reports:detail.rendering")}</span>
          <button
            type="button"
            onClick={() => void fetchDetail({ silent: true })}
            className={styles.neutralBtn}
          >
            {t("common:actions.refresh")}
          </button>
        </div>
      )}

      <div className={styles.mainGrid}>
        <section className={styles.paperCard}>
          <div className={styles.paperHeader}>
            <div className={styles.brandGroup}>
              <div className={styles.brandMonogram}>LF</div>
              <div>
                <h2 className={styles.brandTitle}>
                  {report.branding?.display_name ||
                    t("reports:detail.brand_fallback")}
                </h2>
                <p className={styles.brandSub}>
                  {report.sample.branch?.name ||
                    t("reports:detail.lab_report_fallback")}
                </p>
              </div>
            </div>
            <div>
              <span className={styles.confidentialChip}>
                {t("reports:detail.confidential")}
              </span>
              <p className={styles.brandSub} dir="ltr">
                {report.sample.accession_id}
              </p>
            </div>
          </div>

          <div className={styles.demoGrid}>
            <div>
              <span className={styles.demoLabel}>
                {t("reports:detail.patient")}
              </span>
              <span className={styles.demoValue}>
                <bdi dir="ltr">{report.patient.full_name}</bdi>
              </span>
              <span className={styles.demoSub}>
                {report.patient.age_years != null ? (
                  <>
                    {report.patient.gender ? `${report.patient.gender} · ` : ""}
                    <bdi dir="ltr">{report.patient.age_years}Y</bdi>
                  </>
                ) : (
                  t("reports:detail.age_not_recorded")
                )}
              </span>
            </div>
            <div>
              <span className={styles.demoLabel}>MRN</span>
              <span className={styles.demoValue}>
                <bdi dir="ltr">{report.patient.mrn}</bdi>
              </span>
              <span className={styles.demoSub}>
                <bdi dir="ltr">
                  {report.patient.phone && !/^0+$/.test(report.patient.phone)
                    ? report.patient.phone
                    : t("reports:detail.no_phone")}
                </bdi>
              </span>
            </div>
            <div>
              <span className={styles.demoLabel}>
                {t("reports:detail.accession_id")}
              </span>
              <span className={styles.demoValue}>
                <bdi dir="ltr">{report.sample.accession_id}</bdi>
              </span>
              <span className={styles.demoSub}>
                {t("reports:detail.branch")}:{" "}
                {report.sample.branch?.name ||
                  t("reports:detail.main_reference")}
              </span>
            </div>
            <div>
              <span className={styles.demoLabel}>
                {t("reports:detail.reported_date")}
              </span>
              <span className={styles.demoValue}>
                <bdi dir="ltr">{formatDate(report.created_at)}</bdi>
              </span>
              <span className={styles.demoSub}>
                {report.current_version > 0
                  ? t("reports:detail.version_n", {
                      version: report.current_version,
                    })
                  : t("reports:detail.pdf_not_generated")}
              </span>
            </div>
          </div>

          <div>
            {(() => {
              const currentResults = report.results.filter(
                (r) => r.status !== "withdrawn" && r.status !== "rejected",
              );
              const historyResults = report.results.filter(
                (r) => r.status === "withdrawn" || r.status === "rejected",
              );
              const primaryRows =
                currentResults.length > 0 ? currentResults : report.results;
              const secondaryRows =
                currentResults.length > 0 ? historyResults : [];
              const renderFlag = (res: ReportDetail["results"][number]) => {
                if (res.status === "withdrawn" || res.status === "rejected") {
                  return (
                    <span className={styles.mutedNotRecorded}>
                      {t("reports:detail.not_recorded")}
                    </span>
                  );
                }
                if (res.flag === "critical") {
                  return (
                    <span className={styles.flagCritical}>
                      {t("common:status.flag.critical")}
                    </span>
                  );
                }
                if (
                  res.flag === "high" ||
                  res.flag === "low" ||
                  res.flag === "abnormal"
                ) {
                  return (
                    <span className={styles.flagAbnormal}>
                      {t(`common:status.flag.${res.flag}`)}
                    </span>
                  );
                }
                // Never read a missing flag as "Normal": the server sends none
                // when it could not judge the value.
                return res.flag === "normal" ? (
                  <span>{t("common:status.flag.normal")}</span>
                ) : (
                  <span className={styles.mutedNotRecorded}>
                    {t("reports:detail.no_flag")}
                  </span>
                );
              };
              const renderRow = (res: ReportDetail["results"][number]) => (
                <tr key={res.id} className={styles.tbodyRow}>
                  <td className={styles.td}>
                    <strong>{res.test_name}</strong>
                    <div className={styles.demoSub}>
                      <bdi dir="ltr">{res.test_code}</bdi>
                    </div>
                  </td>
                  <td className={styles.td}>
                    <strong>
                      <bdi dir="ltr" className={styles.resultMono}>
                        {res.value}
                      </bdi>
                    </strong>
                  </td>
                  <td className={styles.td}>
                    {res.unit ? (
                      <bdi dir="ltr">{res.unit}</bdi>
                    ) : (
                      <span className={styles.mutedNotRecorded}>
                        {t("reports:detail.not_recorded")}
                      </span>
                    )}
                  </td>
                  <td className={styles.td}>{renderFlag(res)}</td>
                  <td className={styles.td}>
                    {statusLabel("result", res.status, (key) =>
                      t(`common:${key}`),
                    )}
                  </td>
                </tr>
              );
              return (
                <>
                  <h3 className={styles.sectionHeading}>
                    {t("reports:detail.results_title")}
                  </h3>
                  <div className={styles.tableBox}>
                    <table className={styles.table}>
                      <thead className={styles.thead}>
                        <tr>
                          <th className={styles.th} scope="col">
                            {t("reports:detail.th_investigation")}
                          </th>
                          <th className={styles.th} scope="col">
                            {t("reports:detail.th_result")}
                          </th>
                          <th className={styles.th} scope="col">
                            {t("reports:detail.th_unit")}
                          </th>
                          <th className={styles.th} scope="col">
                            {t("reports:detail.th_flag")}
                          </th>
                          <th className={styles.th} scope="col">
                            {t("reports:detail.th_status")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {primaryRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className={styles.td}>
                              <span className={styles.mutedNotRecorded}>
                                {t("reports:detail.no_results")}
                              </span>
                            </td>
                          </tr>
                        ) : (
                          primaryRows.map(renderRow)
                        )}
                      </tbody>
                    </table>
                  </div>
                  {secondaryRows.length > 0 && (
                    <div className={styles.versionHistory}>
                      <h4 className={styles.sectionHeading}>
                        {t("reports:detail.superseded_results")}
                      </h4>
                      <div className={styles.tableBox}>
                        <table className={styles.table}>
                          <thead className={styles.thead}>
                            <tr>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_investigation")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_result")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_unit")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_reason")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_status")}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {secondaryRows.map((res) => (
                              <tr key={res.id} className={styles.tbodyRow}>
                                <td className={styles.td}>
                                  <strong>{res.test_name}</strong>
                                  <div className={styles.demoSub}>
                                    <bdi dir="ltr">{res.test_code}</bdi>
                                  </div>
                                </td>
                                <td className={styles.td}>
                                  <bdi dir="ltr" className={styles.resultMono}>
                                    {res.value}
                                  </bdi>
                                </td>
                                <td className={styles.td}>
                                  {res.unit ? (
                                    <bdi dir="ltr">{res.unit}</bdi>
                                  ) : (
                                    <span className={styles.mutedNotRecorded}>
                                      {t("reports:detail.not_recorded")}
                                    </span>
                                  )}
                                </td>
                                <td className={styles.td}>
                                  {res.amend_reason || (
                                    <span className={styles.mutedNotRecorded}>
                                      {t("reports:detail.not_recorded")}
                                    </span>
                                  )}
                                </td>
                                <td className={styles.td}>
                                  {statusLabel("result", res.status, (key) =>
                                    t(`common:${key}`),
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {report.versions.length > 0 && (
                    <div className={styles.versionHistory}>
                      <h4 className={styles.sectionHeading}>
                        {t("reports:detail.version_history_title")}
                      </h4>
                      <div className={styles.tableBox}>
                        <table className={styles.table}>
                          <thead className={styles.thead}>
                            <tr>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_version")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_date")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_actor")}
                              </th>
                              <th className={styles.th} scope="col">
                                {t("reports:detail.th_reason")}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.versions.map((ver) => {
                              const amendReason =
                                ver.version > 1
                                  ? (report.results.find(
                                      (r) =>
                                        r.status !== "withdrawn" &&
                                        r.status !== "rejected" &&
                                        r.amend_reason,
                                    )?.amend_reason ??
                                    t("reports:detail.amended_release"))
                                  : t("reports:detail.initial_release");
                              return (
                                <tr key={ver.id} className={styles.tbodyRow}>
                                  <td className={styles.td}>
                                    <bdi dir="ltr">{`v${ver.version}`}</bdi>
                                  </td>
                                  <td className={styles.td}>
                                    <bdi dir="ltr">
                                      {formatDateTime(ver.created_at)}
                                    </bdi>
                                  </td>
                                  <td className={styles.td}>
                                    <bdi dir="ltr">
                                      {ver.generated_by_email ||
                                        t("reports:detail.not_recorded")}
                                    </bdi>
                                  </td>
                                  <td className={styles.td}>{amendReason}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <div className={styles.paperFooter}>
            <span>{t("reports:detail.verified")}</span>
            <span>{t("reports:detail.end_of_report")}</span>
          </div>
        </section>

        <aside className={styles.sidebar}>
          <div className={styles.sideCard}>
            <div>
              <h3 className={styles.sideTitle}>
                {t("reports:detail.access_title")}
              </h3>
              <p className={styles.sideSubtitle}>
                {t("reports:detail.access_subtitle")}
              </p>
            </div>

            {patientAccessUrl ? (
              <>
                <div className={styles.linkBox}>
                  <div className="flex items-start gap-1.5 min-w-0">
                    <LinkIcon
                      className="w-3.5 h-3.5 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <a
                      href={patientAccessUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.linkText}
                    >
                      <bdi dir="ltr">{patientAccessUrl}</bdi>
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={styles.neutralBtn}
                  >
                    {copiedLink ? (
                      <Check className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {copiedLink
                        ? t("common:toast.copied")
                        : t("common:actions.copy")}
                    </span>
                  </button>
                </div>
                <p className={styles.demoSub}>
                  {t("reports:detail.reissue_still_active")}
                </p>
              </>
            ) : hasActiveToken ? (
              <div className={styles.successNote}>
                {t("reports:detail.active_token_note")}
              </div>
            ) : (
              <div className={styles.mutedNote}>
                {t("reports:detail.no_active_links")}
              </div>
            )}

            <div className="flex items-center gap-2">
              {canIssueToken && (
                <button
                  type="button"
                  onClick={() => void handleIssueToken()}
                  disabled={issuingToken}
                  className={styles.neutralBtn}
                >
                  <RefreshCw
                    className={`w-3 h-3 ${issuingToken ? styles.spinIcon : ""}`}
                    aria-hidden="true"
                  />
                  <span>
                    {hasActiveToken || activeLink
                      ? t("reports:detail.reissue_link")
                      : t("reports:detail.issue_link")}
                  </span>
                </button>
              )}

              {canRevokeToken && (hasActiveToken || activeLink) && (
                <button
                  type="button"
                  onClick={() => setConfirmRevoke(true)}
                  disabled={revokingToken}
                  className={styles.dangerOutlineBtn}
                >
                  <Ban className="w-3 h-3" aria-hidden="true" />
                  <span>{t("reports:detail.revoke_links")}</span>
                </button>
              )}
            </div>
          </div>

          <div className={styles.sideCard}>
            <h3 className={styles.sideTitle}>
              {t("reports:detail.deliveries_title")}
            </h3>
            {report.deliveries.length === 0 ? (
              <p className={styles.mutedNotRecorded}>
                {t("reports:detail.no_deliveries")}
              </p>
            ) : (
              report.deliveries.map((d) => (
                <div key={d.id} className={styles.deliveryItem}>
                  <div className={styles.deliveryLeft}>
                    <div className={styles.channelBadge}>
                      {d.channel === "whatsapp" ? "WA" : "EM"}
                    </div>
                    <div>
                      <div>
                        <strong className="capitalize">{d.channel}</strong>{" "}
                        <span>
                          (
                          {t(`reports:list.delivery.${d.status}`, {
                            defaultValue: d.status,
                          })}
                          )
                        </span>
                      </div>
                      <div className={styles.demoSub}>
                        {d.contact_value ? (
                          <bdi dir="ltr">{d.contact_value}</bdi>
                        ) : (
                          <span className={styles.mutedNotRecorded}>
                            {t("reports:detail.not_recorded")}
                          </span>
                        )}
                      </div>
                      {(d.status === "failed" || d.status === "bounced") &&
                        d.last_error && (
                          <div className={styles.deliveryErrorText}>
                            {d.last_error}
                          </div>
                        )}
                    </div>
                  </div>
                  <div className={styles.demoSub}>
                    <bdi dir="ltr">{formatDateTime(d.created_at)}</bdi>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className={styles.sideCard}>
            <h3 className={styles.sectionHeading}>
              {t("reports:detail.audit_title")}
            </h3>
            <div className={styles.auditRow}>
              <span>{t("reports:detail.accession_id")}</span>
              <bdi dir="ltr">{report.sample.accession_id}</bdi>
            </div>
            <div className={styles.auditRow}>
              <span>{t("reports:detail.report_versions")}</span>
              <span>
                {report.versions.length > 0
                  ? t("reports:detail.generated_count", {
                      count: report.versions.length,
                    })
                  : t("reports:detail.not_generated")}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {showDeliveryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-deliver-modal-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowDeliveryModal(false);
          }}
        >
          <div ref={deliverModalRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <div>
                <h3
                  id="detail-deliver-modal-title"
                  className={styles.modalTitle}
                >
                  {t("reports:detail.deliver_modal_title")}
                </h3>
                <p className={styles.sideSubtitle}>
                  {t("reports:detail.send_to", {
                    name: report.patient.full_name,
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeliveryModal(false)}
                aria-label={t("reports:list.close_dialog")}
                className={styles.neutralBtn}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleDeliverSubmit} className={styles.modalForm}>
              {deliveryError && (
                <div role="alert" className={styles.inlineError}>
                  {deliveryError}
                </div>
              )}

              <div>
                <label className={styles.fieldLabel}>
                  {t("reports:detail.channel")}
                </label>
                <div className={styles.channelGrid}>
                  <button
                    type="button"
                    disabled={!whatsappOn}
                    title={
                      whatsappOn ? undefined : t("common:errors.not_available")
                    }
                    onClick={() => {
                      setDeliveryChannel("whatsapp");
                      setDeliveryError(null);
                    }}
                    className={[
                      styles.channelBtn,
                      deliveryChannel === "whatsapp"
                        ? styles.channelBtnActive
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {t("reports:list.whatsapp")}
                  </button>
                  <button
                    type="button"
                    disabled={!hasEmailContact}
                    title={
                      hasEmailContact
                        ? undefined
                        : t("reports:list.no_email_title")
                    }
                    onClick={() => {
                      setDeliveryChannel("email");
                      setDeliveryError(null);
                    }}
                    className={[
                      styles.channelBtn,
                      deliveryChannel === "email"
                        ? styles.channelBtnActive
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {t("reports:list.email")}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="detail-delivery-contact-input"
                  className={styles.fieldLabel}
                >
                  {t("reports:detail.recipient_contact")}
                </label>
                {deliveryContactRecord ? (
                  <>
                    <input
                      id="detail-delivery-contact-input"
                      type="text"
                      readOnly
                      dir="ltr"
                      value={deliveryContactRecord.value}
                      className={styles.readonlyInput}
                    />
                    <p className={styles.sideSubtitle}>
                      {t("reports:detail.stored_contact", {
                        channel: deliveryChannel,
                      })}
                    </p>
                  </>
                ) : (
                  <div className={styles.warningBox}>
                    {t("reports:detail.no_stored_contact", {
                      channel: deliveryChannel,
                      value:
                        deliveryChannel === "whatsapp"
                          ? t("reports:detail.whatsapp_number")
                          : t("reports:detail.email_address"),
                    })}
                  </div>
                )}
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setShowDeliveryModal(false)}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isDelivering || !deliveryContactRecord}
                  className={styles.primaryBtn}
                >
                  {isDelivering ? (
                    <>
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${styles.spinIcon}`}
                        aria-hidden="true"
                      />
                      <span>{t("reports:detail.sending")}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t("reports:detail.send")}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ControlsConfirmModal
        isOpen={confirmRevoke}
        title={t("reports:detail.revoke_links")}
        body={t("reports:detail.revoke_confirm")}
        confirmLabel={t("reports:detail.revoke_links")}
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={revokingToken}
        onConfirm={() => void handleRevokeTokens()}
        onCancel={() => setConfirmRevoke(false)}
      />
    </div>
  );
}
export default ReportDetailScreen;
