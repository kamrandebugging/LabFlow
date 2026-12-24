import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { DayCloseScreen } from "../../features/billing/DayCloseScreen";
import { billingService } from "../../features/billing/billingService";
import { settingsService } from "../../features/settings/settingsService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/settings/settingsService", async () => {
  const actual = await vi.importActual(
    "../../features/settings/settingsService",
  );
  return {
    ...actual,
    settingsService: {
      getBranches: vi.fn(),
    },
  };
});

vi.mock("../../features/billing/billingService", async () => {
  const actual = await vi.importActual("../../features/billing/billingService");
  return {
    ...actual,
    billingService: {
      getDayClose: vi.fn(),
      getDayCloseHistory: vi.fn(),
      closeDay: vi.fn(),
      reopenDay: vi.fn(),
    },
  };
});

const DAY_CLOSE_DATA = {
  branch_id: "b1",
  date: "2026-11-30",
  active_business_date: "2026-12-01",
  closed: false,
  totals: {
    method_totals: {
      cash: { in: "3500.00", out: "0.00", net: "3500.00" },
      card: { in: "0.00", out: "0.00", net: "0.00" },
    },
    total_in: "3500.00",
    total_out: "0.00",
    net_total: "3500.00",
    total_invoices: 4,
    total_discount: "0.00",
    total_credit_notes: "0.00",
    expected_cash: "3500.00",
  },
  close: null,
  reopens: [],
};

describe("DayCloseScreen (locked Veyla design, D3 & D4 fixes)", () => {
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

    vi.mocked(settingsService.getBranches).mockResolvedValue([
      {
        id: "b1",
        code: "LHQ",
        name: "Gulberg Main",
        address: null,
        phone: null,
        is_collection_centre: false,
        result_entry_enabled: true,
        deleted_at: null,
      },
    ]);
    vi.mocked(billingService.getDayClose).mockResolvedValue(DAY_CLOSE_DATA);
    vi.mocked(billingService.getDayCloseHistory).mockResolvedValue([
      {
        id: "dc-prev",
        branch_id: "b1",
        business_date: "2026-11-29",
        net_total: "2100.00",
        closed_by_name: "Owner",
        status: "closed",
        closed_at: "2026-11-30T00:05:00Z",
      },
    ]);
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("offers a Manager only their own branches", async () => {
    const [own] = await settingsService.getBranches();
    vi.mocked(settingsService.getBranches).mockResolvedValue([
      { ...own!, id: "b2", code: "HQ1", name: "Another branch" },
      own!,
    ]);
    const { user } = useAuthStore.getState();
    useAuthStore.setState({ user: { ...user!, role: "manager" } });

    render(<DayCloseScreen />);

    expect(
      await screen.findByRole("option", { name: "LHQ — Gulberg Main" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Another branch/ })).toBeNull();
  });

  it("renders single KPI hero and single Totals section (D3) + clean Counted cash input (D4)", async () => {
    render(<DayCloseScreen />);

    // D3: Totals by payment method appears ONCE
    expect(await screen.findAllByText("Totals by payment method")).toHaveLength(
      1,
    );
    expect(screen.getAllByText("Credit notes")).toHaveLength(1);

    // D4: Counted cash label above input with short 0.00 placeholder (never truncated)
    const input = screen.getByLabelText("Counted cash");
    expect(input).toHaveAttribute("placeholder", "0.00");

    // Disabled reason is shown next to Close Day button
    expect(
      screen.getByText(
        "Today's business day can only be closed after midnight PKT.",
      ),
    ).toBeInTheDocument();

    // Live Difference Matched pill when counted matches expected on a past day
    fireEvent.change(screen.getByLabelText("Business date"), {
      target: { value: "2026-11-30" },
    });
    fireEvent.change(screen.getByLabelText("Counted cash"), {
      target: { value: "3500" },
    });
    expect(screen.getByText("Matched")).toBeInTheDocument();

    // Previous closes list
    expect(screen.getByText("29 Nov 2026")).toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    render(<DayCloseScreen />);
    expect(
      await screen.findByRole("heading", { name: "دن کا اختتام" }),
    ).toBeInTheDocument();
  });
});
