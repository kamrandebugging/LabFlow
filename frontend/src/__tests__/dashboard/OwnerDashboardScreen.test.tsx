import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../features/auth/authStore";
import { billingService } from "../../features/billing/billingService";
import { OwnerDashboardScreen } from "../../features/dashboard/OwnerDashboardScreen";
import { partnersService } from "../../features/partners/partnersService";
import { reportsService } from "../../features/reports/reportsService";
import { resultsService } from "../../features/results/resultsService";
import { sampleService } from "../../features/samples/sampleService";
import { staffService } from "../../features/staff/staffService";

vi.mock("../../features/staff/staffService", () => ({
  staffService: {
    list: vi.fn(),
    resetPassword: vi.fn(),
    resetTotp: vi.fn(),
  },
}));
vi.mock("../../features/billing/billingService", () => ({
  billingService: { listInvoices: vi.fn() },
}));
vi.mock("../../features/samples/sampleService", () => ({
  sampleService: { listSamples: vi.fn() },
}));
vi.mock("../../features/results/resultsService", () => ({
  resultsService: { getApprovalsQueue: vi.fn() },
}));
vi.mock("../../features/partners/partnersService", () => ({
  partnersService: { getSettlements: vi.fn() },
}));
vi.mock("../../features/reports/reportsService", () => ({
  reportsService: {
    getExceptions: vi.fn(),
    getAnalytics: vi.fn().mockResolvedValue({ by_day: [] }),
  },
}));

const owner = {
  id: "owner-1",
  email: "owner@verify-1113.local",
  display_name: "Verification Owner",
  role: "owner" as const,
  branch_ids: [] as string[],
};

describe("Owner dashboard (Veyla look)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession("token", owner);
    vi.mocked(staffService.list).mockResolvedValue({
      owner: null,
      results: [],
      next_cursor: null,
      staff_count: 0,
      plan_staff_limit: null,
      enabled_roles: [],
      branches: [],
    } as never);
    vi.mocked(billingService.listInvoices).mockResolvedValue({
      results: [
        {
          id: "inv-1",
          patient_id: "p1",
          branch_id: "b1",
          status: "paid",
          subtotal: "500.00",
          discount_amount: "0.00",
          total: "500.00",
          net_paid: "500.00",
          created_at: new Date().toISOString(),
        },
        {
          id: "inv-2",
          patient_id: "p2",
          branch_id: "b1",
          status: "paid",
          subtotal: "500.00",
          discount_amount: "0.00",
          total: "500.00",
          net_paid: "500.00",
          created_at: new Date().toISOString(),
        },
      ],
      next_cursor: null,
      daily_total: "1000.00",
    });
    vi.mocked(sampleService.listSamples).mockResolvedValue({
      results: [],
      total: 0,
    });
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValue([]);
    vi.mocked(partnersService.getSettlements).mockResolvedValue({
      results: [],
      next_cursor: null,
    });
    vi.mocked(reportsService.getExceptions).mockResolvedValue({
      results: [],
      counts: {
        total: 3,
        failed_generation: 0,
        failed_delivery: 1,
        late_transfer: 2,
        critical_unacknowledged: 0,
        stuck_sample: 0,
      },
    });
  });

  it("renders the owner's real tenant figures with Veyla cards and waffle chart", async () => {
    render(
      <MemoryRouter>
        <OwnerDashboardScreen />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "Business overview" }),
    ).toBeInTheDocument();
    expect((await screen.findAllByText("PKR 1,000.00")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("2 late sample transfers")).toBeInTheDocument();
    expect(screen.getByText("1 failed report delivery")).toBeInTheDocument();

    // Veyla checks-per-day waffle chart
    expect(screen.getByText("Checks per day")).toBeInTheDocument();
    expect(screen.getByText("Start a check")).toBeInTheDocument();

    // Veyla review queue and unconfigured telemetry cards
    expect(screen.getByText("Review queue")).toBeInTheDocument();
    expect(screen.getByText("Next up")).toBeInTheDocument();
    expect(screen.getByText("Channel breakdown")).toBeInTheDocument();
    expect(screen.getByText("Turnaround time by hour")).toBeInTheDocument();
    expect(screen.getAllByText("Not available yet").length).toBe(2);
  });

  it("renders every section and pairs the critical value with an icon and urgent pill", async () => {
    vi.mocked(reportsService.getExceptions).mockResolvedValue({
      results: [],
      counts: {
        total: 1,
        failed_generation: 0,
        failed_delivery: 0,
        late_transfer: 0,
        critical_unacknowledged: 1,
        stuck_sample: 0,
      },
    });

    render(
      <MemoryRouter>
        <OwnerDashboardScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Samples by status")).toBeInTheDocument();
    expect(screen.getByText("Settlements")).toBeInTheDocument();
    expect(screen.getByText("Exceptions")).toBeInTheDocument();
    expect(screen.getByText("Staff passwords")).toBeInTheDocument();
    const critical = screen.getByText("1 critical result not acknowledged");
    expect(critical).toBeInTheDocument();
    // The critical row carries an icon/dot as a second, non-colour signal.
    expect(
      critical.parentElement?.querySelector('[aria-hidden="true"]'),
    ).not.toBeNull();
    expect(screen.getByText("Urgent")).toBeInTheDocument();
  });

  it("marks nothing urgent when no critical result is open", async () => {
    render(
      <MemoryRouter>
        <OwnerDashboardScreen />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("0 critical results not acknowledged"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Urgent")).not.toBeInTheDocument();
  });

  it("leaves cancelled invoices out of today's figures, as the server does", async () => {
    const invoice = {
      patient_id: "p1",
      branch_id: "b1",
      subtotal: "700.00",
      discount_amount: "0.00",
      total: "700.00",
      net_paid: "300.00",
      created_at: new Date().toISOString(),
    };
    vi.mocked(billingService.listInvoices).mockResolvedValue({
      results: [
        { ...invoice, id: "open", status: "partial" },
        { ...invoice, id: "gone", status: "cancelled" },
      ],
      next_cursor: null,
      daily_total: "700.00",
    });

    render(
      <MemoryRouter>
        <OwnerDashboardScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("PKR 700.00")).toBeInTheDocument();
    expect(screen.getByText("PKR 300.00")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("kpi-invoices-count")).getByText("1"),
    ).toBeInTheDocument();
  });

  it("renders an em dash when the billing read fails", async () => {
    vi.mocked(billingService.listInvoices).mockRejectedValue(
      new Error("offline"),
    );

    render(
      <MemoryRouter>
        <OwnerDashboardScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Invoiced today")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.queryByText("PKR 0.00")).not.toBeInTheDocument();
  });
});
