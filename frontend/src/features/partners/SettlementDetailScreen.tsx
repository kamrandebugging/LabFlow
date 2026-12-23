import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Send,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { formatDate, formatMoney, statusLabel } from "../../lib/format";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsConfirmModal,
  ControlsTimeline,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { PartnerApiError, partnersService } from "./partnersService";
import type { ReferralPartner, Settlement } from "./types";
import styles from "./SettlementDetailScreen.module.css";

// Mirrors backend CANCEL_REASON_MIN (services_settlements.py).
const CANCEL_REASON_MIN = 3;

export const SettlementDetailScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["settlements", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";
  const isManager = user?.role === "manager";
  const isAuthorized = isOwner || isManager;

  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [partner, setPartner] = useState<ReferralPartner | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [isMarkPaidModalOpen, setIsMarkPaidModalOpen] =
    useState<boolean>(false);
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [confirmCancelOpen, setConfirmCancelOpen] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>("");
  const cancelReasonValid = cancelReason.trim().length >= CANCEL_REASON_MIN;

  const markPaidRef = useRef<HTMLDivElement>(null);
  useModalContract(
    isMarkPaidModalOpen,
    () => setIsMarkPaidModalOpen(false),
    markPaidRef,
  );

  const translateError = useCallback(
    (err: unknown): string =>
      messageForError(err, (key) =>
        key.includes(":") ? t(key) : t(`common:${key}`),
      ),
    [t],
  );

  const fetchData = useCallback(async (): Promise<void> => {
    if (!id || !isAuthorized) return;
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const settData = await partnersService.getSettlement(id);
      setSettlement(settData);

      if (settData.referral_partner_id && isOwner) {
        try {
          const partnerData = await partnersService.getPartner(
            settData.referral_partner_id,
          );
          setPartner(partnerData);
        } catch {
          // Non-critical if partner lookup fails
        }
      }
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setErrorMsg(translateError(err));
      } else {
        setErrorMsg(t("settlements:errors.load_detail_failed"));
      }
    } finally {
      setIsLoading(false);
    }
  }, [id, isAuthorized, isOwner, translateError, t]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const executeMutation = async (
    mutationFn: (version: string) => Promise<Settlement>,
    successMessage: string,
  ): Promise<void> => {
    if (!settlement || !isOwner) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const updated = await mutationFn(settlement.version);
      setSettlement(updated);
      pushSuccessToast(successMessage);
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        if (err.code === "version_conflict") {
          await fetchData();
          setErrorMsg(t("settlements:errors.version_conflict"));
        } else {
          setErrorMsg(translateError(err));
        }
      } else {
        setErrorMsg(t("settlements:errors.action_failed"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApprove = () => {
    void executeMutation(
      (version) => partnersService.approveSettlement(id!, version),
      t("settlements:toast.approved"),
    );
  };

  const handleConfirmCancel = () => {
    if (!cancelReasonValid) return;
    const reason = cancelReason.trim();
    setConfirmCancelOpen(false);
    setCancelReason("");
    void executeMutation(
      (version) => partnersService.cancelSettlement(id!, version, reason),
      t("settlements:toast.cancelled"),
    );
  };

  const handleMarkPaidSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlement || !isOwner) return;
    setIsMarkPaidModalOpen(false);

    void executeMutation(
      (version) =>
        partnersService.markPaidSettlement(
          id!,
          version,
          paymentReference.trim() || undefined,
        ),
      paymentReference
        ? t("settlements:toast.marked_paid_ref", {
            reference: paymentReference,
          })
        : t("settlements:toast.marked_paid"),
    );
  };

  const handleSendStatement = async () => {
    if (!settlement || !isOwner) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      await partnersService.sendSettlement(id!);
      pushSuccessToast(t("settlements:toast.statement_queued"));
      await fetchData();
    } catch (err: unknown) {
      if (err instanceof PartnerApiError) {
        setErrorMsg(translateError(err));
      } else {
        setErrorMsg(t("settlements:errors.send_statement_failed"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isAuthorized) {
    return (
      <div className={styles.accessScreen}>
        <div className={styles.accessCard}>
          <AlertTriangle className="w-8 h-8" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold">
            {t("settlements:access.title")}
          </h2>
          <p className="m-0 text-sm">{t("settlements:access.body_detail")}</p>
          <Link to="/partners" className={styles.primaryBtn}>
            {t("settlements:access.back_to_partners")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.partnerTopRow}>
        <div>
          <Link to="/settlements" className={styles.backLink}>
            <ArrowLeft
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("common:nav.settlements")}</span>
          </Link>
          <h1 className="m-0 text-2xl font-extrabold">
            {settlement
              ? `${t("settlements:detail.heading")} — ${partner?.name || t("settlements:unknown_partner")} — ${settlement.period}`
              : t("common:nav.settlements")}
          </h1>
          {settlement && (
            <p className="m-0 mt-1 text-sm">
              <span>
                {statusLabel(
                  "settlement",
                  settlement.status.toLowerCase(),
                  (key) => t(`common:${key}`),
                )}
              </span>
              {" · "}
              <bdi dir="ltr" className={styles.moneyMono}>
                {formatMoney(settlement.total, lang)}
              </bdi>
            </p>
          )}
        </div>
        {settlement && (
          <a
            href={partnersService.getStatementPdfUrl(settlement.id)}
            download
            className={styles.neutralBtn}
          >
            <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
            <span>{t("settlements:actions.download_statement")}</span>
          </a>
        )}
      </header>

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className={styles.skeletonBox} />
      ) : settlement ? (
        <>
          <section className={styles.card}>
            <div className={styles.partnerTopRow}>
              <div>
                <h2 className="m-0 text-lg font-bold">
                  {partner ? (
                    <bdi dir="ltr">{partner.name}</bdi>
                  ) : (
                    t("settlements:unknown_partner")
                  )}
                </h2>
                <div className={styles.metaRow}>
                  {partner?.phone && (
                    <span>
                      <strong>{t("common:labels.phone")}:</strong>{" "}
                      <bdi dir="ltr">{partner.phone}</bdi>
                    </span>
                  )}
                  {partner?.email && (
                    <span>
                      <strong>{t("common:labels.email")}:</strong>{" "}
                      <bdi dir="ltr">{partner.email}</bdi>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <ControlsTimeline
              steps={[
                {
                  key: "created",
                  label: t("settlements:timeline.created"),
                  timestamp: formatDate(settlement.created_at),
                  done: true,
                },
                {
                  key: "approved",
                  label: t("settlements:timeline.approved"),
                  timestamp: settlement.approved_at
                    ? formatDate(settlement.approved_at)
                    : null,
                  done: Boolean(settlement.approved_at),
                },
                {
                  key: "sent",
                  label: t("settlements:timeline.sent"),
                  timestamp:
                    settlement.status === "SENT" || settlement.status === "PAID"
                      ? formatDate(settlement.updated_at)
                      : null,
                  done:
                    settlement.status === "SENT" ||
                    settlement.status === "PAID",
                },
                {
                  key: "paid",
                  label: t("settlements:timeline.paid"),
                  timestamp:
                    settlement.status === "PAID"
                      ? formatDate(settlement.updated_at)
                      : null,
                  done: settlement.status === "PAID",
                },
              ]}
              pendingLabel={t("settlements:timeline.not_yet")}
            />
          </section>

          {isOwner && settlement.status !== "CANCELLED" && (
            <section className={styles.card}>
              <h3 className={styles.sectionHeading}>
                {t("settlements:workflow.title")}
              </h3>
              <div className={styles.actionsRow}>
                {settlement.status === "DRAFT" && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleApprove}
                    className={`${styles.primaryBtn} ${isSubmitting ? styles.primaryBtnBusy : ""}`}
                  >
                    {isSubmitting && (
                      <Loader2
                        className={`w-3.5 h-3.5 ${styles.spinIcon}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isSubmitting
                        ? t("settlements:actions.approving")
                        : t("settlements:actions.approve")}
                    </span>
                  </button>
                )}

                {(settlement.status === "APPROVED" ||
                  settlement.status === "SENT") && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleSendStatement()}
                    className={styles.neutralBtn}
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isSubmitting
                        ? t("settlements:actions.sending")
                        : t("settlements:actions.send_statement")}
                    </span>
                  </button>
                )}

                {settlement.status === "SENT" && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setPaymentReference("");
                      setIsMarkPaidModalOpen(true);
                    }}
                    className={styles.primaryBtn}
                  >
                    <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t("settlements:actions.mark_paid")}</span>
                  </button>
                )}

                {settlement.status !== "PAID" && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setConfirmCancelOpen(true)}
                    className={styles.dangerOutlineBtn}
                  >
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t("settlements:actions.cancel_settlement")}</span>
                  </button>
                )}
              </div>
            </section>
          )}

          <section className={styles.tableCard}>
            <div className={styles.tableHeader}>
              <div>
                <h2 className="m-0 text-sm font-bold">
                  {t("settlements:lines.title")}
                </h2>
                <p className="m-0 text-xs">{t("settlements:lines.subtitle")}</p>
              </div>
              {/* The ledger and partner records are Owner-only. */}
              {isOwner ? (
                <Link
                  to={`/partners/ledger?partner_id=${settlement.referral_partner_id}`}
                  className={styles.backLink}
                >
                  <span>{t("settlements:lines.open_ledger")}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>

            {!settlement.lines || settlement.lines.length === 0 ? (
              <div className="p-8 text-center text-xs">
                {t("settlements:lines.empty")}
              </div>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead className={styles.thead}>
                    <tr>
                      <th className={styles.th}>#</th>
                      <th className={styles.th}>
                        {t("settlements:lines.ledger_entry")}
                      </th>
                      <th className={styles.th}>
                        {t("settlements:lines.entry_period")}
                      </th>
                      <th className={`${styles.th} ${styles.thEnd}`}>
                        {t("common:labels.amount")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {settlement.lines.map((line, index) => (
                      <tr
                        key={line.id}
                        className={styles.tbodyRow}
                        data-testid={`line-row-${line.id}`}
                      >
                        <td className={styles.td}>
                          <bdi dir="ltr">{index + 1}</bdi>
                        </td>
                        <td className={styles.td}>
                          <Link
                            to={`/partners/ledger?partner_id=${settlement.referral_partner_id}&period=${line.entry_period}`}
                            className={styles.backLink}
                          >
                            <bdi dir="ltr">
                              {line.invoice_number
                                ? line.invoice_number
                                : line.entry_date
                                  ? formatDate(line.entry_date)
                                  : `#${line.share_ledger_entry_id.slice(0, 8)}`}
                            </bdi>
                            {line.basis_amount && line.percent_applied ? (
                              <span>
                                {" "}
                                ·{" "}
                                <bdi dir="ltr">
                                  <span className={styles.moneyMono}>
                                    {formatMoney(line.basis_amount, lang)}
                                  </span>{" "}
                                  × {line.percent_applied}%
                                </bdi>
                              </span>
                            ) : null}
                          </Link>
                        </td>
                        <td className={styles.td}>
                          <bdi dir="ltr">{line.entry_period}</bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                        >
                          <bdi dir="ltr">{formatMoney(line.amount, lang)}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={styles.tfootRow}>
                      <td className={styles.td} colSpan={3}>
                        {t("settlements:lines.total", {
                          items: settlement.lines.length,
                        })}
                      </td>
                      <td
                        className={`${styles.td} ${styles.tdEnd} ${styles.moneyMono}`}
                      >
                        <bdi dir="ltr">
                          {formatMoney(settlement.total, lang)}
                        </bdi>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {isMarkPaidModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mark-paid-title"
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsMarkPaidModalOpen(false);
          }}
        >
          <div ref={markPaidRef} className={styles.modalPanel}>
            <div className={styles.modalHeader}>
              <h3 id="mark-paid-title" className={styles.modalTitle}>
                {t("settlements:modal.title")}
              </h3>
              <button
                type="button"
                onClick={() => setIsMarkPaidModalOpen(false)}
                className={styles.neutralBtn}
                aria-label={t("common:actions.close")}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleMarkPaidSubmit} className={styles.modalForm}>
              <p className="m-0">
                {t("settlements:modal.body_prefix")}{" "}
                <strong className={styles.moneyMono} dir="ltr">
                  {formatMoney(settlement?.total, lang)}
                </strong>
                {t("settlements:modal.body_suffix")}
              </p>

              <div>
                <label className={styles.fieldLabel}>
                  {t("settlements:modal.payment_reference")}
                </label>
                <input
                  type="text"
                  placeholder={t(
                    "settlements:modal.payment_reference_placeholder",
                  )}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  className={styles.formInput}
                />
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setIsMarkPaidModalOpen(false)}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={styles.primaryBtn}
                >
                  {isSubmitting
                    ? t("settlements:actions.confirming")
                    : t("settlements:actions.confirm_payment")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ControlsConfirmModal
        isOpen={confirmCancelOpen}
        title={t("settlements:actions.cancel_settlement")}
        body={
          <div>
            <p className="m-0">{t("settlements:confirm.cancel")}</p>
            <label
              htmlFor="settlement-cancel-reason"
              className={styles.fieldLabel}
            >
              {t("settlements:confirm.cancel_reason_label")} *
            </label>
            <textarea
              id="settlement-cancel-reason"
              data-testid="settlement-cancel-reason"
              value={cancelReason}
              maxLength={500}
              rows={3}
              required
              placeholder={t("settlements:confirm.cancel_reason_placeholder")}
              onChange={(e) => setCancelReason(e.target.value)}
              className={styles.formInput}
            />
          </div>
        }
        confirmLabel={t("settlements:actions.cancel_settlement")}
        cancelLabel={t("common:actions.cancel")}
        closeAriaLabel={t("common:actions.close")}
        busy={isSubmitting}
        confirmDisabled={!cancelReasonValid}
        onConfirm={handleConfirmCancel}
        onCancel={() => {
          setConfirmCancelOpen(false);
          setCancelReason("");
        }}
      />
    </div>
  );
};
export default SettlementDetailScreen;
