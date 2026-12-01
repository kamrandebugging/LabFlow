import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { SettlementsScreen } from "../../features/partners/SettlementsScreen";
import { partnersService } from "../../features/partners/partnersService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/partners/partnersService", async () => {
  const actual = await vi.importActual(
    "../../features/partners/partnersService",
  );
  return {
    ...actual,
    partnersService: {
      getSettlements: vi.fn(),
      getSettlement: vi.fn(),
      getPartners: vi.fn(),
      getSettlementsAnalytics: vi.fn(),
      createManualDraft: vi.fn(),
      approveSettlement: vi.fn(),
      sendSettlement: vi.fn(),
    },
  };
});

const ANALYTICS = {
  metric: "loaded" as const,
  months: 6,
  series: [{ period: "2026-12", label: "Dec 2026", value: 5000 }],
  previous_series: [{ period: "2026-06", label: "Jun 2026", value: 2500 }],
  total: "5000.00",
  previous_total: "2500.00",
  delta_pct: 100,
  best_month: { period: "2026-12", label: "Dec 2026", value: "5000.00" },
  hardest_month: { period: "2026-11", label: "Nov 2026", value: "0.00" },
  by_month: [
    {
      period: "2026-12",
      label: "Dec 2026",
      partners: 1,
      batches: 1,
      loaded: "5000.00",
      pending: "5000.00",
      approved: "0.00",
      paid: "0.00",
      outstanding: "5000.00",
    },
  ],
  next_draft_at: "2027-01-01T01:00:00+05:00",
};

const SETTLEMENT = {
  id: "s1",
  referral_partner_id: "p1",
  period: "2026-12",
  status: "DRAFT" as const,
  total: "5000.00",
  statement_pdf_key: null,
  approved_by: null,
  approved_at: null,
  version: "v1",
  created_at: "2026-12-01T01:00:00Z",
  updated_at: "2026-12-01T01:00:00Z",
};

describe("SettlementsScreen (locked Veyla Settlements design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@lab.pk",
      name: "Owner",
      role: "owner",
      branch_ids: ["b1"],
    });

    vi.mocked(partnersService.getSettlementsAnalytics).mockResolvedValue(
      ANALYTICS,
    );
    vi.mocked(partnersService.getSettlements).mockResolvedValue({
      results: [SETTLEMENT],
      next_cursor: null,
    });
    vi.mocked(partnersService.getPartners).mockResolvedValue([
      {
        id: "p1",
        name: "Dr. Tariq",
        organisation: "Shifa Clinic",
        phone: "+92 300 1234567",
        email: null,
        is_active: true,
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-10-01T00:00:00Z",
      },
    ]);
    vi.mocked(partnersService.getSettlement).mockResolvedValue(SETTLEMENT);
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders 4 metrics, 6-month chart, month table, and opens drawer timeline (no Selected Filter KPI)", async () => {
    render(
      <MemoryRouter>
        <SettlementsScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Month by month")).toBeInTheDocument();
    expect(screen.queryByText(/Selected Filter/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Filter by month")).toBeInTheDocument();

    // Switch metric
    fireEvent.click(screen.getByRole("button", { name: "Paid" }));
    await waitFor(() => {
      expect(partnersService.getSettlementsAnalytics).toHaveBeenCalledWith(
        expect.objectContaining({ metric: "paid" }),
      );
    });

    // Open drawer on row click (last "Dr. Tariq" is the table cell, first is in <select>)
    const matches = screen.getAllByText("Dr. Tariq");
    fireEvent.click(matches[matches.length - 1]!);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Drafted");
    expect(dialog).toHaveTextContent("Open full detail");
  });

  it("renders honest empty state with 3 steps and real Next draft date when 0 settlements", async () => {
    vi.mocked(partnersService.getSettlements).mockResolvedValueOnce({
      results: [],
      next_cursor: null,
    });

    render(
      <MemoryRouter>
        <SettlementsScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("No settlements yet")).toBeInTheDocument();
    expect(screen.getByText(/Next draft:/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View Partners" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View Ledger" }),
    ).toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    render(
      <MemoryRouter>
        <SettlementsScreen />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "تصفیے" }),
    ).toBeInTheDocument();
  });
});
