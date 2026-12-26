import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { LabDetailScreen } from "../../features/platform/LabDetailScreen";
import { OverviewScreen } from "../../features/platform/OverviewScreen";
import { platformService } from "../../features/platform/platformService";
import { SubscriptionsScreen } from "../../features/platform/SubscriptionsScreen";
import type {
  OverviewMetrics,
  SubscriptionListResponse,
  TenantDetail,
  TenantListResponse,
} from "../../features/platform/types";

vi.mock("../../features/platform/platformService", () => ({
  platformService: {
    getTenant: vi.fn(),
    suspendTenant: vi.fn(),
    reactivateTenant: vi.fn(),
    offboardTenant: vi.fn(),
    completeOffboarding: vi.fn(),
    resetOwnerTotp: vi.fn(),
    listSubscriptions: vi.fn(),
    listTenants: vi.fn(),
    getOverview: vi.fn(),
  },
}));

const lab = {
  id: "lab-1",
  slug: "citylab",
  name: "City Lab",
  status: "active",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
  schema_name: "tenant_citylab",
  domains: [{ domain: "citylab.localhost", is_primary: true }],
  subscription: null,
  plan: null,
  branches_used: 1,
  branches_limit: 3,
  schema_size_bytes: 1024,
  owner_name: "Dr. Asma",
  owner_email: "owner@citylab.pk",
  migration_state: {
    schema_exists: true,
    applied_migrations: null,
    pending_migrations: null,
    in_sync: null,
    latest_applied: null,
  },
  offboarding: null,
} as unknown as TenantDetail;

const leaving = (grace_elapsed: boolean): TenantDetail => ({
  ...lab,
  status: "suspended",
  offboarding: {
    started_at: "2026-12-26T08:00:00Z",
    grace_ends_at: "2027-01-25T08:00:00Z",
    grace_elapsed,
    export_ready: true,
  },
});

async function openLab(tenant: TenantDetail): Promise<void> {
  vi.mocked(platformService.getTenant).mockResolvedValue(tenant);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/platform/tenants/lab-1"]}>
        <Routes>
          <Route path="/platform/tenants/:id" element={<LabDetailScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "City Lab" });
}

const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });

describe("Lab billing card", () => {
  const billed = (
    billing_cycle: "monthly" | "lifetime",
    next_due: string | null,
  ): TenantDetail =>
    ({
      ...lab,
      plan: { id: "p", name: "Plan", price: "143999.00" },
      billing_summary: {
        plan_name: "Plan",
        price: "143999.00",
        status: "active",
        billing_cycle,
        next_due,
        started_at: null,
        ends_at: null,
      },
    }) as unknown as TenantDetail;

  it("shows a lifetime licence as paid once", async () => {
    await openLab(billed("lifetime", null));
    expect(screen.getByText("one time")).toBeInTheDocument();
    expect(screen.getByText("None (paid once)")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(
      /month|Good Standing|Recurring/i,
    );
  });

  it("shows the real due date of a monthly lab", async () => {
    await openLab(billed("monthly", "2027-01-10"));
    expect(screen.getByText("/ month")).toBeInTheDocument();
    expect(screen.getByText("10 Jan 2027")).toBeInTheDocument();
  });
});

describe("Lab actions", () => {
  beforeEach(() => vi.resetAllMocks());

  it("tells the truth about suspension and sends the reason with the code", async () => {
    const user = userEvent.setup();
    await openLab(lab);
    await user.click(button("pause_circle Suspend Node"));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      /Nobody from City Lab will be able to sign in, including the lab Owner/,
    );
    expect(dialog).not.toHaveTextContent(/read-only/i);
    await user.type(screen.getByLabelText("Security code"), "123456");
    expect(button("Confirm Suspension")).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason for Suspension/), "Unpaid");
    await user.click(button("Confirm Suspension"));

    expect(platformService.suspendTenant).toHaveBeenCalledWith(
      "lab-1",
      "Unpaid",
      "123456",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("invents nothing the server did not send", async () => {
    await openLab(lab);
    expect(screen.getByText("Could not be checked")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(
      /1,000|10 GB|P-9|In Sync|req|SMS|Unlimited|Isolat/i,
    );
  });

  it("names the lab and the Owner before 2FA is reset, and is honest after", async () => {
    vi.mocked(platformService.resetOwnerTotp).mockResolvedValue({
      totp_enabled: false,
    });
    const user = userEvent.setup();
    await openLab(lab);
    await user.click(button("Reset 2FA"));
    const dialog = screen.getByRole("dialog", { name: "Reset Owner 2FA" });
    expect(dialog).toHaveTextContent(
      /Dr\. Asma \(owner@citylab\.pk\), the Owner of City Lab/,
    );
    expect(platformService.resetOwnerTotp).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Security code"), "123456");
    await user.click(screen.getAllByRole("button", { name: "Reset 2FA" })[1]!);
    expect(await screen.findByRole("status")).toHaveTextContent(
      /must set it up again at their next sign-in before they can work/,
    );
    expect(document.body.textContent).not.toMatch(/optional/i);
  });

  it("is usable with the keyboard alone and gives the focus back", async () => {
    const user = userEvent.setup();
    await openLab(lab);
    button("pause_circle Suspend Node").focus();
    await user.keyboard("{Enter}");

    const dialog = screen.getByRole("dialog");
    expect(screen.getByLabelText(/Reason for Suspension/)).toHaveFocus();
    for (let press = 0; press < 5; press += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("pause_circle Suspend Node")).toHaveFocus();
  });

  it("keeps the dialog open on a refused code and never offers it again", async () => {
    vi.mocked(platformService.resetOwnerTotp).mockRejectedValue(
      new Error("This code is wrong or has expired."),
    );
    const user = userEvent.setup();
    await openLab(lab);
    await user.click(button("Reset 2FA"));
    await user.type(screen.getByLabelText("Security code"), "000000");
    await user.click(screen.getAllByRole("button", { name: "Reset 2FA" })[1]!);

    expect(
      await screen.findByText("This code is wrong or has expired."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Security code")).toHaveValue("");

    await user.click(button("Cancel"));
    await user.click(button("Email set-up link"));
    expect(screen.queryByText("This code is wrong or has expired.")).toBeNull();
  });

  it("asks why when the 30-day wait is skipped", async () => {
    const user = userEvent.setup();
    await openLab(leaving(false));
    await user.click(button("delete Complete Offboarding"));

    expect(
      screen.getByRole("dialog", { name: "Delete City Lab" }),
    ).toHaveTextContent(/cannot be undone/);
    await user.type(screen.getByLabelText("Security code"), "123456");
    expect(button("Delete Lab Permanently")).toBeDisabled();
    await user.type(
      screen.getByLabelText(/Reason for not waiting/),
      "Owner asked",
    );
    await user.click(button("Delete Lab Permanently"));

    expect(platformService.completeOffboarding).toHaveBeenCalledWith(
      "lab-1",
      "Owner asked",
      "123456",
    );
  });

  it("needs no reason once the wait is over", async () => {
    const user = userEvent.setup();
    await openLab(leaving(true));
    await user.click(button("delete Complete Offboarding"));
    await user.type(screen.getByLabelText("Security code"), "123456");
    await user.click(button("Delete Lab Permanently"));

    expect(platformService.completeOffboarding).toHaveBeenCalledWith(
      "lab-1",
      null,
      "123456",
    );
  });

  it("offers nothing to do on a deleted lab", async () => {
    await openLab({ ...lab, status: "deleted", domains: [] });

    expect(
      screen.queryByRole("button", { name: /Suspend|Reactivate|Offboarding/ }),
    ).toBeNull();
    expect(button("Email set-up link")).toBeDisabled();
    expect(button("Reset 2FA")).toBeDisabled();
    expect(screen.getByText("Launch Console").closest("a")).not.toHaveAttribute(
      "href",
    );
  });
});

describe("Overview", () => {
  it("does not list a deleted lab", async () => {
    vi.mocked(platformService.getOverview).mockResolvedValue({
      total_labs: 1,
      active_labs: 1,
      suspended_labs: 0,
      provisioning_labs: 0,
      mrr_pkr: "5999.00",
      overdue_count: 0,
      lifetime_sold: 0,
      founding_slots_used: 0,
      founding_slots_total: 0,
      labs_growth_6months: [],
      access_mode_census: { full: 1, read_only: 0, grace: 0 },
      generated_at: "2026-12-26T08:00:00Z",
    } as OverviewMetrics);
    vi.mocked(platformService.listTenants).mockResolvedValue({
      tenants: [
        { ...lab, id: "gone", name: "Gone Lab", status: "deleted" },
        lab,
      ],
      next_cursor: null,
    } as unknown as TenantListResponse);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <OverviewScreen />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("City Lab")).toBeInTheDocument();
    expect(screen.queryByText("Gone Lab")).not.toBeInTheDocument();
  });
});

describe("Mark Paid", () => {
  it("is offered only on subscriptions that can take a payment", async () => {
    const row = (status: string) => ({
      id: `sub-${status}`,
      tenant: { id: status, name: `Lab ${status}`, slug: status, city: "" },
      plan: { id: "p", name: "Growth", price: "5999.00" },
      billing_cycle: "monthly",
      amount: "5999.00",
      status,
      starts_at: null,
      ends_at: null,
      next_due: null,
      last_payment: null,
    });
    vi.mocked(platformService.listSubscriptions).mockResolvedValue({
      subscriptions: ["active", "past_due", "cancelled", "expired"].map(row),
      summary: {
        mrr: "0.00",
        overdue_count: 1,
        overdue_amount: "0.00",
        lifetime_sold_count: 0,
        lifetime_revenue: "0.00",
        founding_slots_used: 0,
        founding_slots_total: 0,
      },
    } as unknown as SubscriptionListResponse);
    render(
      <MemoryRouter>
        <SubscriptionsScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Lab cancelled")).toBeInTheDocument();
    const payable = screen
      .getAllByRole("button", { name: "Mark Paid" })
      .map((node) => node.closest("tr")?.textContent);
    expect(payable).toHaveLength(2);
    expect(payable.join()).toMatch(/Lab active.*Lab past_due/);
  });
});
