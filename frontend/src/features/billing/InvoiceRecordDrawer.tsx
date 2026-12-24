import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, Printer } from "lucide-react";

import { billingService } from "./billingService";
import type {
  InvoiceDetail,
  InvoiceHistoryEvent,
  InvoiceStatus,
} from "./types";
import {
  formatDateTime,
  formatMoney,
  statusLabel,
  formatInvoiceId,
} from "../../lib/format";
import { messageForError } from "../../lib/errors";
import { canSeePartnerNames } from "../auth/access";
import { useAuthStore } from "../auth/authStore";
import { VeylaDrawer } from "../patients/VeylaDrawer";
import record from "../patients/PatientRecord.module.css";
import styles from "./InvoiceDetailScreen.module.css";
import { PaymentSuccessModal } from "./components";

interface InvoiceRecordDrawerProps {
  invoiceId: string;
  onClose: () => void;
  /** Opens the full invoice page for payment / refund / cancel actions. */
  service?: typeof billingService;
}

const STATUS_CLASS: Record<InvoiceStatus, string | undefined> = {
  draft: styles.statusUnknown,
  unpaid: styles.statusUnpaid,
  partial: styles.statusPartial,
  paid: styles.statusPaid,
  refunded: styles.statusRefunded,
  cancelled: styles.statusCancelled,
  voided: styles.statusCancelled,
};

/** The server cancels an invoice only before any money is settled on it. */
const CANCELLABLE = new Set<InvoiceStatus>(["draft", "unpaid"]);

/**
 * Invoice record in the same right-side drawer as a patient record:
 * identity header, Overview | Payments tabs, sticky footer.
 */
export function InvoiceRecordDrawer({
  invoiceId,
  onClose,
  service = billingService,
}: InvoiceRecordDrawerProps): JSX.Element {
  const { t } = useTranslation(["billing", "common"]);
  const location = useLocation();
  const navigate = useNavigate();
  const role = useAuthStore((state) => state.user?.role);
  const isOwner = role === "owner";
  // Refunds and credit notes are Owner/Manager only (server BL-7).
  const canReverse = isOwner || role === "manager";
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const initialTab = useMemo(() => {
    const requested = new URLSearchParams(location.search).get("tab");
    if ((requested === "refund" || requested === "credit") && !canReverse) {
      return "overview";
    }
    return requested === "settle" ||
      requested === "refund" ||
      requested === "payments" ||
      requested === "history" ||
      requested === "credit"
      ? requested
      : "overview";
  }, [location.search, canReverse]);
  const [tab, setTab] = useState<
    | "overview"
    | "settle"
    | "refund"
    | "payments"
    | "history"
    | "credit"
    | "cancel"
  >(initialTab);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<InvoiceHistoryEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<
    "cash" | "card" | "bank_transfer" | "easypaisa" | "jazzcash" | "other"
  >("cash");
  const [reference, setReference] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [creditMethod, setCreditMethod] = useState("cash");
  const [voidReason, setVoidReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lastPayment, setLastPayment] = useState<{
    amount: string;
    method: string;
    reference?: string | null;
  } | null>(null);

  const reload = () => setReloadKey((n) => n + 1);

  // History loads lazily when its tab opens (and after every action reload).
  useEffect(() => {
    if (tab !== "history") return;
    let active = true;
    setHistoryLoading(true);
    setHistoryError(null);
    service
      .getInvoiceHistory(invoiceId)
      .then((data) => {
        if (active) setHistory(data.events ?? []);
      })
      .catch((err: unknown) => {
        if (active) setHistoryError(messageForError(err, t));
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, invoiceId, service, t, reloadKey]);

  const submitSettle = async (kind: "payment" | "refund") => {
    if (!invoice) return;
    if (kind === "refund" && !refundReason.trim()) {
      setActionError(t("billing:detail.refund_reason_required"));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await service.recordPayment(invoice.id, {
        kind,
        method,
        amount,
        // The refund form hides the field for cash; never store a leftover.
        reference:
          kind === "refund" && method === "cash"
            ? null
            : reference.trim() || null,
        refund_reason: kind === "refund" ? refundReason.trim() : null,
      });
      if (kind === "payment") {
        setLastPayment({
          amount: Number(amount).toFixed(2),
          method,
          reference: reference || null,
        });
      }
      setAmount("");
      setReference("");
      setRefundReason("");
      reload();
      setTab("payments");
    } catch (err: unknown) {
      setActionError(messageForError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const voidCreditNote = async (noteId: string) => {
    if (!invoice) return;
    if (!voidReason.trim()) {
      setActionError(t("billing:detail.credit_note_reason_required"));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await service.voidCreditNote(invoice.id, noteId, voidReason.trim());
      setVoidReason("");
      reload();
    } catch (err: unknown) {
      setActionError(messageForError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const issueCreditNote = async () => {
    if (!invoice) return;
    if (!creditReason.trim()) {
      setActionError(t("billing:detail.credit_note_reason_required"));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await service.issueCreditNote(
        invoice.id,
        invoice.net_paid || invoice.total,
        creditReason.trim(),
        creditMethod,
      );
      setCreditReason("");
      reload();
      setTab("history");
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      setActionError(
        code === "credit_note_exceeds_net_paid" ||
          code === "credit_note_amount_mismatch"
          ? t("billing:detail.credit_note_amount_mismatch")
          : messageForError(err, t),
      );
    } finally {
      setBusy(false);
    }
  };

  // An error belongs to the form that raised it.
  const openTab = (next: typeof tab) => {
    setActionError(null);
    setTab(next);
  };

  const cancelInvoice = async () => {
    const reason = cancelReason.trim();
    if (!invoice || !reason) return;
    setBusy(true);
    setActionError(null);
    try {
      await service.cancelInvoice(invoice.id, reason);
      setCancelReason("");
      setTab("overview");
      reload();
    } catch (err: unknown) {
      setActionError(
        (err as { code?: string }).code === "invalid_state_transition"
          ? t("billing:detail.cancel_not_allowed")
          : messageForError(err, t),
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Deep link /invoices/:id?tab=settle puts the cashier straight into the
  // payment amount field. The query is one-shot; normal tab switches win.
  useEffect(() => {
    if (tab !== "settle" || !invoice) return;
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [tab, invoice]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(null);
    service
      .getInvoice(invoiceId)
      .then((data) => {
        if (active) setInvoice(data);
      })
      .catch((err: unknown) => {
        if (active) setError(messageForError(err, t));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [invoiceId, service, t, reloadKey]);

  const balance = useMemo(() => {
    if (!invoice) return 0;
    if (invoice.balance !== undefined && invoice.balance !== null) {
      return Number.parseFloat(invoice.balance) || 0;
    }
    const hasActiveCN = Boolean(
      invoice.credit_notes && invoice.credit_notes.some((cn) => !cn.voided_at),
    );
    if (invoice.status === "cancelled" || hasActiveCN) {
      return 0;
    }
    const total = Number.parseFloat(invoice.total || "0");
    // Net revenue (payments − refunds − credit notes) is what the invoice has
    // actually kept, so a reversal correctly restores the outstanding balance.
    const paid = Number.parseFloat(
      invoice.net_revenue ?? invoice.net_paid ?? "0",
    );
    if (!Number.isFinite(total) || !Number.isFinite(paid)) return 0;
    return Math.max(0, total - paid);
  }, [invoice]);

  // One credit note per invoice, ever (a voided note keeps its row too), so
  // the issue action disappears as soon as any note exists.
  const anyCreditNote = (invoice?.credit_notes?.length ?? 0) > 0;
  const activeCreditNote = invoice?.credit_notes?.find(
    (note) => !note.voided_at,
  );
  const reversed = Boolean(activeCreditNote) || invoice?.status === "refunded";

  const canCreditNote =
    canReverse &&
    (invoice?.status === "paid" || invoice?.status === "partial") &&
    !anyCreditNote;

  const header = invoice ? (
    <div className={record.nameRow}>
      <h1 className={record.title} dir="ltr">
        {formatInvoiceId(invoice)}
      </h1>
      <span
        className={`${styles.statusBadge} ${STATUS_CLASS[invoice.status] ?? styles.statusUnknown}`}
      >
        {statusLabel("invoice", invoice.status, (key) => t(`common:${key}`))}
      </span>
      <span className={record.branchPill}>
        {invoice.branch_name || t("patients:main_branch")}
      </span>
      <p className={record.metaLine}>
        {invoice.patient_name || "—"} ·{" "}
        <strong className={record.metaStrong}>
          <bdi dir="ltr">{invoice.patient_mrn || "—"}</bdi>
        </strong>{" "}
        · <bdi dir="ltr">{formatDateTime(invoice.created_at)}</bdi>
      </p>
    </div>
  ) : null;

  const footer = invoice ? (
    <>
      {canCreditNote ||
      (CANCELLABLE.has(invoice.status) && tab !== "cancel") ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (canCreditNote) {
              setActionError(null);
              setTab("credit");
              return;
            }
            setActionError(null);
            setTab("cancel");
          }}
          className={record.secondaryButton}
          style={{
            color: "var(--color-danger)",
            borderColor: "var(--color-danger)",
          }}
        >
          {canCreditNote
            ? t("billing:detail.credit_note_action")
            : t("billing:detail.cancel_invoice") || "Cancel Invoice"}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() =>
          window.open(
            `/invoices/${invoice.id}/print`,
            "_blank",
            "noopener,noreferrer",
          )
        }
        className={record.secondaryButton}
      >
        <Printer className={record.buttonIcon} aria-hidden="true" />
        <span>{t("billing:detail.print_receipt")}</span>
      </button>
    </>
  ) : undefined;

  return (
    <>
      <VeylaDrawer
        open
        onClose={onClose}
        title={invoice?.invoice_number || invoice?.id || ""}
        header={header}
        footer={footer}
      >
        <div className={record.drawerShell}>
          {isLoading ? (
            <p className={record.fieldValue}>{t("billing:detail.loading")}</p>
          ) : error || !invoice ? (
            <div role="alert" className={record.alert}>
              <AlertCircle className={record.statusIcon} aria-hidden="true" />
              <span>{error || t("billing:detail.not_found_title")}</span>
            </div>
          ) : (
            <>
              <div
                className={record.drawerTabs}
                role="tablist"
                style={{
                  gridTemplateColumns: `repeat(${4 + Number(canReverse) + Number(canCreditNote)}, 1fr)`,
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "overview" || tab === "cancel"}
                  onClick={() => openTab("overview")}
                  className={`${record.drawerTab} ${tab === "overview" ? record.drawerTabActive : ""}`}
                >
                  {t("common:labels.summary")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "settle"}
                  onClick={() => openTab("settle")}
                  className={`${record.drawerTab} ${tab === "settle" ? record.drawerTabActive : ""}`}
                >
                  {t("billing:detail.record_payment_title")}
                </button>
                {canReverse ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "refund"}
                    onClick={() => openTab("refund")}
                    className={`${record.drawerTab} ${tab === "refund" ? record.drawerTabActive : ""}`}
                  >
                    {t("billing:detail.kind.refund")}
                  </button>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "payments"}
                  onClick={() => openTab("payments")}
                  className={`${record.drawerTab} ${tab === "payments" ? record.drawerTabActive : ""}`}
                >
                  {t("billing:detail.ledger_title")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "history"}
                  onClick={() => openTab("history")}
                  className={`${record.drawerTab} ${tab === "history" ? record.drawerTabActive : ""}`}
                >
                  {t("billing:detail.history_title")}
                </button>
                {canCreditNote ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "credit"}
                    onClick={() => openTab("credit")}
                    className={`${record.drawerTab} ${tab === "credit" ? record.drawerTabActive : ""}`}
                  >
                    {t("billing:detail.credit_note_title")}
                  </button>
                ) : null}
              </div>

              {tab === "overview" ? (
                <>
                  <div className={record.card}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 12,
                      }}
                    >
                      <div>
                        <p className={record.fieldLabel}>
                          {t("billing:detail.gross_subtotal")}
                        </p>
                        <p
                          className={`${record.monoValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {formatMoney(invoice.subtotal, "en")}
                        </p>
                      </div>
                      <div>
                        <p className={record.fieldLabel}>
                          {t("billing:detail.discount_applied")}
                        </p>
                        <p
                          className={`${record.monoValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {formatMoney(invoice.discount_amount, "en")}
                        </p>
                      </div>
                      <div>
                        <p className={record.fieldLabel}>
                          {t("billing:detail.net_payable")}
                        </p>
                        <p
                          className={`${record.fieldValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {formatMoney(invoice.total, "en")}
                        </p>
                      </div>
                      {canSeePartnerNames(role) && (
                        <div>
                          <p className={record.fieldLabel}>
                            {t("billing:detail.referred_by")}
                          </p>
                          <p className={record.fieldValue}>
                            {invoice.referral_partner_name ||
                              (invoice.referral_partner_id
                                ? t("billing:detail.referral_partner_selected")
                                : t("billing:detail.walk_in"))}
                          </p>
                        </div>
                      )}
                      <div>
                        <p className={record.fieldLabel}>
                          {t("billing:detail.balance_due")}
                        </p>
                        <p
                          className={`${record.fieldValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {formatMoney(balance.toFixed(2), "en")}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className={record.card}>
                    <div className={record.cardHead}>
                      <h2 className={record.cardTitle}>
                        {t("billing:detail.lines_title")}
                      </h2>
                    </div>
                    {invoice.items?.length ? (
                      invoice.items.map((item) => (
                        <div key={item.id} className={record.field}>
                          <span className={record.fieldLabel}>
                            {item.description || item.name || "—"}
                          </span>
                          <span
                            className={`${record.fieldValue} ${record.moneyMono}`}
                            dir="ltr"
                          >
                            {item.quantity} ×{" "}
                            {formatMoney(item.unit_price, "en")} ={" "}
                            {formatMoney(item.line_total, "en")}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className={record.fieldLabel}>
                        {t("billing:detail.no_items")}
                      </p>
                    )}
                  </div>
                </>
              ) : tab === "credit" ? (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.credit_note_title")}
                    </h2>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.total_settled")}:{" "}
                      <bdi dir="ltr" className={record.moneyMono}>
                        {formatMoney(invoice.net_paid, "en")}
                      </bdi>
                    </span>
                  </div>

                  {actionError ? (
                    <div role="alert" className={record.alert}>
                      <AlertCircle
                        className={record.statusIcon}
                        aria-hidden="true"
                      />
                      <span>{actionError}</span>
                    </div>
                  ) : null}

                  {anyCreditNote ? (
                    <>
                      {(invoice.credit_notes ?? []).some(
                        (note) => note.voided_at,
                      ) ? (
                        <p className={record.fieldLabel}>
                          {t("billing:detail.credit_note_voided_only_refund")}
                        </p>
                      ) : null}
                      {(invoice.credit_notes ?? []).map((note) => (
                        <div key={note.id} className={record.field}>
                          <span className={record.fieldLabel}>
                            <bdi dir="ltr">{note.number}</bdi> ·{" "}
                            <span className={record.moneyMono}>
                              {formatMoney(note.amount, "en")}
                            </span>{" "}
                            ·{" "}
                            {t(
                              `billing:detail.method.${note.method || "cash"}`,
                            )}
                            {note.voided_at
                              ? ` · ${t("billing:detail.credit_note_voided")}`
                              : ""}
                          </span>
                          <span className={record.fieldLabel}>
                            {note.reason}
                          </span>
                          {note.voided_at ? (
                            <span className={record.fieldLabel}>
                              {t("billing:detail.credit_note_voided_note")}
                            </span>
                          ) : isOwner ? (
                            <div className={record.field}>
                              <input
                                type="text"
                                value={voidReason}
                                onChange={(e) => setVoidReason(e.target.value)}
                                className={styles.input}
                                placeholder={t(
                                  "billing:detail.credit_note_void_hint",
                                )}
                              />
                              <button
                                type="button"
                                disabled={busy || !voidReason.trim()}
                                onClick={() => void voidCreditNote(note.id)}
                                className={record.secondaryButton}
                                style={{ marginTop: 8 }}
                              >
                                {t("billing:detail.credit_note_void")}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </>
                  ) : (
                    <>
                      <p className={record.fieldLabel}>
                        {t("billing:detail.credit_note_explain", {
                          amount: formatMoney(
                            invoice.net_paid || invoice.total,
                            "en",
                          ),
                        })}
                      </p>

                      <label className={record.field}>
                        <span className={record.fieldLabel}>
                          {t("billing:detail.credit_note_reason")} *
                        </span>
                        <input
                          type="text"
                          value={creditReason}
                          onChange={(e) => setCreditReason(e.target.value)}
                          className={styles.input}
                          placeholder={t(
                            "billing:detail.credit_note_reason_hint",
                          )}
                        />
                      </label>

                      <label className={record.field}>
                        <span className={record.fieldLabel}>
                          {t("billing:detail.credit_note_method")}
                        </span>
                        <select
                          value={creditMethod}
                          onChange={(e) => setCreditMethod(e.target.value)}
                          className={styles.input}
                        >
                          {[
                            "cash",
                            "card",
                            "bank_transfer",
                            "easypaisa",
                            "jazzcash",
                            "other",
                          ].map((method) => (
                            <option key={method} value={method}>
                              {t(`billing:detail.method.${method}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className={record.field}>
                        <span className={record.fieldLabel}>
                          {t("billing:detail.credit_note_amount_label")}
                        </span>
                        <span
                          className={`${record.fieldValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {formatMoney(invoice.net_paid || invoice.total, "en")}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busy || !creditReason.trim()}
                        onClick={() => void issueCreditNote()}
                        className={record.primaryButton}
                      >
                        {t("billing:detail.credit_note_confirm")}
                      </button>
                    </>
                  )}
                </div>
              ) : tab === "cancel" ? (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.cancel_modal_title")}
                    </h2>
                  </div>
                  <p className={record.fieldLabel}>
                    {t("billing:detail.cancel_modal_body")}
                  </p>
                  {actionError ? (
                    <div role="alert" className={record.alert}>
                      <AlertCircle
                        className={record.statusIcon}
                        aria-hidden="true"
                      />
                      <span>{actionError}</span>
                    </div>
                  ) : null}
                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.cancel_reason_label")} *
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className={styles.input}
                      placeholder={t(
                        "billing:detail.cancel_reason_placeholder",
                      )}
                    />
                  </label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => openTab("overview")}
                      className={record.secondaryButton}
                    >
                      {t("billing:detail.keep_invoice")}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !cancelReason.trim()}
                      onClick={() => void cancelInvoice()}
                      className={record.primaryButton}
                    >
                      {t("billing:detail.confirm_cancel")}
                    </button>
                  </div>
                </div>
              ) : tab === "refund" ? (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.kind.refund")}
                    </h2>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.total_settled")}:{" "}
                      <bdi dir="ltr" className={record.moneyMono}>
                        {formatMoney(invoice.net_paid, "en")}
                      </bdi>
                    </span>
                  </div>

                  {reversed ? (
                    <p className={record.fieldLabel}>
                      {t("billing:detail.reversed_notice")}
                    </p>
                  ) : null}

                  {actionError ? (
                    <div role="alert" className={record.alert}>
                      <AlertCircle
                        className={record.statusIcon}
                        aria-hidden="true"
                      />
                      <span>{actionError}</span>
                    </div>
                  ) : null}

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("common:labels.amount")}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className={`${styles.input} ${styles.moneyMono}`}
                      dir="ltr"
                    />
                  </label>

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.payment_method_label")}
                    </span>
                    <select
                      value={method}
                      onChange={(e) =>
                        setMethod(e.target.value as typeof method)
                      }
                      className={styles.input}
                    >
                      {(
                        [
                          "cash",
                          "card",
                          "bank_transfer",
                          "easypaisa",
                          "jazzcash",
                          "other",
                        ] as const
                      ).map((m) => (
                        <option key={m} value={m}>
                          {t(`billing:detail.method.${m}`)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("common:labels.reason")}{" "}
                      <span style={{ color: "var(--color-danger)" }}>*</span>
                    </span>
                    <input
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className={styles.input}
                      placeholder={t("common:labels.reason")}
                      required
                    />
                  </label>

                  {method !== "cash" ? (
                    <label className={record.field}>
                      <span className={record.fieldLabel}>
                        {t("billing:detail.reference_field_label")}{" "}
                        <span style={{ color: "var(--color-danger)" }}>*</span>
                      </span>
                      <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        className={styles.input}
                        dir="ltr"
                      />
                    </label>
                  ) : null}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      gap: 10,
                      marginTop: 8,
                    }}
                  >
                    <button
                      type="button"
                      disabled={
                        busy ||
                        reversed ||
                        !amount ||
                        Number(amount) <= 0 ||
                        Number(amount) > Number(invoice.net_paid || 0) ||
                        (method !== "cash" && !reference.trim())
                      }
                      onClick={() => void submitSettle("refund")}
                      className={record.primaryButton}
                    >
                      {t("billing:detail.kind.refund")}
                    </button>
                  </div>
                </div>
              ) : tab === "payments" ? (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.ledger_title")}
                    </h2>
                  </div>
                  {invoice.payments?.length ? (
                    invoice.payments.map((p) => (
                      <div key={p.id} className={record.field}>
                        <span className={record.fieldLabel}>
                          {t(`billing:detail.kind.${p.kind}`)}:{" "}
                          {t(`billing:detail.method.${p.method}`)} ·{" "}
                          {formatDateTime(p.created_at)}
                        </span>
                        <span
                          className={`${record.fieldValue} ${record.moneyMono}`}
                          dir="ltr"
                        >
                          {p.kind === "refund" ? "-" : "+"}
                          {formatMoney(p.amount, "en")}
                        </span>
                        {p.kind === "refund" &&
                        (p.refund_reason || p.reference) ? (
                          <span className={record.fieldLabel}>
                            {t("billing:detail.history_reason")}:{" "}
                            {p.refund_reason || p.reference}
                          </span>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <p className={record.fieldLabel}>
                      {t("billing:detail.no_payments")}
                    </p>
                  )}
                  {invoice.credit_notes?.length ? (
                    <div className={record.field}>
                      <span className={record.fieldLabel}>
                        {t("billing:detail.credit_note_title")}
                      </span>
                      {invoice.credit_notes.map((cn) => (
                        <div key={cn.id} className={record.field}>
                          <span className={record.fieldLabel}>
                            <bdi dir="ltr">{cn.number}</bdi> ·{" "}
                            {formatDateTime(cn.issued_at)}
                          </span>
                          <span
                            className={`${record.fieldValue} ${record.moneyMono}`}
                            dir="ltr"
                          >
                            -{formatMoney(cn.amount, "en")}
                          </span>
                          <span className={record.fieldLabel}>
                            {t("billing:detail.history_reason")}: {cn.reason}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : tab === "history" ? (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.history_title")}
                    </h2>
                  </div>
                  {historyLoading ? (
                    <p className={record.fieldLabel}>
                      {t("billing:detail.history_loading")}
                    </p>
                  ) : historyError ? (
                    <div role="alert" className={record.alert}>
                      <AlertCircle
                        className={record.statusIcon}
                        aria-hidden="true"
                      />
                      <span>{historyError}</span>
                    </div>
                  ) : history.length === 0 ? (
                    <p className={record.fieldLabel}>
                      {t("billing:detail.history_empty")}
                    </p>
                  ) : (
                    <div className={record.timeline}>
                      {history.map((ev, idx) => (
                        <div
                          key={`${ev.event}-${ev.at}-${idx}`}
                          className={record.event}
                        >
                          <div className={record.eventHead}>
                            <div className={record.eventTitleRow}>
                              <span className={record.dot} aria-hidden="true" />
                              <span className={record.eventTitle}>
                                {t(`billing:detail.event.${ev.event}`)}
                              </span>
                            </div>
                            <span className={record.eventDate}>
                              <bdi dir="ltr">{formatDateTime(ev.at)}</bdi>
                            </span>
                          </div>
                          <div className={record.note}>
                            {[
                              ev.amount ? formatMoney(ev.amount, "en") : null,
                              ev.referral_partner,
                              ev.actor,
                              ev.reason,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className={record.card}>
                  <div className={record.cardHead}>
                    <h2 className={record.cardTitle}>
                      {t("billing:detail.record_payment_title")}
                    </h2>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.balance_due")}:{" "}
                      <bdi dir="ltr" className={record.moneyMono}>
                        {formatMoney(balance.toFixed(2), "en")}
                      </bdi>
                    </span>
                  </div>

                  {actionError ? (
                    <div role="alert" className={record.alert}>
                      <AlertCircle
                        className={record.statusIcon}
                        aria-hidden="true"
                      />
                      <span>{actionError}</span>
                    </div>
                  ) : null}

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("common:labels.amount")}
                    </span>
                    <input
                      ref={amountInputRef}
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className={`${styles.input} ${styles.moneyMono}`}
                      dir="ltr"
                    />
                  </label>

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.payment_method_label")}
                    </span>
                    <select
                      value={method}
                      onChange={(e) =>
                        setMethod(e.target.value as typeof method)
                      }
                      className={styles.input}
                    >
                      {(
                        [
                          "cash",
                          "card",
                          "bank_transfer",
                          "easypaisa",
                          "jazzcash",
                          "other",
                        ] as const
                      ).map((m) => (
                        <option key={m} value={m}>
                          {t(`billing:detail.method.${m}`)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className={record.field}>
                    <span className={record.fieldLabel}>
                      {t("billing:detail.reference_field_label")}
                    </span>
                    <input
                      type="text"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      className={styles.input}
                      dir="ltr"
                    />
                  </label>

                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "center",
                      gap: 10,
                      marginTop: 8,
                      width: "100%",
                    }}
                  >
                    <button
                      type="button"
                      disabled={
                        busy || reversed || !amount || Number(amount) <= 0
                      }
                      onClick={() => void submitSettle("payment")}
                      className={record.primaryButton}
                    >
                      {t("billing:detail.record_payment_title")}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </VeylaDrawer>

      {lastPayment && invoice && (
        <PaymentSuccessModal
          isOpen={Boolean(lastPayment)}
          amount={lastPayment.amount}
          method={lastPayment.method}
          reference={lastPayment.reference}
          invoice={invoice}
          onPrintReceipt={() => {
            window.open(`/invoices/${invoice.id}/print`, "_blank");
          }}
          onProceedToSamples={() => {
            setLastPayment(null);
            onClose();
            if (typeof window !== "undefined") {
              window.location.assign(
                `/samples/collect/step1?invoice=${invoice.invoice_number || invoice.id}`,
              );
            }
          }}
          onClose={() => setLastPayment(null)}
          onViewInvoice={() => navigate(`/invoices/${invoice.id}`)}
        />
      )}
    </>
  );
}

export default InvoiceRecordDrawer;
