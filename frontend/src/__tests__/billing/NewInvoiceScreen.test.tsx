import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../features/auth/authStore";
import type { UserRole } from "../../features/auth/types";
import { billingService } from "../../features/billing/billingService";
import { NewInvoiceScreen } from "../../features/billing/NewInvoiceScreen";
import type { InvoiceDetail } from "../../features/billing/types";
import { catalogService } from "../../features/catalog/catalogService";
import type {
  DiagnosticPanel,
  DiagnosticTest,
} from "../../features/catalog/types";
import { partnersService } from "../../features/partners/partnersService";
import { patientService } from "../../features/patients/patientService";
import type { PatientSummary } from "../../features/patients/types";

vi.mock("../../features/billing/billingService", () => ({
  billingService: {
    createInvoice: vi.fn(),
  },
}));

vi.mock("../../features/catalog/catalogService", () => ({
  catalogService: {
    listTests: vi.fn(),
    listPanels: vi.fn(),
  },
}));

vi.mock("../../features/patients/patientService", () => ({
  patientService: {
    listPatients: vi.fn(),
  },
}));

const mockTests: DiagnosticTest[] = [
  {
    id: "test-01",
    name: "Complete Blood Count",
    code: "CBC",
    category: "hematology",
    unit: "g/dL",
    price: "850.00",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "test-02",
    name: "Glycated Hemoglobin",
    code: "HBA1C",
    category: "biochemistry",
    unit: "%",
    price: "1200.00",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const mockPanels: DiagnosticPanel[] = [
  {
    id: "panel-01",
    name: "Cardiovascular Screen",
    code: "CARDIO",
    price: "3200.00",
    is_active: true,
    test_ids: ["test-01"],
    tests: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const mockPatients: PatientSummary[] = [
  {
    id: "pat-123",
    mrn: "MRN-2026-00417",
    name: "Muhammad Imran",
    phone: "03001234567",
    sex: "M",
    branch_id: "00000000-0000-0000-0000-000000000001",
    is_cross_branch: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const mockCreatedInvoice: InvoiceDetail = {
  id: "inv-created-uuid",
  patient_id: "pat-123",
  patient_name: "Muhammad Imran",
  patient_mrn: "MRN-2026-00417",
  branch_id: "br-01",
  status: "unpaid",
  subtotal: "850.00",
  discount_amount: "0.00",
  total: "850.00",
  net_paid: "0.00",
  items: [
    {
      id: "line-1",
      test_id: "test-01",
      description: "Complete Blood Count",
      unit_price: "850.00",
      quantity: 1,
      line_total: "850.00",
    },
  ],
  payments: [],
  created_at: "2026-10-20T10:15:00Z",
};

describe("Screen 14: New Invoice (14-new-invoice.html & Doc 03 §5.3, §6.4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(catalogService.listTests).mockResolvedValue(mockTests);
    vi.mocked(catalogService.listPanels).mockResolvedValue(mockPanels);
    vi.mocked(patientService.listPatients).mockResolvedValue(mockPatients);
    vi.mocked(billingService.createInvoice).mockResolvedValue(
      mockCreatedInvoice,
    );
  });

  it("renders page header, breadcrumbs, and form sections", async () => {
    render(<NewInvoiceScreen />);

    expect(
      screen.getByRole("heading", { name: "New invoice" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Draft #INV-NEW/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Patient/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Available tests")).toBeInTheDocument();

    await waitFor(() => {
      expect(catalogService.listTests).toHaveBeenCalled();
      expect(catalogService.listPanels).toHaveBeenCalled();
    });
  });

  it("allows searching and selecting a patient", async () => {
    render(<NewInvoiceScreen />);

    const patientInput = screen.getByPlaceholderText(
      /Search by MRN, Name, Phone or CNIC/i,
    );
    fireEvent.change(patientInput, { target: { value: "Muhammad" } });

    await waitFor(() => {
      expect(patientService.listPatients).toHaveBeenCalledWith({
        q: "Muhammad",
      });
      expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();
    });

    const selectPatientBtn = screen
      .getByText("Muhammad Imran")
      .closest("button");
    if (selectPatientBtn) fireEvent.click(selectPatientBtn);

    await waitFor(() => {
      expect(screen.getByText(/Muhammad Imran ·/i)).toBeInTheDocument();
      expect(screen.getByText(/Sex: M/i)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Change patient" }),
      ).toBeInTheDocument();
    });
  });

  it("adds tests and panels to line items and calculates totals", async () => {
    render(<NewInvoiceScreen />);

    // Open the searchable picker once the catalog has loaded, then choose CBC.
    const testSelect = screen.getByLabelText("Available tests");
    await waitFor(() => expect(testSelect).toBeEnabled());
    fireEvent.change(testSelect, { target: { value: "CBC" } });

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /Complete Blood Count \(CBC\)/i }),
      ).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole("option", { name: /Complete Blood Count \(CBC\)/i }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("invoice-subtotal")).toHaveTextContent(
        "PKR 850.00",
      );
      expect(screen.getByTestId("invoice-total")).toHaveTextContent(
        "PKR 850.00",
      );
    });
  });

  it("only selects from the active tests and panels, and cannot create one", async () => {
    render(<NewInvoiceScreen />);

    const panels = screen.getByLabelText("Available test panels");
    await waitFor(() => expect(panels).toBeEnabled());
    expect(catalogService.listTests).toHaveBeenCalledWith({ isActive: true });
    expect(catalogService.listPanels).toHaveBeenCalledWith({ isActive: true });

    fireEvent.focus(panels);
    fireEvent.click(
      screen.getByRole("option", { name: /Cardiovascular Screen \(CARDIO\)/ }),
    );
    expect(screen.getByTestId("invoice-total")).toHaveTextContent(
      "PKR 3,200.00",
    );
    expect(
      screen.queryByRole("button", { name: /(add|new|create).*(test|panel)/i }),
    ).not.toBeInTheDocument();
  });

  it("submits the invoice and triggers onSuccess", async () => {
    const handleSuccess = vi.fn();
    render(
      <NewInvoiceScreen onSuccess={handleSuccess} initialPatientId="pat-123" />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Muhammad Imran ·/i)).toBeInTheDocument();
    });

    // Add CBC through the searchable picker
    const testSelect = screen.getByLabelText("Available tests");
    await waitFor(() => expect(testSelect).toBeEnabled());
    fireEvent.change(testSelect, { target: { value: "CBC" } });
    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /Complete Blood Count \(CBC\)/i }),
      ).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole("option", { name: /Complete Blood Count \(CBC\)/i }),
    );

    const submitBtn = screen.getByRole("button", { name: /Create invoice/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(billingService.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          patient_id: "pat-123",
          items: expect.arrayContaining([
            expect.objectContaining({
              test_id: "test-01",
              qty: 1,
            }),
          ]),
        }),
      );
      expect(handleSuccess).toHaveBeenCalledWith(mockCreatedInvoice);
    });
  });

  describe("partner names (Doc 05 RM-8)", () => {
    const signInAs = (role: UserRole) =>
      useAuthStore.setState({
        user: { id: "u1", email: "u@lab.test", name: "U", role },
      } as never);

    beforeEach(() => {
      vi.spyOn(partnersService, "getPartnerNames").mockResolvedValue([
        { id: "partner-1", name: "Dr. Tariq" },
      ]);
      vi.mocked(patientService.listPatients).mockResolvedValue([
        { ...mockPatients[0]!, referral_partner_id: "partner-1" },
      ]);
    });
    afterEach(() => useAuthStore.setState({ user: null }));

    it.each(["owner", "manager"] as const)(
      "shows the picker to %s",
      async (role) => {
        signInAs(role);
        render(<NewInvoiceScreen />);
        expect(
          await screen.findByRole("option", { name: "Dr. Tariq" }),
        ).toBeInTheDocument();
      },
    );

    it("hides it from Reception but keeps the patient's partner on the invoice", async () => {
      signInAs("reception");
      vi.mocked(billingService.createInvoice).mockRejectedValue({
        code: "inactive_referral_partner",
      });
      render(<NewInvoiceScreen initialPatientId="pat-123" />);

      await screen.findByText(/Muhammad Imran ·/i);
      const testSelect = screen.getByLabelText("Available tests");
      await waitFor(() => expect(testSelect).toBeEnabled());
      fireEvent.change(testSelect, { target: { value: "CBC" } });
      fireEvent.click(
        await screen.findByRole("option", {
          name: /Complete Blood Count \(CBC\)/i,
        }),
      );
      expect(screen.queryByLabelText("Referred by")).not.toBeInTheDocument();
      expect(partnersService.getPartnerNames).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: /create invoice/i }));
      await waitFor(() =>
        expect(billingService.createInvoice).toHaveBeenCalledWith(
          expect.objectContaining({ referral_partner_id: "partner-1" }),
        ),
      );
      // No picker to choose another partner with, so say who can.
      expect(await screen.findByText(/Ask a Manager/)).toBeInTheDocument();
    });
  });
});
