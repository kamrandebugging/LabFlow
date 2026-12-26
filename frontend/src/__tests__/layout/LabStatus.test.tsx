import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../features/auth/authStore";
import type { UserRole } from "../../features/auth/types";
import type { LabStatus } from "../../features/layout/labStatus";
import { TenantLayout } from "../../features/layout/TenantLayout";
import { inboxService } from "../../features/inbox/inboxService";
import { partnersService } from "../../features/partners/partnersService";
import { apiRequest } from "../../lib/apiClient";
import { queryClient } from "../../lib/queryClient";
import { ThemeProvider } from "../../theme/ThemeProvider";

vi.mock("../../lib/apiClient", async (load) => ({
  ...(await load<typeof import("../../lib/apiClient")>()),
  apiRequest: vi.fn(),
}));
vi.mock("../../features/auth/tenantContext", () => ({
  fetchTenantContext: vi.fn().mockResolvedValue(null),
  getSubdomainTenant: vi.fn().mockReturnValue(null),
}));
vi.mock("../../features/results/resultsService", () => ({
  resultsService: { getApprovalsQueue: vi.fn().mockResolvedValue([]) },
}));
vi.mock("../../features/partners/partnersService", () => ({
  partnersService: { getSettlements: vi.fn() },
}));
vi.mock("../../features/inbox/inboxService", () => ({
  inboxService: { summary: vi.fn() },
}));
vi.mock("../../features/reports/reportsService", () => ({
  reportsService: { getExceptions: vi.fn().mockRejectedValue(new Error()) },
}));

const ON: LabStatus = {
  features: {
    referral_partners: true,
    settlements: true,
    advanced_analytics: true,
    automated_whatsapp: true,
  },
  maintenance: false,
  read_only: false,
  payment_due: null,
};
const DUE = {
  amount: "2999.00",
  due_date: "2026-12-20",
  read_only_from: "2027-01-04",
};

function openLab(status: LabStatus, role: UserRole = "owner", at = "/"): void {
  vi.mocked(apiRequest).mockResolvedValue(status);
  useAuthStore.setState({
    accessToken: "token",
    user: {
      id: `user-${role}`,
      email: "person@lab.test",
      display_name: "Person",
      role,
      totp_enabled: true,
    },
  } as never);
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route element={<TenantLayout />}>
            <Route path="*" element={<div>Page outlet</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("What LabFlow allows this lab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    vi.mocked(inboxService.summary).mockResolvedValue({
      unread: 0,
      waiting: 0,
    });
    vi.mocked(partnersService.getSettlements).mockResolvedValue({
      results: [],
      next_cursor: null,
    });
  });

  it("shows no banner while everything is in order", async () => {
    openLab(ON);
    await waitFor(() => expect(apiRequest).toHaveBeenCalled());
    expect(await screen.findByText("Page outlet")).toBeInTheDocument();
    expect(screen.queryByTestId("lab-banner")).not.toBeInTheDocument();
  });

  it("tells the Owner what is owed, and when saving stops", async () => {
    openLab({ ...ON, payment_due: DUE });
    const banner = await screen.findByTestId("lab-banner");
    expect(banner).toHaveTextContent(/PKR 2,999\.00/);
    expect(banner).toHaveTextContent(/20 Dec 2026/);
    expect(banner).toHaveTextContent(/read-only on 04 Jan 2027/);
  });

  it("explains a read-only lab without the bill to other staff", async () => {
    openLab({ ...ON, read_only: true }, "reception");
    const banner = await screen.findByTestId("lab-banner");
    expect(banner).toHaveTextContent(/This lab is read-only/);
    expect(banner).not.toHaveTextContent(/PKR/);
  });

  it("says when LabFlow is under maintenance", async () => {
    openLab({ ...ON, maintenance: true }, "technician");
    expect(await screen.findByTestId("lab-banner")).toHaveTextContent(
      /under maintenance/,
    );
  });

  it("hides a switched-off feature and explains its page", async () => {
    openLab(
      { ...ON, features: { ...ON.features, settlements: false } },
      "owner",
      "/settlements/2026-11",
    );
    expect(
      await screen.findByRole("heading", {
        name: "Settlements is switched off",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Page outlet")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /^Settlements/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Partners/ }).length,
    ).toBeGreaterThan(0);
  });
});
