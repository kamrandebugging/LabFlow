import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotFoundScreen } from "../../components/NotFoundScreen";
import { useAuthStore } from "../../features/auth/authStore";
import type { UserRole } from "../../features/auth/types";
import { TenantLayout } from "../../features/layout/TenantLayout";
import { partnersService } from "../../features/partners/partnersService";
import { reportsService } from "../../features/reports/reportsService";
import { resultsService } from "../../features/results/resultsService";
import { ThemeProvider } from "../../theme/ThemeProvider";

vi.mock("../../features/auth/tenantContext", () => ({
  fetchTenantContext: vi.fn().mockResolvedValue({
    name: "Test Lab",
    slug: "test-lab",
    city: "Lahore",
  }),
  getSubdomainTenant: vi.fn().mockReturnValue(null),
}));
vi.mock("../../features/results/resultsService", () => ({
  resultsService: { getApprovalsQueue: vi.fn() },
}));
vi.mock("../../features/partners/partnersService", () => ({
  partnersService: { getSettlements: vi.fn() },
}));
vi.mock("../../features/reports/reportsService", () => ({
  reportsService: { getExceptions: vi.fn() },
}));
// The real drawer loads patients and the catalog; a marker is enough here.
vi.mock("../../features/billing/NewInvoiceScreen", () => ({
  NewInvoiceScreen: () => <div>New invoice form</div>,
}));

function signIn(role: UserRole): void {
  useAuthStore.getState().setSession("token", {
    id: "u1",
    email: `${role}@lab.pk`,
    role,
    branch_ids: ["b1"],
    totp_enabled: true,
    enabled_roles: ["owner", "manager", "reception", "technician"],
  });
}

function renderShell(): void {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<TenantLayout />}>
            <Route path="/" element={<div>Dashboard outlet</div>} />
            <Route path="/invoices" element={<div>Invoices list</div>} />
          </Route>
          <Route path="/login" element={<div>Login screen</div>} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("Task 19: + New button and 404", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValue([]);
    vi.mocked(partnersService.getSettlements).mockResolvedValue({
      results: [],
      next_cursor: null,
    });
    vi.mocked(reportsService.getExceptions).mockResolvedValue({
      results: [],
      counts: {
        total: 0,
        failed_generation: 0,
        failed_delivery: 0,
        late_transfer: 0,
        critical_unacknowledged: 0,
        stuck_sample: 0,
      },
    });
  });

  it("+ New opens the New Invoice drawer for reception", async () => {
    signIn("reception");
    renderShell();
    await userEvent.click(
      await screen.findByRole("button", { name: "New invoice" }),
    );
    expect(await screen.findByText("Invoices list")).toBeInTheDocument();
    expect(await screen.findByText("New invoice form")).toBeInTheDocument();
  });

  it("hides + New from roles that cannot create invoices", async () => {
    signIn("technician");
    renderShell();
    expect((await screen.findAllByText("Test Lab")).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "New invoice" }),
    ).not.toBeInTheDocument();
  });

  it("shows a real 404 instead of the login screen", () => {
    signIn("manager");
    render(
      <MemoryRouter initialEntries={["/no-such-page"]}>
        <Routes>
          <Route path="*" element={<NotFoundScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Go to your dashboard/i }),
    ).toBeInTheDocument();
  });
});
