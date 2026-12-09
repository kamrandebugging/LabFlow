import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, waitFor } from "@testing-library/react";

import {
  businessTodayIso,
  defaultDayCloseBranchId,
} from "../../features/billing/dayCloseDefaults";
import { DayCloseScreen } from "../../features/billing/DayCloseScreen";
import { billingService } from "../../features/billing/billingService";
import { settingsService } from "../../features/settings/settingsService";
import { useAuthStore } from "../../features/auth/authStore";
import type { Branch } from "../../features/settings/types";

vi.mock("../../features/settings/settingsService", async () => {
  const actual = await vi.importActual(
    "../../features/settings/settingsService",
  );
  return { ...actual, settingsService: { getBranches: vi.fn() } };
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

function branch(id: string, code: string): Branch {
  return {
    id,
    code,
    name: code,
    address: null,
    phone: null,
    is_collection_centre: false,
    result_entry_enabled: true,
    deleted_at: null,
  };
}

// The API lists branches sorted by code, so an empty HQ1 sorts before ISB.
const BRANCHES = [
  branch("hq1", "HQ1"),
  branch("isb", "ISB"),
  branch("sat", "SAT"),
];

describe("defaultDayCloseBranchId", () => {
  it("picks the user's own branch, not the first by code", () => {
    expect(defaultDayCloseBranchId(BRANCHES, ["isb"])).toBe("isb");
  });

  it("skips user branches that are not listed (closed or out of scope)", () => {
    expect(defaultDayCloseBranchId(BRANCHES, ["gone", "sat"])).toBe("sat");
  });

  it("falls back to HQ1, then the first branch", () => {
    expect(defaultDayCloseBranchId(BRANCHES, [])).toBe("hq1");
    expect(defaultDayCloseBranchId([branch("x", "ABC")], undefined)).toBe("x");
    expect(defaultDayCloseBranchId([], ["isb"])).toBe("");
  });
});

describe("businessTodayIso", () => {
  it("uses the Asia/Karachi day, not the device day", () => {
    // 2026-12-07 20:30 UTC is already 2026-12-08 01:30 in Karachi.
    expect(businessTodayIso(new Date("2026-12-07T20:30:00Z"))).toBe(
      "2026-12-08",
    );
    // 2026-12-07 18:59 UTC is still 2026-12-07 23:59 in Karachi.
    expect(businessTodayIso(new Date("2026-12-07T18:59:00Z"))).toBe(
      "2026-12-07",
    );
  });
});

describe("DayCloseScreen default branch (regression: PKR 0 expected cash)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@lab.pk",
      role: "owner",
      branch_ids: ["isb"],
    });
    vi.mocked(settingsService.getBranches).mockResolvedValue(BRANCHES);
    vi.mocked(billingService.getDayClose).mockResolvedValue({
      branch_id: "isb",
      date: "2026-12-07",
      active_business_date: "2026-12-07",
      closed: false,
      totals: {
        method_totals: { cash: { in: "1500.00", out: "0.00", net: "1500.00" } },
        total_in: "1500.00",
        total_out: "0.00",
        net_total: "1500.00",
        total_invoices: 1,
        total_discount: "0.00",
        total_credit_notes: "0.00",
        expected_cash: "1500.00",
      },
      close: null,
      reopens: [],
    });
    vi.mocked(billingService.getDayCloseHistory).mockResolvedValue([]);
  });

  it("loads totals for the user's branch on first open", async () => {
    render(<DayCloseScreen />);
    await waitFor(() => expect(billingService.getDayClose).toHaveBeenCalled());
    const branchesAsked = vi
      .mocked(billingService.getDayClose)
      .mock.calls.map((call) => call[0]);
    expect(branchesAsked).toEqual(["isb"]);
  });

  it("follows the session's branch when it arrives after the branch list", async () => {
    // A reload: the branch list can load before the session is rebuilt.
    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@lab.pk",
      role: "owner",
      branch_ids: [],
    });
    render(<DayCloseScreen />);
    await waitFor(() =>
      expect(billingService.getDayClose).toHaveBeenCalledWith(
        "hq1",
        expect.any(String),
        expect.anything(),
      ),
    );

    act(() => {
      useAuthStore.getState().setSession("token", {
        id: "u1",
        email: "owner@lab.pk",
        role: "owner",
        branch_ids: ["isb"],
      });
    });
    await waitFor(() =>
      expect(billingService.getDayClose).toHaveBeenLastCalledWith(
        "isb",
        expect.any(String),
        expect.anything(),
      ),
    );
  });
});
