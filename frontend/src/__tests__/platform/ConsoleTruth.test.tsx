import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConsoleErrorBoundary } from "../../features/platform/ConsoleErrorBoundary";
import { DemoRequestDetailScreen } from "../../features/platform/DemoRequestDetailScreen";
import { DemoRequestsScreen } from "../../features/platform/DemoRequestsScreen";
import { HealthScreen } from "../../features/platform/HealthScreen";
import { OverviewScreen } from "../../features/platform/OverviewScreen";
import { PlatformLayout } from "../../features/platform/PlatformLayout";
import { platformService } from "../../features/platform/platformService";
import { ProvisionScreen } from "../../features/platform/ProvisionScreen";
import { SettingsScreen } from "../../features/platform/SettingsScreen";
import { SubscriptionDetailScreen } from "../../features/platform/SubscriptionDetailScreen";
import { SubscriptionsScreen } from "../../features/platform/SubscriptionsScreen";
import type {
  DemoRequestItem,
  OverviewMetrics,
  PlatformHealthResponse,
  PlatformSettingsResponse,
  SubscriptionDetailResponse,
} from "../../features/platform/types";
import { ThemeProvider } from "../../theme/ThemeProvider";

vi.mock("../../features/platform/platformService", () => ({
  platformService: {
    getOverview: vi.fn(),
    listTenants: vi.fn(),
    getHealth: vi.fn(),
    listDemoRequests: vi.fn(),
    getDemoRequest: vi.fn(),
    updateDemoRequest: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    getSubscription: vi.fn(),
    changeSubscriptionPlan: vi.fn(),
    listSubscriptions: vi.fn(),
    listPlans: vi.fn(),
  },
}));

const api = vi.mocked(platformService);

function open(screenUnderTest: ReactElement, path = "/", route = "*"): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={route} element={screenUnderTest} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

async function enterCode(): Promise<void> {
  const dialog = await screen.findByRole("dialog");
  const boxes = within(dialog).getAllByRole("textbox");
  if (boxes.length === 1) {
    await userEvent.type(boxes[0] as HTMLElement, "123456");
  } else {
    for (const [index, box] of boxes.entries()) {
      await userEvent.type(box, String(index + 1));
    }
  }
  const buttons = within(dialog).getAllByRole("button");
  await userEvent.click(buttons[buttons.length - 1] as HTMLElement);
}

beforeEach(() => vi.clearAllMocks());

describe("Overview", () => {
  const month = (name: string, growth: number) => ({
    month: name,
    starter: 0,
    growth,
    scale: 0,
    lifetime: 0,
    other: 0,
    total: growth,
  });

  it("shows one lab on its real plan and no invented figure", async () => {
    api.getOverview.mockResolvedValue({
      total_labs: 1,
      active_labs: 1,
      suspended_labs: 0,
      provisioning_labs: 0,
      mrr_pkr: "5999.00",
      lifetime_revenue_pkr: "0.00",
      overdue_count: 0,
      lifetime_sold: 0,
      founding_slots_used: 0,
      founding_slots_total: 0,
      labs_growth_6months: [
        ...["Jul", "Aug", "Sep", "Oct", "Nov"].map((name) => month(name, 0)),
        month("Dec", 1),
      ],
      needs_attention: [
        {
          id: "unpaid-1",
          type: "unpaid",
          severity: "medium",
          title: "No payment recorded — Claude",
          detail: "Growth, PKR 5,999. No due date is set.",
          tenant_id: "1",
          action: "Review Lab",
        },
      ],
      access_mode_census: { full: 1, read_only: 0, grace: 0 },
      generated_at: "2026-12-26T08:00:00Z",
    } as OverviewMetrics);
    api.listTenants.mockResolvedValue({ tenants: [], next_cursor: null });

    open(<OverviewScreen />);

    expect(
      await screen.findByText("No payment recorded — Claude"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs you")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/12\.4|past cycle|\+1/);
    expect(screen.getAllByTitle(/^(Scale|Growth|Starter|Lifetime): /)).toEqual([
      screen.getByTitle("Growth: 1"),
    ]);
  });
});

describe("Health", () => {
  it("says Unknown for what is not measured and names each lab", async () => {
    const unknown = { status: "unknown", failed_count: null } as const;
    api.getHealth.mockResolvedValue({
      report_generation: {
        ...unknown,
        pending_count: null,
        avg_render_ms: null,
      },
      deliveries: { ...unknown, pending_count: null },
      webhooks: { ...unknown, pending_count: null },
      celery_queue: { ...unknown, pending_count: 3, active_workers: null },
      storage_used_pct: null,
      database: { engine: "PostgreSQL 16.4", status: "operational" },
      cache: { engine: "Redis 7.4.1", status: "operational" },
      failures: [],
      schema_sizes: [
        {
          schema_name: "tenant_claude",
          name: "Claude",
          size_formatted: "7.10 MB",
          table_count: 61,
        },
      ],
    } as PlatformHealthResponse);

    open(
      <PlatformLayout>
        <HealthScreen />
      </PlatformLayout>,
    );

    expect(await screen.findByText("Claude")).toBeInTheDocument();
    expect(screen.getByText("7.10 MB")).toBeInTheDocument();
    expect(screen.getAllByText("unknown").length).toBeGreaterThanOrEqual(3);
    expect(document.body.textContent).not.toMatch(
      /99\.4|Meta|META|WhatsApp|Systems Live|Dispatched|0 retries|Zero active/,
    );
  });
});

describe("Demo requests", () => {
  const demo = (whatsapp: string | null): DemoRequestItem => ({
    id: "demo-1",
    lab_name: "New Lab",
    contact_person: "Dr. A",
    whatsapp,
    message: "Please call",
    status: "new",
    notes: "",
    requested_at: "2026-12-26T08:00:00Z",
    converted_tenant: null,
  });

  it("lists what the server sends, with or without a number", async () => {
    api.listDemoRequests.mockResolvedValue({
      requests: [
        demo("+923001234567"),
        { ...demo(null), id: "demo-2", lab_name: "No Number Lab" },
      ],
      summary: {
        new_count: 2,
        contacted_count: 0,
        demo_done_count: 0,
        converted_count: 0,
        lost_count: 0,
        total_count: 2,
      },
    });

    open(<DemoRequestsScreen />);

    expect(await screen.findByText("New Lab")).toBeInTheDocument();
    expect(screen.getByText("No Number Lab")).toBeInTheDocument();
    expect(screen.getAllByTitle("Chat on WhatsApp")).toHaveLength(1);
  });

  it.each(["+923001234567", null])(
    "stays on a working page after saving (number: %s)",
    async (whatsapp) => {
      api.getDemoRequest.mockResolvedValue(demo(whatsapp));
      api.updateDemoRequest.mockResolvedValue({
        ...demo(whatsapp),
        status: "contacted",
      });
      open(<DemoRequestDetailScreen />, "/d/demo-1", "/d/:id");

      await userEvent.selectOptions(
        await screen.findByRole("combobox"),
        "contacted",
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Update Pipeline Status" }),
      );

      expect(
        await screen.findByText(/updated successfully/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 1, name: "New Lab" }),
      ).toBeInTheDocument();
    },
  );
});

describe("A page that crashes", () => {
  it("shows an error inside the console and recovers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    function Page(): ReactElement {
      if (broken) throw new Error("boom");
      return <p>Working page</p>;
    }
    open(
      <PlatformLayout>
        <ConsoleErrorBoundary>
          <Page />
        </ConsoleErrorBoundary>
      </PlatformLayout>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This page stopped working",
    );
    expect(screen.getByRole("link", { name: /overview/i })).toBeInTheDocument();
    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Working page")).toBeInTheDocument();
  });
});

describe("Settings", () => {
  const saved: PlatformSettingsResponse = {
    commercial_tiers: {
      starter_price: "2999.00",
      growth_price: "5999.00",
      scale_price: "9999.00",
      lifetime_single_price: "71999.00",
      lifetime_multi_price: "143999.00",
      annual_maintenance_pct: 15,
    },
    founding_offer: { enabled: true, slots_used: 0, slots_total: 10 },
    platform_toggles: { new_signups_enabled: true, maintenance_mode: false },
  };

  it("shows the five saved prices and saves one section at a time", async () => {
    api.getSettings.mockResolvedValue(saved);
    api.updateSettings.mockResolvedValue(saved);
    open(<SettingsScreen />);

    await screen.findByText("Save prices");
    expect(
      screen
        .getAllByRole("spinbutton")
        .map((field) => (field as HTMLInputElement).value),
    ).toEqual(["2999", "5999", "9999", "71999", "143999", "15"]);

    await userEvent.click(screen.getByText("Save prices"));
    await enterCode();
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenLastCalledWith(
        {
          section: "commercial_tiers",
          data: {
            starter_price: "2999",
            growth_price: "5999",
            scale_price: "9999",
            lifetime_single_price: "71999",
            lifetime_multi_price: "143999",
            annual_maintenance_pct: 15,
          },
        },
        "123456",
      ),
    );

    await userEvent.click(await screen.findByText("Save switches"));
    await enterCode();
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenLastCalledWith(
        { section: "platform_toggles", data: saved.platform_toggles },
        "123456",
      ),
    );
  });

  it("offers no new lab while new labs are switched off", async () => {
    api.listPlans.mockResolvedValue({ plans: [] });
    api.getSettings.mockResolvedValue({
      ...saved,
      platform_toggles: { new_signups_enabled: false, maintenance_mode: false },
    });
    open(<ProvisionScreen />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "New labs are switched off",
    );
    expect(screen.getByRole("button", { name: /Create Lab/ })).toBeDisabled();
  });
});

describe("Billing cycles", () => {
  const plan = (id: string, name: string, price: string) => ({
    id,
    name,
    price,
    max_branches: 1,
    max_staff: 5,
    is_active: true,
  });
  const subscription: SubscriptionDetailResponse = {
    id: "sub-1",
    tenant: { id: "t", name: "City Lab", slug: "citylab", city: "Lahore" },
    plan: { id: "starter", name: "Starter", price: "2999.00" },
    billing_cycle: "monthly",
    amount: "2999.00",
    status: "active",
    starts_at: null,
    ends_at: null,
    next_due: "2027-01-10",
    maintenance: null,
    payments: [],
    available_plans: [
      plan("starter", "Starter", "2999.00"),
      plan("multi", "Lifetime (Multi-Branch)", "143999.00"),
    ],
  };

  it("offers monthly, annual and lifetime, each with its own price", async () => {
    api.getSubscription.mockResolvedValue(subscription);
    api.changeSubscriptionPlan.mockResolvedValue({
      ok: true,
      plan_name: "Starter",
      next_due: "2027-01-10",
    });
    open(<SubscriptionDetailScreen />, "/s/sub-1", "/s/:id");

    await userEvent.click(await screen.findByRole("radio", { name: "Annual" }));
    expect(screen.getByText("PKR 29,990")).toBeInTheDocument();
    expect(
      screen.queryByText("Lifetime (Multi-Branch)"),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Change plan/ }));
    await enterCode();
    await waitFor(() =>
      expect(api.changeSubscriptionPlan).toHaveBeenCalledWith(
        "sub-1",
        "starter",
        "annual",
        "123456",
      ),
    );

    await userEvent.click(
      await screen.findByRole("radio", { name: "Lifetime" }),
    );
    expect(screen.getByText("PKR 143,999")).toBeInTheDocument();
    // The plan of the other cycle is no longer chosen.
    expect(screen.getByRole("button", { name: /Change plan/ })).toBeDisabled();
  });

  it("shows a lifetime licence as paid once", async () => {
    api.getSubscription.mockResolvedValue({
      ...subscription,
      plan: {
        id: "multi",
        name: "Lifetime (Multi-Branch)",
        price: "143999.00",
      },
      billing_cycle: "lifetime",
      amount: "143999.00",
      next_due: null,
      maintenance: {
        amount: "21599.85",
        next_due: "2027-12-26",
        overdue: false,
      },
    });
    open(<SubscriptionDetailScreen />, "/s/sub-1", "/s/:id");

    expect(await screen.findByText("None (paid once)")).toBeInTheDocument();
    expect(screen.getByText("PKR 21,599.85")).toBeInTheDocument();
    expect(screen.getByText("Next due 26 Dec 2027")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(
      /\/ month|\/ monthly|Next Payment/i,
    );
  });

  it("never offers a trial", async () => {
    api.listSubscriptions.mockResolvedValue({
      subscriptions: [],
      summary: {
        mrr: "0.00",
        overdue_count: 0,
        overdue_amount: "0.00",
        lifetime_sold_count: 0,
        lifetime_revenue: "0.00",
        founding_slots_used: 0,
        founding_slots_total: 0,
      },
    });
    open(<SubscriptionsScreen />);

    expect(
      await screen.findByRole("option", { name: "Overdue" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/trial/i)).not.toBeInTheDocument();
  });
});
