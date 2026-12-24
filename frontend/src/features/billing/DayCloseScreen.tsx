/**
 * Day Close (locked Veyla design, Prompt 2 Phase 4).
 *
 * Fixes D3 (removes duplicated KPI strip and duplicated Totals table) and D4
 * (Counted cash label above input, short "0.00" placeholder, PKR prefix).
 * Money, midnight-PKT, close, approve, and reopen logic are unchanged.
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Lock, RotateCcw } from "lucide-react";
import { billingService } from "./billingService";
import { useAuthStore } from "../auth/authStore";
import { settingsService } from "../settings/settingsService";
import type { Branch } from "../settings/types";
import { formatDate, formatDateTime, formatMoney } from "../../lib/format";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import type {
  DayCloseHistoryRow,
  DayCloseResponse,
  DayCloseTotals,
} from "./types";
import styles from "./DayCloseScreen.module.css";
import { businessTodayIso, defaultDayCloseBranchId } from "./dayCloseDefaults";

const METHOD_ORDER = [
  "cash",
  "card",
  "bank_transfer",
  "easypaisa",
  "jazzcash",
  "other",
] as const;

export function DayCloseScreen(): JSX.Element {
  const { t } = useTranslation(["billing", "common"]);
  const user = useAuthStore((state) => state.user);
  const role = user?.role;
  const isOwner = role === "owner";
  const userBranchIds = user?.branch_ids;

  const [branches, setBranches] = useState<Branch[]>([]);
  // Empty until the user picks one; until then the default follows the
  // session's own branch, even when the branch list arrives first.
  const [pickedBranchId, setPickedBranchId] = useState("");
  const [date, setDate] = useState(businessTodayIso());
  const [data, setData] = useState<DayCloseResponse | null>(null);
  const [history, setHistory] = useState<DayCloseHistoryRow[]>([]);

  const [countedByMethod, setCountedByMethod] = useState<
    Record<string, string>
  >({});
  const [note, setNote] = useState("");
  const [approverEmail, setApproverEmail] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [approverTotp, setApproverTotp] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    settingsService
      .getBranches()
      .then((rows) => {
        if (!active) return;
        // The server answers a Manager for their own branches only, so the
        // others would just show "record not found".
        setBranches(
          isOwner ? rows : rows.filter((b) => userBranchIds?.includes(b.id)),
        );
      })
      .catch((err: unknown) => {
        if (active) setError(messageForError(err, t));
      });
    return () => {
      active = false;
    };
  }, [isOwner, t, userBranchIds]);

  const branchId =
    pickedBranchId || defaultDayCloseBranchId(branches, userBranchIds);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!branchId || !date) return;
      setIsLoading(true);
      setError(null);
      try {
        const [response, histRows] = await Promise.all([
          billingService.getDayClose(branchId, date, signal),
          billingService.getDayCloseHistory(branchId, 7).catch(() => []),
        ]);
        setData(response);
        setHistory(histRows);
      } catch (err: unknown) {
        setData(null);
        setError(messageForError(err, t));
      } finally {
        setIsLoading(false);
      }
    },
    [branchId, date, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const totals: DayCloseTotals | null = data?.totals ?? null;
  const methodTotals =
    data?.close?.method_totals ?? totals?.method_totals ?? {};
  const expectedCash = Number(
    data?.close?.expected_cash ?? totals?.expected_cash ?? 0,
  );
  const countedCashRaw = countedByMethod.cash ?? "";
  const counted = countedCashRaw.trim() === "" ? null : Number(countedCashRaw);
  const difference = counted === null ? null : counted - expectedCash;
  const closed = Boolean(data?.closed);
  const isTodayOrFuture = date >= businessTodayIso();

  const methodRows = METHOD_ORDER.filter((method) =>
    Boolean(methodTotals[method]),
  );

  const activeMethods = methodRows.filter((method) => {
    if (method === "cash") return true;
    const bucket = methodTotals[method];
    return (
      Number(bucket?.in ?? 0) !== 0 ||
      Number(bucket?.out ?? 0) !== 0 ||
      Number(bucket?.net ?? 0) !== 0
    );
  });

  const allActiveEntered = activeMethods.every((m) => {
    const raw = (countedByMethod[m] ?? "").trim();
    return raw !== "" && Number.isFinite(Number(raw)) && Number(raw) >= 0;
  });

  const hasAnyDiscrepancy = activeMethods.some((m) => {
    const raw = (countedByMethod[m] ?? "").trim();
    if (raw === "") return false;
    const val = Number(raw);
    const exp = Number(methodTotals[m]?.net ?? 0);
    return Math.abs(val - exp) >= 0.005;
  });

  const noteRequired = hasAnyDiscrepancy;
  const approverRequired = hasAnyDiscrepancy;

  const disabledReason: string | null = closed
    ? t("billing:day_close.reason_already_closed")
    : isTodayOrFuture
      ? t("billing:day_close.reason_midnight_pkt")
      : !allActiveEntered
        ? t("billing:day_close.reason_enter_cash")
        : noteRequired && !note.trim()
          ? t("billing:day_close.reason_note_required")
          : approverRequired && (!approverEmail.trim() || !approverPassword)
            ? t("billing:day_close.reason_approver_required")
            : null;

  const closeDay = async (): Promise<void> => {
    if (!data || disabledReason) return;
    setBusy(true);
    setError(null);
    try {
      const countedMethodsPayload: Record<string, string> = {};
      for (const m of activeMethods) {
        countedMethodsPayload[m] = (countedByMethod[m] ?? "0").trim();
      }
      const response = await billingService.closeDay({
        branch_id: branchId,
        date,
        counted_cash: countedMethodsPayload.cash,
        counted_methods: countedMethodsPayload,
        difference_note: note.trim() || undefined,
        approver_email: approverRequired
          ? approverEmail.trim() || undefined
          : undefined,
        approver_password: approverRequired
          ? approverPassword || undefined
          : undefined,
        approver_totp: approverRequired
          ? approverTotp.trim() || undefined
          : undefined,
      });
      setData(response);
      setCountedByMethod({});
      setNote("");
      setApproverEmail("");
      setApproverPassword("");
      setApproverTotp("");
      pushSuccessToast(t("billing:day_close.toast_closed"));
      void load();
    } catch (err: unknown) {
      setError(messageForError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async (): Promise<void> => {
    if (!data || !reopenReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await billingService.reopenDay({
        branch_id: branchId,
        date,
        reason: reopenReason.trim(),
      });
      setData(response);
      setReopenReason("");
      pushSuccessToast(t("billing:day_close.toast_reopened"));
      void load();
    } catch (err: unknown) {
      setError(messageForError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const isCashMatched =
    counted !== null && difference !== null && Math.abs(difference) < 0.005;

  const [matchedAt, setMatchedAt] = useState<string | null>(null);
  useEffect(() => {
    if (isCashMatched || allActiveEntered) {
      setMatchedAt((prev) => prev ?? new Date().toISOString());
    } else {
      setMatchedAt(null);
    }
  }, [isCashMatched, allActiveEntered]);

  const totalInvoicesCount =
    data?.close?.total_invoices ?? totals?.total_invoices ?? 0;
  const totalInNumeric = Number(totals?.total_in ?? 0);
  const tl = data?.timeline;
  const totalNetNumeric = Number(totals?.net_total ?? 0);
  const timelineSteps = [
    {
      key: "opened",
      label: t("billing:day_close.step_opened"),
      detail: tl?.opened_at
        ? formatDateTime(tl.opened_at)
        : data?.active_business_date
          ? `${formatDate(data.active_business_date)} · ${t("billing:day_close.status_open")}`
          : t("billing:day_close.not_yet"),
      done: Boolean(data),
    },
    {
      key: "invoices",
      label: t("billing:day_close.step_invoices"),
      detail:
        totalInvoicesCount > 0
          ? `${totalInvoicesCount}${tl?.last_invoice_at ? ` · ${formatDateTime(tl.last_invoice_at)}` : ""}${tl?.last_invoice_by_name ? ` · ${tl.last_invoice_by_name}` : ""}`
          : t("billing:day_close.not_yet"),
      done: totalInvoicesCount > 0,
    },
    {
      key: "payments",
      label: t("billing:day_close.step_payments"),
      detail:
        totalInNumeric > 0
          ? `${formatMoney(totals?.total_in ?? "0.00")}${tl?.last_payment_at ? ` · ${formatDateTime(tl.last_payment_at)}` : ""}${tl?.last_payment_by_name ? ` · ${tl.last_payment_by_name}` : ""}`
          : t("billing:day_close.not_yet"),
      done: totalInNumeric > 0,
    },
    {
      key: "reconciliation",
      label: t("billing:day_close.step_reconciliation"),
      detail:
        closed || isCashMatched || allActiveEntered
          ? `${t("billing:day_close.matched")}${
              data?.close?.closed_at
                ? ` · ${formatDateTime(data.close.closed_at)}`
                : matchedAt
                  ? ` · ${formatDateTime(matchedAt)}`
                  : ""
            }${
              data?.close?.closed_by_name
                ? ` · ${data.close.closed_by_name}`
                : user?.name
                  ? ` · ${user.name}`
                  : ""
            }`
          : t("billing:day_close.not_yet"),
      done: closed || isCashMatched || allActiveEntered,
    },
    {
      key: "closed",
      label: t("billing:day_close.step_closed"),
      detail: data?.close?.closed_at
        ? `${formatDateTime(data.close.closed_at)}${data.close.closed_by_name ? ` · ${data.close.closed_by_name}` : ""}`
        : t("billing:day_close.not_yet"),
      done: closed,
    },
  ];

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.compactHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t("billing:day_close.title")}</h1>
          <p className={styles.pageSubtitle}>
            {t("billing:day_close.subtitle")}
          </p>
        </div>

        <span
          className={`${styles.statusPill} ${
            closed ? styles.pillClosed : styles.pillOpen
          }`}
        >
          {closed
            ? t("billing:day_close.status_closed")
            : t("billing:day_close.status_open")}
        </span>
      </header>

      <div className={styles.controlsBar}>
        <div className={styles.fieldGroup}>
          <label htmlFor="dc-branch" className={styles.fieldLabel}>
            {t("billing:day_close.branch_label")}
          </label>
          <select
            id="dc-branch"
            value={branchId}
            onChange={(e) => setPickedBranchId(e.target.value)}
            className={styles.fieldSelect}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="dc-date" className={styles.fieldLabel}>
            {t("billing:day_close.date_label")}
          </label>
          <input
            id="dc-date"
            type="date"
            lang="en-GB"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={styles.fieldInput}
          />
        </div>
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          <section className={styles.heroCard}>
            <div>
              <div className={styles.heroLabel}>
                {t("billing:day_close.net_total")}
              </div>
              <div className={styles.heroNet}>
                <bdi dir="ltr">{formatMoney(totals?.net_total ?? "0.00")}</bdi>
              </div>
              <div className={styles.heroMetaRow}>
                <div className={styles.heroMetaItem}>
                  <span className={styles.heroMetaLabel}>
                    {t("billing:day_close.total_invoices")}
                  </span>
                  <span className={styles.heroMetaVal}>
                    <bdi dir="ltr">
                      {data.close?.total_invoices ??
                        totals?.total_invoices ??
                        0}
                    </bdi>
                  </span>
                </div>
                <div className={styles.heroMetaItem}>
                  <span className={styles.heroMetaLabel}>
                    {t("billing:day_close.expected_cash")}
                  </span>
                  <span className={styles.heroMetaVal}>
                    <bdi dir="ltr" className={styles.moneyMono}>
                      {formatMoney(expectedCash.toFixed(2))}
                    </bdi>
                  </span>
                </div>
                <div className={styles.heroMetaItem}>
                  <span className={styles.heroMetaLabel}>
                    {t("billing:day_close.total_discount")}
                  </span>
                  <span className={styles.heroMetaVal}>
                    <bdi dir="ltr" className={styles.moneyMono}>
                      {formatMoney(
                        data.close?.total_discount ??
                          totals?.total_discount ??
                          "0.00",
                      )}
                    </bdi>
                  </span>
                </div>
                <div className={styles.heroMetaItem}>
                  <span className={styles.heroMetaLabel}>
                    {t("billing:day_close.total_credit_notes")}
                  </span>
                  <span className={styles.heroMetaVal}>
                    <bdi dir="ltr" className={styles.moneyMono}>
                      {formatMoney(
                        data.close?.total_credit_notes ??
                          totals?.total_credit_notes ??
                          "0.00",
                      )}
                    </bdi>
                  </span>
                </div>
              </div>
            </div>
          </section>

          <div className={styles.twoCol}>
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>
                {t("billing:day_close.timeline_title")}
              </h2>
              <ul className={styles.timeline}>
                {timelineSteps.map((st) => (
                  <li key={st.key} className={styles.timelineItem}>
                    <span
                      className={`${styles.timelineDot} ${
                        !st.done ? styles.timelineDotPending : ""
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div>{st.label}</div>
                      <div className={styles.muted}>
                        <bdi dir="ltr">{st.detail}</bdi>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className={styles.card}>
              <h2 className={styles.cardTitle}>
                {t("billing:day_close.totals_by_method")}
              </h2>
              <div className={styles.methodList}>
                {methodRows
                  .filter((m) => {
                    const bucket = methodTotals[m]!;
                    return (
                      Number(bucket.in ?? 0) !== 0 ||
                      Number(bucket.out ?? 0) !== 0 ||
                      Number(bucket.net ?? 0) !== 0
                    );
                  })
                  .map((m) => {
                    const bucket = methodTotals[m]!;
                    const netVal = Number(bucket.net ?? 0);
                    const pct =
                      totalNetNumeric > 0
                        ? Math.max(
                            0,
                            Math.min(
                              100,
                              Math.round((netVal / totalNetNumeric) * 100),
                            ),
                          )
                        : 0;
                    return (
                      <div key={m} className={styles.methodRow}>
                        <div className={styles.methodTop}>
                          <span className={styles.methodName}>
                            {t(`billing:methods.${m}`, { defaultValue: m })}
                          </span>
                          <div className={styles.methodAmounts}>
                            <span>
                              IN:{" "}
                              <bdi dir="ltr" className={styles.moneyMono}>
                                {formatMoney(bucket.in)}
                              </bdi>
                            </span>
                            <span>
                              OUT:{" "}
                              <bdi dir="ltr" className={styles.moneyMono}>
                                {formatMoney(bucket.out)}
                              </bdi>
                            </span>
                            <strong>
                              NET:{" "}
                              <bdi dir="ltr" className={styles.moneyMono}>
                                {formatMoney(bucket.net)}
                              </bdi>
                            </strong>
                          </div>
                        </div>
                        <div className={styles.barTrack} aria-hidden="true">
                          <div
                            className={styles.barFill}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
              {(() => {
                const zeroMethods = methodRows.filter((m) => {
                  const bucket = methodTotals[m]!;
                  return (
                    Number(bucket.in ?? 0) === 0 &&
                    Number(bucket.out ?? 0) === 0 &&
                    Number(bucket.net ?? 0) === 0
                  );
                });
                if (zeroMethods.length === 0) return null;
                return (
                  <p className={styles.muted}>
                    {t("billing:day_close.zero_methods_hidden", {
                      methods: zeroMethods
                        .map((m) =>
                          t(`billing:methods.${m}`, { defaultValue: m }),
                        )
                        .join(", "),
                    })}
                  </p>
                );
              })()}

              <div className={styles.totalsSummaryLine}>
                <span>
                  IN:{" "}
                  <bdi dir="ltr" className={styles.moneyMono}>
                    {formatMoney(totals?.total_in ?? "0.00")}
                  </bdi>
                </span>
                <span>
                  OUT:{" "}
                  <bdi dir="ltr" className={styles.moneyMono}>
                    {formatMoney(totals?.total_out ?? "0.00")}
                  </bdi>
                </span>
                <span>
                  NET:{" "}
                  <bdi dir="ltr" className={styles.moneyMono}>
                    {formatMoney(totals?.net_total ?? "0.00")}
                  </bdi>
                </span>
              </div>
            </section>
          </div>

          <section className={styles.card}>
            <div>
              <h2 className={styles.cardTitle}>
                {t("billing:day_close.recon_title")}
              </h2>
            </div>

            <div className={styles.reconGrid}>
              <div className={styles.expectedBox}>
                <div className={styles.fieldLabel}>
                  {t("billing:day_close.expected_cash")}
                </div>
                <p className={styles.expectedValue}>
                  <bdi dir="ltr">{formatMoney(expectedCash.toFixed(2))}</bdi>
                </p>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="dc-counted-cash" className={styles.fieldLabel}>
                  {t("billing:day_close.counted_cash_label")}
                </label>
                <div className={styles.pkrInputWrap}>
                  <span className={styles.pkrPrefix} dir="ltr">
                    PKR
                  </span>
                  <input
                    id="dc-counted-cash"
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={closed}
                    placeholder="0.00"
                    value={
                      closed
                        ? (data.close?.counted_cash ?? "")
                        : (countedByMethod.cash ?? "")
                    }
                    onChange={(e) =>
                      setCountedByMethod((prev) => ({
                        ...prev,
                        cash: e.target.value,
                      }))
                    }
                    className={styles.countedInput}
                  />
                </div>
              </div>
            </div>

            {difference !== null && !closed && (
              <div className={styles.diffPillRow}>
                <span>{t("billing:day_close.difference")}:</span>
                <span
                  className={`${styles.statusPill} ${
                    Math.abs(difference) < 0.005
                      ? styles.diffMatched
                      : difference < 0
                        ? styles.diffShort
                        : styles.diffOver
                  }`}
                >
                  {Math.abs(difference) < 0.005 ? (
                    t("billing:day_close.matched")
                  ) : (
                    <bdi dir="ltr" className={styles.moneyMono}>
                      {difference > 0 ? "+" : ""}
                      {formatMoney(difference.toFixed(2))}
                    </bdi>
                  )}
                </span>
              </div>
            )}

            {!closed && hasAnyDiscrepancy && (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="dc-diff-note" className={styles.fieldLabel}>
                    {t("billing:day_close.difference_note")} (
                    {t("billing:day_close.required_when_diff")})
                  </label>
                  <input
                    id="dc-diff-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t("billing:day_close.difference_placeholder")}
                    className={styles.fieldInput}
                  />
                </div>

                <div className={styles.controlsBar}>
                  <div className={styles.fieldGroup}>
                    <label
                      htmlFor="dc-approver-email"
                      className={styles.fieldLabel}
                    >
                      {t("billing:day_close.approver_email")}
                    </label>
                    <input
                      id="dc-approver-email"
                      type="email"
                      value={approverEmail}
                      onChange={(e) => setApproverEmail(e.target.value)}
                      className={styles.fieldInput}
                    />
                  </div>
                  <div className={styles.fieldGroup}>
                    <label
                      htmlFor="dc-approver-pw"
                      className={styles.fieldLabel}
                    >
                      {t("billing:day_close.approver_password")}
                    </label>
                    <input
                      id="dc-approver-pw"
                      type="password"
                      value={approverPassword}
                      onChange={(e) => setApproverPassword(e.target.value)}
                      className={styles.fieldInput}
                    />
                  </div>
                  <div className={styles.fieldGroup}>
                    <label
                      htmlFor="dc-approver-totp"
                      className={styles.fieldLabel}
                    >
                      {t("billing:day_close.approver_totp")}
                    </label>
                    <input
                      id="dc-approver-totp"
                      type="text"
                      value={approverTotp}
                      onChange={(e) => setApproverTotp(e.target.value)}
                      className={styles.fieldInput}
                    />
                  </div>
                </div>
              </>
            )}

            {closed && isOwner && (
              <div className={styles.controlsBar}>
                <div className={styles.fieldGroup}>
                  <label
                    htmlFor="dc-reopen-reason"
                    className={styles.fieldLabel}
                  >
                    {t("billing:day_close.reopen_reason")}
                  </label>
                  <input
                    id="dc-reopen-reason"
                    type="text"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    className={styles.fieldInput}
                  />
                </div>
                <button
                  type="button"
                  disabled={busy || !reopenReason.trim()}
                  onClick={() => void handleReopen()}
                  className={styles.neutralBtn}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>{t("billing:day_close.reopen_btn")}</span>
                </button>
              </div>
            )}
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              {t("billing:day_close.previous_closes")}
            </h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("common:labels.date")}</th>
                  <th scope="col" className={styles.amountCol}>
                    {t("billing:day_close.net_total")}
                  </th>
                  <th scope="col">{t("billing:day_close.col_closed_by")}</th>
                  <th scope="col">{t("common:labels.status")}</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={styles.muted}>
                      {t("billing:day_close.empty_closes_hint")}
                    </td>
                  </tr>
                ) : (
                  history.map((row) => (
                    <tr
                      key={row.id}
                      className={styles.historyRow}
                      onClick={() => setDate(row.business_date)}
                    >
                      <td>
                        <bdi dir="ltr">{formatDate(row.business_date)}</bdi>
                      </td>
                      <td className={styles.amountCol}>
                        <bdi dir="ltr" className={styles.moneyMono}>
                          {formatMoney(row.net_total)}
                        </bdi>
                      </td>
                      <td>{row.closed_by_name ?? "—"}</td>
                      <td>
                        {row.status === "closed"
                          ? t("billing:day_close.status_closed")
                          : t("billing:day_close.status_reopened")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          {!closed && (
            <div className={styles.stickyBar}>
              <div>
                {disabledReason !==
                  t("billing:day_close.reason_midnight_pkt") && (
                  <p className={styles.cardSub}>
                    {t("billing:day_close.lock_note")}
                  </p>
                )}
                {disabledReason && (
                  <span className={styles.disabledReason}>
                    {disabledReason}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={busy || isLoading || Boolean(disabledReason)}
                onClick={() => void closeDay()}
                className={styles.primaryBtn}
              >
                <Lock size={15} aria-hidden="true" />
                <span>{t("billing:day_close.close_day_btn")}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export default DayCloseScreen;
