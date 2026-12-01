import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { PartnersListScreen } from "../../features/partners/PartnersListScreen";
import { partnersService } from "../../features/partners/partnersService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/partners/partnersService", async () => {
  const actual = await vi.importActual(
    "../../features/partners/partnersService",
  );
  return {
    ...actual,
    partnersService: {
      getPartners: vi.fn(),
      createPartner: vi.fn(),
      updatePartner: vi.fn(),
      deletePartner: vi.fn(),
      getShareLedger: vi.fn().mockResolvedValue({
        results: [],
        next_cursor: null,
        totals: { count: 0, amount: "0.00" },
      }),
    },
  };
});

const PARTNER = {
  id: "p1",
  name: "Dr. Ayesha Clinic",
  organisation: "Gulberg Care",
  phone: "+92 300 1112233",
  email: "clinic@example.pk",
  is_active: true,
  referrals_this_month: 7,
  total_share_earned_pkr: "3500.00",
  share_percent: "10.00",
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};

describe("PartnersListScreen (locked Veyla Partners design)", () => {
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
    vi.mocked(partnersService.getPartners).mockResolvedValue([PARTNER]);
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders Cards default with computed referrals/earned, 3 KPIs, and opens drawer", async () => {
    render(
      <MemoryRouter>
        <PartnersListScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Dr. Ayesha Clinic")).toBeInTheDocument();
    expect(screen.queryByText(/Showing 0 partners/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cards" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("10.00%")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Dr. Ayesha Clinic"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Open full detail");
    expect(dialog).toHaveTextContent("View Ledger");
  });

  it("renders 4-step guide empty state and zero hint when 0 partners", async () => {
    vi.mocked(partnersService.getPartners).mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <PartnersListScreen />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("No referral partners yet"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Add your first partner").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("link", { name: "View Ledger" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View Settlements" }),
    ).toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    render(
      <MemoryRouter>
        <PartnersListScreen />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "ریفرل پارٹنرز" }),
    ).toBeInTheDocument();
  });
});
