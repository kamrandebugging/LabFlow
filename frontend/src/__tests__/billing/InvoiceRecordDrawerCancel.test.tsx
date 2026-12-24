import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InvoiceRecordDrawer } from "../../features/billing/InvoiceRecordDrawer";
import { useAuthStore } from "../../features/auth/authStore";
import type { UserRole } from "../../features/auth/types";
import type { billingService } from "../../features/billing/billingService";
import i18n from "../../i18n";

const invoice = {
  id: "inv-1",
  invoice_number: "INV-1",
  patient_id: "pat-1",
  patient_name: "Test Patient",
  patient_mrn: "MRN-1",
  branch_id: "br-1",
  branch_name: "Main",
  status: "unpaid",
  subtotal: "500.00",
  discount_amount: "0.00",
  total: "500.00",
  net_paid: "0.00",
  balance: "500.00",
  items: [],
  payments: [],
  credit_notes: [],
  created_at: "2026-12-24T10:00:00+05:00",
};

function setup(cancelInvoice = vi.fn().mockResolvedValue(invoice)) {
  const service = {
    getInvoice: vi.fn().mockResolvedValue(invoice),
    getInvoiceHistory: vi.fn().mockResolvedValue([]),
    cancelInvoice,
  } as unknown as typeof billingService;
  render(
    <MemoryRouter>
      <InvoiceRecordDrawer
        invoiceId="inv-1"
        service={service}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
  return cancelInvoice;
}

describe("cancelling from the invoice drawer", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("asks for a reason first and sends exactly that reason", async () => {
    const cancel = setup();
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel Invoice" }),
    );
    expect(cancel).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", {
      name: "Confirm Cancellation",
    });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Cancellation Reason/), {
      target: { value: " Patient left " },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(cancel).toHaveBeenCalledWith("inv-1", "Patient left"),
    );
  });

  it("says why when the server refuses", async () => {
    setup(
      vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("x"), { code: "invalid_state_transition" }),
        ),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel Invoice" }),
    );
    fireEvent.change(screen.getByLabelText(/Cancellation Reason/), {
      target: { value: "Mistake" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm Cancellation" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /cannot be cancelled any more/,
    );
  });
});

describe("money reversals in the invoice drawer", () => {
  const show = async (role: UserRole, recordPayment = vi.fn()) => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "u1",
        email: "u@example.com",
        name: "U",
        role,
        branch_ids: ["br-1"],
      },
    });
    const paid = { ...invoice, status: "paid", net_paid: "500.00" };
    render(
      <MemoryRouter initialEntries={["/invoices/inv-1?tab=refund"]}>
        <InvoiceRecordDrawer
          invoiceId="inv-1"
          service={
            {
              getInvoice: vi.fn().mockResolvedValue(paid),
              recordPayment,
            } as unknown as typeof billingService
          }
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    await screen.findByRole("tab", { name: "Payments Ledger" });
  };

  it("hides refund and credit note from reception, even by deep link", async () => {
    await show("reception");
    expect(screen.queryByRole("tab", { name: "Refund" })).toBeNull();
    expect(screen.queryByText(/credit note/i)).toBeNull();
    expect(screen.getByRole("tab", { name: /Summary/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("offers both to the manager", async () => {
    await show("manager");
    expect(screen.getByRole("tab", { name: "Refund" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Credit note" }),
    ).toBeInTheDocument();
  });

  it("sends the reference a non-cash refund needs, apart from the reason", async () => {
    const pay = vi.fn().mockResolvedValue({});
    await show("manager", pay);
    fireEvent.click(screen.getByRole("tab", { name: "Refund" }));
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "Duplicate charge" },
    });
    expect(screen.queryByLabelText(/Reference/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Payment Method"), {
      target: { value: "bank_transfer" },
    });
    const submit = screen.getByRole("button", { name: "Refund" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reference/), {
      target: { value: "TRX-9" },
    });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(pay).toHaveBeenCalledWith("inv-1", {
        kind: "refund",
        method: "bank_transfer",
        amount: "40",
        reference: "TRX-9",
        refund_reason: "Duplicate charge",
      }),
    );
  });

  it("drops a leftover reference when the refund is in cash", async () => {
    const pay = vi.fn().mockResolvedValue({});
    await show("manager", pay);
    fireEvent.click(screen.getByRole("tab", { name: "Refund" }));
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "Duplicate charge" },
    });
    const method = screen.getByLabelText("Payment Method");
    fireEvent.change(method, { target: { value: "card" } });
    fireEvent.change(screen.getByLabelText(/Reference/), {
      target: { value: "TRX-9" },
    });
    fireEvent.change(method, { target: { value: "cash" } });
    fireEvent.click(screen.getByRole("button", { name: "Refund" }));
    await waitFor(() =>
      expect(pay).toHaveBeenCalledWith(
        "inv-1",
        expect.objectContaining({ method: "cash", reference: null }),
      ),
    );
  });
});
