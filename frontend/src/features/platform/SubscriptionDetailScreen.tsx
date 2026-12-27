import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDate } from "../../lib/format";
import {
  BILLING_CYCLES,
  cycleSuffix,
  isLifetimePlan,
  pkr,
  priceFor,
} from "./billing";
import { Money } from "./Money";
import { platformService } from "./platformService";
import { isPayable } from "./subscriptionStatus";
import { TotpConfirmModal } from "./TotpConfirmModal";
import type {
  PaymentKind,
  SubscriptionBillingCycle,
  SubscriptionDetailData,
  SubscriptionPaymentRecord,
  TenantPlan,
} from "./types";

/** "5999.00" is typed and shown as 5999. */
const wholeRupees = (amount: string): string => amount.replace(/\.0+$/, "");

type PaymentErrors = Partial<Record<"reference" | "amount" | "notes", string>>;

function PaymentError({
  field,
  errors,
}: {
  field: keyof PaymentErrors;
  errors: PaymentErrors;
}): JSX.Element | null {
  return errors[field] ? (
    <span
      id={`payment-${field}-error`}
      role="alert"
      className="text-xs font-semibold text-error"
    >
      {errors[field]}
    </span>
  ) : null;
}

export function SubscriptionDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [sub, setSub] = useState<SubscriptionDetailData | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentRecord[]>([]);
  const [availablePlans, setAvailablePlans] = useState<TenantPlan[]>([]);

  // Mark Paid form state
  const [paymentKind, setPaymentKind] = useState<PaymentKind>("plan");
  const [fieldErrors, setFieldErrors] = useState<PaymentErrors>({});
  const paymentFormRef = useRef<HTMLFormElement>(null);
  const [paymentMethod, setPaymentMethod] = useState(
    "Bank Transfer (Raast / IBFT)",
  );
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [markPaidModalOpen, setMarkPaidModalOpen] = useState(false);
  const [markPaidLoading, setMarkPaidLoading] = useState(false);
  const [markPaidError, setMarkPaidError] = useState<string | null>(null);

  // Change Plan state
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [selectedCycle, setSelectedCycle] =
    useState<SubscriptionBillingCycle>("monthly");
  const [changePlanModalOpen, setChangePlanModalOpen] = useState(false);
  const [changePlanLoading, setChangePlanLoading] = useState(false);
  const [changePlanError, setChangePlanError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      setError(null);
      const res = await platformService.getSubscription(id);
      setSub(res);
      setPayments(res.payments);
      setAvailablePlans(res.available_plans);
      setSelectedPlanId(res.plan.id);
      setSelectedCycle(res.billing_cycle);
      // A paid lifetime licence only has its yearly fee left to pay.
      const yearly = res.maintenance?.next_due ? res.maintenance : null;
      setPaymentKind(yearly ? "maintenance" : "plan");
      setAmount(wholeRupees(yearly ? yearly.amount : res.amount));
      setFieldErrors({});
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load subscription.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleMarkPaid = async (totpCode: string) => {
    if (!id) return;
    try {
      setMarkPaidLoading(true);
      setMarkPaidError(null);
      const res = await platformService.markSubscriptionPaid(
        id,
        {
          kind: paymentKind,
          method: paymentMethod,
          reference: reference.trim(),
          amount: amount.trim(),
          notes: notes.trim(),
        },
        totpCode,
      );
      setMarkPaidModalOpen(false);
      setActionSuccess(
        res.detail || "Payment recorded and subscription refreshed.",
      );
      setReference("");
      setNotes("");
      loadDetail();
    } catch (e: unknown) {
      setMarkPaidError(
        e instanceof Error ? e.message : "Payment recording failed.",
      );
    } finally {
      setMarkPaidLoading(false);
    }
  };

  const handleChangePlan = async (totpCode: string) => {
    if (!id || !selectedPlanId) return;
    try {
      setChangePlanLoading(true);
      setChangePlanError(null);
      const res = await platformService.changeSubscriptionPlan(
        id,
        selectedPlanId,
        selectedCycle,
        totpCode,
      );
      setChangePlanModalOpen(false);
      setActionSuccess(`Plan changed to ${res.plan_name}, ${selectedCycle}.`);
      loadDetail();
    } catch (e: unknown) {
      setChangePlanError(
        e instanceof Error ? e.message : "Plan change failed.",
      );
    } finally {
      setChangePlanLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-16 text-center text-outline">
        <span className="inline-block w-8 h-8 border-2 border-primary/20 border-t-primary rounded-full animate-spin mb-3" />
        <p className="font-body-md text-body-md font-semibold">
          Loading the subscription…
        </p>
      </div>
    );
  }

  if (error || !sub) {
    return (
      <div className="p-12 text-center bg-surface-container-lowest rounded shadow-sm max-w-xl mx-auto mt-8">
        <span className="material-symbols-outlined text-error text-[40px] mb-2">
          error
        </span>
        <h2 className="font-headline-sm text-headline-sm text-on-surface mb-2">
          The subscription could not be loaded
        </h2>
        <p className="font-body-sm text-body-sm text-outline mb-4">
          {error || "Record not found."}
        </p>
        <Link
          to="/platform/subscriptions"
          className="px-4 py-2 bg-primary text-on-primary font-label-sm text-label-sm rounded hover:bg-primary/90"
        >
          Return to Subscriptions
        </Link>
      </div>
    );
  }

  const isOverdue = sub.status === "past_due";
  const maintenance = sub.maintenance;
  const expectedAmount =
    paymentKind === "maintenance" && maintenance
      ? maintenance.amount
      : sub.amount;
  const amountDiffers =
    parseFloat(amount || "0") !== parseFloat(expectedAmount);

  const choosePaymentKind = (kind: PaymentKind) => {
    setPaymentKind(kind);
    setAmount(
      wholeRupees(
        kind === "maintenance" && maintenance ? maintenance.amount : sub.amount,
      ),
    );
    setFieldErrors({});
  };

  const submitPayment = (event: React.FormEvent) => {
    event.preventDefault();
    const errors: PaymentErrors = {};
    if (!reference.trim()) {
      errors.reference =
        "Enter the transaction reference from the bank or wallet.";
    }
    if (!(parseFloat(amount) > 0)) {
      errors.amount = "Enter the amount received.";
    } else if (amountDiffers && !notes.trim()) {
      errors.notes = `Say why it is not ${pkr(expectedAmount)}.`;
    }
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      paymentFormRef.current
        ?.querySelector<HTMLElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    setMarkPaidError(null);
    setMarkPaidModalOpen(true);
  };
  const offeredPlans = availablePlans.filter(
    (plan) => isLifetimePlan(plan) === (selectedCycle === "lifetime"),
  );
  const selectedPlan = offeredPlans.find((plan) => plan.id === selectedPlanId);

  const chooseCycle = (cycle: SubscriptionBillingCycle) => {
    setSelectedCycle(cycle);
    // Another cycle can offer other plans; never keep one that is not shown.
    if (
      selectedPlan &&
      isLifetimePlan(selectedPlan) !== (cycle === "lifetime")
    ) {
      setSelectedPlanId("");
    }
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Top Context Header & Actions */}
      <div className="flex flex-col gap-space-sm bg-surface-container-lowest p-space-lg rounded shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-space-sm">
          <div className="flex items-center gap-space-xs text-outline font-code-sm text-code-sm">
            <Link
              to="/platform/subscriptions"
              className="hover:text-primary transition-colors"
            >
              Subscriptions
            </Link>
            <span className="material-symbols-outlined text-[14px]">
              chevron_right
            </span>
            <span className="text-on-surface font-semibold">
              {sub.tenant.name}
            </span>
          </div>

          <div className="flex items-center gap-space-xs">
            <button
              onClick={() => navigate("/platform/subscriptions")}
              className="h-8 px-space-sm bg-surface-container-low hover:bg-surface-container text-on-surface rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                arrow_back
              </span>
              Back to Subscriptions
            </button>
            <Link
              to={`/platform/tenants/${sub.tenant.id}`}
              className="h-8 px-space-sm bg-surface-container-high hover:bg-surface-container-highest text-on-surface-variant rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                domain
              </span>
              View Lab Detail
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-space-md pt-space-xs border-t border-surface-container">
          <div className="flex flex-wrap items-center gap-space-sm">
            <h1 className="font-headline-lg text-headline-lg text-on-surface font-extrabold tracking-tight">
              {sub.tenant.name}
            </h1>
            <span className="bg-surface-container-high text-primary font-label-sm text-label-sm uppercase px-space-sm py-space-2xs rounded font-bold">
              {sub.plan.name}
            </span>
            {isOverdue ? (
              <span className="bg-error-container text-on-error-container font-label-sm text-label-sm uppercase px-space-sm py-space-2xs rounded font-bold flex items-center gap-space-2xs">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-error" />
                OVERDUE
              </span>
            ) : sub.status === "active" ? (
              <span className="bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm uppercase px-space-sm py-space-2xs rounded font-bold flex items-center gap-space-2xs">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary" />
                ACTIVE
              </span>
            ) : (
              <span className="bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm uppercase px-space-sm py-space-2xs rounded font-bold">
                {sub.status}
              </span>
            )}
            {sub.plan.name.toLowerCase().includes("founding") && (
              <span className="bg-secondary-container text-on-secondary-container font-code-sm text-xs px-2 py-0.5 rounded font-extrabold uppercase">
                Founding member
              </span>
            )}
          </div>
        </div>
      </div>

      {actionSuccess && (
        <div className="p-space-md bg-primary-fixed/30 border border-primary text-on-surface rounded flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px]">
              check_circle
            </span>
            <span className="font-title-sm text-title-sm font-semibold">
              {actionSuccess}
            </span>
          </div>
          <button
            onClick={() => setActionSuccess(null)}
            className="text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      )}

      {/* Main Top Grid: Section A (Overview) & Section B (Mark Paid Clinical Console) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
        {/* Section A: Overview & Quota Utilization (7 Columns) */}
        <div className="lg:col-span-7 flex flex-col gap-space-md bg-surface-container-lowest p-space-lg rounded shadow-sm">
          <div className="flex items-center justify-between pb-space-xs border-b border-surface-container">
            <div className="flex items-center gap-space-xs text-on-surface font-title-md text-title-md font-bold">
              <span className="material-symbols-outlined text-primary text-[20px]">
                receipt_long
              </span>
              <span>Plan and price</span>
            </div>
          </div>

          <div className="bg-surface-container-low p-space-md rounded flex flex-col gap-space-xs">
            <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
              Subscription Cost
            </span>
            <div className="flex items-baseline gap-space-xs">
              <Money
                value={sub.amount}
                className="text-2xl font-extrabold text-on-surface"
              />
              <span className="font-body-sm text-body-sm text-outline">
                {cycleSuffix(sub.billing_cycle)}
              </span>
            </div>
            <span className="font-body-xs text-body-xs text-primary font-semibold">
              {sub.plan.name}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md font-body-sm text-body-sm">
            <div className="flex flex-col gap-1 p-space-sm bg-surface-container-low/50 rounded">
              <span className="text-outline font-label-sm text-label-sm">
                Billing Cycle
              </span>
              <span className="font-title-sm text-title-sm font-semibold text-on-surface capitalize">
                {sub.billing_cycle}
              </span>
            </div>
            <div className="flex flex-col gap-1 p-space-sm bg-surface-container-low/50 rounded">
              <span className="text-outline font-label-sm text-label-sm">
                {sub.billing_cycle === "lifetime"
                  ? "One-Time Payment Due"
                  : "Next Payment Due"}
              </span>
              <span
                className={`font-title-sm text-title-sm font-semibold ${isOverdue ? "text-error" : "text-on-surface"}`}
              >
                {sub.next_due
                  ? formatDate(sub.next_due)
                  : sub.billing_cycle === "lifetime"
                    ? "None (paid once)"
                    : "No date set"}
              </span>
            </div>
            <div className="flex flex-col gap-1 p-space-sm bg-surface-container-low/50 rounded">
              <span className="text-outline font-label-sm text-label-sm">
                Short name
              </span>
              <span className="font-code-sm text-code-sm font-bold text-on-surface">
                {sub.tenant.slug}
              </span>
            </div>
            {maintenance ? (
              <div className="flex flex-col gap-1 p-space-sm bg-surface-container-low/50 rounded">
                <span className="text-outline font-label-sm text-label-sm">
                  Yearly Maintenance
                </span>
                <Money
                  value={maintenance.amount}
                  className="font-semibold text-on-surface"
                />
                <span
                  className={`text-xs ${maintenance.overdue ? "font-bold text-error" : "text-on-surface-variant"}`}
                >
                  {maintenance.next_due
                    ? `${maintenance.overdue ? "Overdue since" : "Next due"} ${formatDate(maintenance.next_due)}`
                    : "First due one year after the licence is paid"}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Section B: Mark Paid / Manual Settlement Panel (5 Columns) */}
        <div className="lg:col-span-5 bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
          <div className="flex items-start justify-between pb-space-xs border-b border-surface-container">
            <div className="flex items-center gap-space-xs">
              <span className="material-symbols-outlined text-primary text-[20px]">
                add_card
              </span>
              <h2 className="font-title-md text-title-md text-on-surface font-bold">
                Record Payment (Mark Paid)
              </h2>
            </div>
            <span className="font-code-sm text-code-sm bg-primary-fixed text-on-primary-fixed px-1.5 py-0.5 rounded font-bold uppercase">
              Needs your code
            </span>
          </div>

          {isPayable(sub.status) && sub.tenant.status !== "deleted" ? (
            <>
              <p className="font-body-xs text-body-xs text-outline">
                Record money you have received by bank, Raast, Easypaisa or
                JazzCash. It is written to the audit log and moves the next due
                date.
              </p>

              <form
                ref={paymentFormRef}
                noValidate
                onSubmit={submitPayment}
                className="flex flex-col gap-space-sm"
              >
                {maintenance ? (
                  <fieldset className="flex flex-col gap-1">
                    <legend className="font-label-sm text-label-sm text-on-surface font-semibold mb-1">
                      Payment for
                    </legend>
                    {(
                      [
                        ["plan", "The lifetime licence"],
                        ["maintenance", "Yearly maintenance"],
                      ] as const
                    ).map(([kind, label]) => (
                      <label
                        key={kind}
                        className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface"
                      >
                        <input
                          type="radio"
                          name="kind"
                          checked={paymentKind === kind}
                          // The fee starts a year after the licence is paid.
                          disabled={
                            kind === "maintenance" && !maintenance.next_due
                          }
                          onChange={() => choosePaymentKind(kind)}
                          className="accent-primary w-4 h-4"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                ) : null}
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="payment-method"
                    className="font-label-sm text-label-sm text-on-surface font-semibold"
                  >
                    Payment method *
                  </label>
                  <select
                    id="payment-method"
                    className="w-full h-9 bg-surface-container-low px-2 font-body-sm text-body-sm text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary cursor-pointer"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    <option value="Bank Transfer (Raast / IBFT)">
                      Bank Transfer (Raast / IBFT)
                    </option>
                    <option value="Easypaisa">Easypaisa Mobile Account</option>
                    <option value="JazzCash">JazzCash Mobile Account</option>
                    <option value="Direct Cash Deposit">
                      Direct Bank Branch Cash Deposit
                    </option>
                    <option value="Pay Order / Cheque">
                      Pay Order / Bank Cheque
                    </option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="payment-reference"
                    className="font-label-sm text-label-sm text-on-surface font-semibold"
                  >
                    Transaction reference *
                  </label>
                  <input
                    id="payment-reference"
                    name="reference"
                    type="text"
                    aria-invalid={Boolean(fieldErrors.reference)}
                    aria-describedby="payment-reference-error"
                    className="w-full h-9 bg-surface-container-low px-3 font-code-sm text-code-sm text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary placeholder:text-outline"
                    placeholder="e.g. RAAST-84910284 or FT24091928"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                  <PaymentError field="reference" errors={fieldErrors} />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="payment-amount"
                    className="font-label-sm text-label-sm text-on-surface font-semibold"
                  >
                    Amount received (PKR) *
                  </label>
                  <input
                    id="payment-amount"
                    name="amount"
                    type="number"
                    aria-invalid={Boolean(fieldErrors.amount)}
                    aria-describedby="payment-amount-error"
                    step="0.01"
                    className="w-full h-9 bg-surface-container-low px-3 font-code-sm text-code-sm font-bold text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <PaymentError field="amount" errors={fieldErrors} />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="payment-notes"
                    className="font-label-sm text-label-sm text-on-surface font-semibold"
                  >
                    {amountDiffers
                      ? "Notes * (the amount is not the usual one)"
                      : "Notes"}
                  </label>
                  <textarea
                    id="payment-notes"
                    name="notes"
                    aria-invalid={Boolean(fieldErrors.notes)}
                    aria-describedby="payment-notes-error"
                    className="w-full p-2 bg-surface-container-low font-body-sm text-body-sm text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary placeholder:text-outline"
                    rows={2}
                    placeholder="e.g. Verified with Meezan Bank statement. Cleared in full."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                  <PaymentError field="notes" errors={fieldErrors} />
                </div>

                <button
                  type="submit"
                  className="w-full mt-2 h-9 bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors shadow-sm flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    verified
                  </span>
                  <span>Record payment</span>
                </button>
              </form>
            </>
          ) : (
            <p className="font-body-sm text-body-sm text-outline">
              This subscription is {sub.status}, so it cannot take a payment.
              Give the lab a new plan first.
            </p>
          )}
        </div>
      </div>

      {/* Section C: Change Subscription Plan Tier */}
      <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
        <div className="flex items-center justify-between pb-space-xs border-b border-surface-container">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[20px]">
              upgrade
            </span>
            <h2 className="font-title-md text-title-md text-on-surface font-bold">
              Change plan
            </h2>
          </div>
          <span className="font-code-sm text-code-sm text-outline">
            Now on <strong className="text-primary">{sub.plan.name}</strong>
          </span>
        </div>

        <fieldset className="flex flex-wrap items-center gap-space-md">
          <legend className="font-label-sm text-label-sm text-outline mb-1">
            Billing cycle
          </legend>
          {BILLING_CYCLES.map(({ value, label }) => (
            <label
              key={value}
              className="flex items-center gap-space-xs font-label-md text-label-md text-on-surface cursor-pointer"
            >
              <input
                type="radio"
                name="cycleSelect"
                checked={selectedCycle === value}
                onChange={() => chooseCycle(value)}
                className="accent-primary w-4 h-4"
              />
              {label}
            </label>
          ))}
        </fieldset>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-space-md">
          {offeredPlans.map((plan) => {
            const isSelected = selectedPlanId === plan.id;
            const isCurrent =
              sub.plan.id === plan.id && sub.billing_cycle === selectedCycle;

            return (
              <label
                key={plan.id}
                className={`p-space-md rounded border-2 cursor-pointer transition-all flex flex-col justify-between ${
                  isSelected
                    ? "border-primary bg-primary-container/5"
                    : "border-outline-variant/40 hover:border-outline-variant bg-surface-container-low/40"
                }`}
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-title-sm text-title-sm font-bold text-on-surface">
                      {plan.name}
                    </span>
                    <input
                      type="radio"
                      name="planSelect"
                      checked={isSelected}
                      onChange={() => setSelectedPlanId(plan.id)}
                      className="accent-primary w-4 h-4"
                    />
                  </div>
                  <div className="flex items-baseline gap-1 my-1">
                    <Money
                      value={priceFor(plan, selectedCycle)}
                      className="text-lg font-extrabold text-on-surface"
                    />
                    <span className="font-body-xs text-body-xs text-outline">
                      {cycleSuffix(selectedCycle)}
                    </span>
                  </div>
                  <div className="font-body-xs text-body-xs text-outline space-y-0.5 mt-1">
                    <div>Branches: {plan.max_branches ?? "Unlimited"}</div>
                    <div>Staff Seats: {plan.max_staff ?? "Unlimited"}</div>
                  </div>
                </div>

                {isCurrent && (
                  <span className="mt-3 px-2 py-0.5 bg-surface-container-high text-primary font-code-sm text-[11px] font-bold rounded text-center">
                    Current plan
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <div className="flex justify-end pt-space-xs">
          <button
            type="button"
            disabled={
              !selectedPlan ||
              (selectedPlanId === sub.plan.id &&
                selectedCycle === sub.billing_cycle)
            }
            onClick={() => {
              setChangePlanError(null);
              setChangePlanModalOpen(true);
            }}
            className="px-space-lg h-9 bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">
              published_with_changes
            </span>
            <span>Change plan</span>
          </button>
        </div>
      </div>

      {/* Section D: Historical Ledger & Transaction Archive */}
      <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
        <div className="flex items-center justify-between pb-space-xs border-b border-surface-container">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[20px]">
              history
            </span>
            <h2 className="font-title-md text-title-md text-on-surface font-bold">
              Payments received
            </h2>
          </div>
          <span className="font-code-sm text-code-sm text-outline">
            {payments.length} recorded
          </span>
        </div>

        {payments.length === 0 ? (
          <div className="p-8 text-center text-outline bg-surface-container-low/30 rounded">
            <p className="font-body-sm text-body-sm">
              No payment recorded yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low h-9 font-label-sm text-label-sm text-outline uppercase tracking-wider">
                  <th className="px-3 py-1">Date</th>
                  <th className="px-3 py-1">Method</th>
                  <th className="px-3 py-1">Reference</th>
                  <th className="px-3 py-1 text-right">Amount</th>
                  <th className="px-3 py-1">Recorded by</th>
                  <th className="px-3 py-1">Notes</th>
                  <th className="px-3 py-1">For</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high font-body-sm text-body-sm text-on-surface">
                {payments.map((p) => (
                  <tr
                    key={p.id}
                    className="h-10 hover:bg-surface-container-low transition-colors"
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {formatDate(p.paid_date)}
                    </td>
                    <td className="px-3 py-1.5 font-medium">{p.method}</td>
                    <td className="px-3 py-1.5 font-code-sm text-on-surface-variant font-bold">
                      {p.reference}
                    </td>
                    <td className="px-3 py-1.5 text-right font-bold">
                      <Money value={p.amount} />
                    </td>
                    <td className="px-3 py-1.5 font-code-sm text-outline">
                      {p.recorded_by_email ?? "Removed operator"}
                    </td>
                    <td className="px-3 py-1.5 text-outline text-body-xs">
                      {p.notes || "—"}
                    </td>
                    <td className="px-3 py-1.5">
                      {p.kind === "maintenance" ? "Yearly maintenance" : "Plan"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* TOTP Modals */}
      <TotpConfirmModal
        isOpen={markPaidModalOpen}
        title="Record payment"
        description={`${pkr(amount)} received from ${sub.tenant.name} for ${paymentKind === "maintenance" ? "yearly maintenance" : `the ${sub.plan.name} plan`}, by ${paymentMethod}, reference ${reference.trim()}. Enter your 6-digit code to record it.`}
        confirmLabel="Record Payment"
        isLoading={markPaidLoading}
        error={markPaidError}
        onConfirm={handleMarkPaid}
        onCancel={() => setMarkPaidModalOpen(false)}
      />

      <TotpConfirmModal
        isOpen={changePlanModalOpen}
        title="Change plan"
        description={`${sub.tenant.name} moves to ${selectedPlan?.name}, ${selectedCycle}. Enter your 6-digit code to confirm.`}
        confirmLabel="Confirm Plan Change"
        isLoading={changePlanLoading}
        error={changePlanError}
        onConfirm={handleChangePlan}
        onCancel={() => setChangePlanModalOpen(false)}
      />
    </div>
  );
}
