import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccessControlScreen } from "../../features/platform/AccessControlScreen";
import { AuditLogScreen } from "../../features/platform/AuditLogScreen";
import { LabsListScreen } from "../../features/platform/LabsListScreen";
import { PlatformLayout } from "../../features/platform/PlatformLayout";
import { platformService } from "../../features/platform/platformService";
import { SubscriptionDetailScreen } from "../../features/platform/SubscriptionDetailScreen";
import type {
  AccessControlData,
  AuditEntry,
  SubscriptionDetailResponse,
  TenantListResponse,
} from "../../features/platform/types";
import { ThemeProvider } from "../../theme/ThemeProvider";

vi.mock("../../features/platform/platformService", () => ({
  platformService: {
    getOverview: vi.fn().mockRejectedValue(new Error("not needed here")),
    listTenants: vi.fn(),
    getAuditLog: vi.fn(),
    getSubscription: vi.fn(),
    markSubscriptionPaid: vi.fn(),
    getAccessControl: vi.fn(),
    updateAccessControl: vi.fn(),
  },
}));

const api = vi.mocked(platformService);

function openAt(path: string): void {
  render(
    <ThemeProvider>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={[path]}>
          <PlatformLayout>
            <Routes>
              <Route path="/platform/tenants" element={<LabsListScreen />} />
              <Route path="/platform/audit" element={<AuditLogScreen />} />
              <Route
                path="/platform/access"
                element={<AccessControlScreen />}
              />
              <Route
                path="/platform/subscriptions/:id"
                element={<SubscriptionDetailScreen />}
              />
            </Routes>
          </PlatformLayout>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("The search in the top bar", () => {
  const nothing: TenantListResponse = { tenants: [], next_cursor: null };
  const search = (): HTMLElement =>
    within(screen.getByRole("search")).getByRole("textbox");

  it("takes the focus on Ctrl+K and filters the labs while you type", async () => {
    api.listTenants.mockResolvedValue(nothing);
    const user = userEvent.setup();
    openAt("/platform/tenants");

    await user.keyboard("{Control>}k{/Control}");
    expect(search()).toHaveFocus();
    await user.keyboard("lahore");

    await waitFor(() =>
      expect(api.listTenants).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "lahore" }),
      ),
    );
    // The list's own box shows the same words.
    expect(screen.getAllByDisplayValue("lahore")).toHaveLength(2);
  });

  it("opens the filtered list on Enter from another screen", async () => {
    api.listTenants.mockResolvedValue(nothing);
    api.getAuditLog.mockResolvedValue({ audit: [], next_cursor: null });
    const user = userEvent.setup();
    openAt("/platform/audit");

    await user.type(search(), "claude{Enter}");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Labs" }),
    ).toBeInTheDocument();
    expect(api.listTenants).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: "claude" }),
    );
  });
});

describe("Audit log", () => {
  const entry = (id: string, over: Partial<AuditEntry> = {}): AuditEntry => ({
    id,
    actor_id: "1c9d",
    actor_email: "sana@labflow.pk",
    action: "tenant.suspended",
    before: null,
    after: null,
    at: "2026-12-26T20:30:00Z",
    ...over,
  });

  it("asks for whole days, shows people and Pakistan time, and loads older rows", async () => {
    api.getAuditLog
      .mockResolvedValueOnce({ audit: [], next_cursor: null })
      .mockResolvedValueOnce({ audit: [], next_cursor: null })
      .mockResolvedValueOnce({ audit: [entry("1")], next_cursor: "older" })
      .mockResolvedValueOnce({
        audit: [
          entry("2", { actor_id: null, actor_email: null }),
          entry("3", { actor_email: null }),
        ],
        next_cursor: null,
      });
    const user = userEvent.setup();
    openAt("/platform/audit");

    await user.type(screen.getByLabelText("From date"), "2026-12-26");
    await user.type(screen.getByLabelText("To date"), "2026-12-26");

    const row = (await screen.findByText("sana@labflow.pk")).closest("tr");
    // 20:30 UTC is half past one the next morning in Pakistan.
    expect(row).toHaveTextContent(/27 Dec 2026.*01:30/);
    expect(api.getAuditLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        start_date: "2026-12-26",
        end_date: "2026-12-26",
      }),
    );

    await user.click(
      screen.getByRole("button", { name: "Load older entries" }),
    );
    expect(await screen.findByText("LabFlow (automatic)")).toBeInTheDocument();
    expect(screen.getByText("Removed operator")).toBeInTheDocument();
    expect(screen.getByText("sana@labflow.pk")).toBeInTheDocument();
    expect(api.getAuditLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "older" }),
    );
    expect(screen.queryByRole("button", { name: /Load older/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /immutable|cryptographic|trigger|tamper/i,
    );
  });
});

describe("Mark Paid", () => {
  const licence: SubscriptionDetailResponse = {
    id: "sub-1",
    tenant: { id: "t", name: "City Lab", slug: "citylab", city: "Lahore" },
    plan: { id: "single", name: "Lifetime", price: "71999.00" },
    billing_cycle: "lifetime",
    amount: "71999.00",
    status: "active",
    starts_at: null,
    ends_at: null,
    next_due: null,
    maintenance: { amount: "10799.85", next_due: "2027-12-26", overdue: false },
    payments: [],
    available_plans: [],
  };

  it("says a reference is missing next to the field, and opens no dialog", async () => {
    api.getSubscription.mockResolvedValue({ ...licence, maintenance: null });
    const user = userEvent.setup();
    openAt("/platform/subscriptions/sub-1");

    await user.click(
      await screen.findByRole("button", { name: /Record payment/ }),
    );

    const field = screen.getByLabelText("Transaction reference *");
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription(
      /Enter the transaction reference/,
    );
    expect(field).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText(/Amount received/)).toHaveValue(71999);
  });

  it("records the yearly fee of a paid licence as maintenance", async () => {
    api.getSubscription.mockResolvedValue(licence);
    api.markSubscriptionPaid.mockResolvedValue({
      detail: "Payment recorded.",
      payment_id: "p1",
      next_due: null,
    });
    const user = userEvent.setup();
    openAt("/platform/subscriptions/sub-1");

    expect(
      await screen.findByRole("radio", { name: "Yearly maintenance" }),
    ).toBeChecked();
    await user.type(screen.getByLabelText("Transaction reference *"), "FT-1");
    await user.click(screen.getByRole("button", { name: /Record payment/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /PKR 10,799\.85 received from City Lab for yearly maintenance/,
    );
    await user.type(screen.getByLabelText("Security code"), "123456");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Record Payment",
      }),
    );

    await waitFor(() =>
      expect(api.markSubscriptionPaid).toHaveBeenCalledWith(
        "sub-1",
        expect.objectContaining({
          kind: "maintenance",
          amount: "10799.85",
          reference: "FT-1",
        }),
        "123456",
      ),
    );
  });
});

describe("Access", () => {
  it("keeps the real plan and limits on screen after a save", async () => {
    const access: AccessControlData = {
      tenant_id: "t1",
      tenant_name: "City Lab",
      tenant_slug: "citylab",
      plan_name: "Starter",
      max_branches: 1,
      max_staff: 5,
      branches_used: 1,
      staff_accounts: 3,
      staff_limit: null,
      enabled_roles: ["owner"],
      roles: [],
      feature_flags: {},
    };
    api.listTenants.mockResolvedValue({
      tenants: [{ id: "t1", name: "City Lab", slug: "citylab" }],
      next_cursor: null,
    } as unknown as TenantListResponse);
    api.getAccessControl.mockResolvedValue(access);
    api.updateAccessControl.mockResolvedValue({ ...access, staff_limit: 4 });
    const user = userEvent.setup();
    openAt("/platform/access");

    await user.type(
      await screen.findByLabelText(/Staff accounts allowed/),
      "4",
    );
    await user.click(screen.getByRole("button", { name: /Save access/ }));
    await user.type(screen.getByLabelText("Security code"), "123456");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Save access",
      }),
    );

    expect(await screen.findByText("Access saved.")).toBeInTheDocument();
    expect(screen.getByText("Starter")).toBeInTheDocument();
    expect(screen.getByText("Branches: 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Staff accounts: 3 of 5")).toBeInTheDocument();
    expect(screen.queryByText(/unlimited/i)).toBeNull();
  });
});
