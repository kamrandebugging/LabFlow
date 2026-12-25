import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { useAuthStore } from "../../features/auth/authStore";
import { ExceptionsScreen } from "../../features/reports/ExceptionsScreen";
import {
  refreshExceptions,
  resetExceptionsFeed,
} from "../../features/reports/exceptionsFeed";
import { inTriageOrder } from "../../features/reports/exceptionModel";
import { reportsService } from "../../features/reports/reportsService";
import type {
  ExceptionItem,
  ExceptionKind,
  ExceptionsResponse,
} from "../../features/reports/types";
import { ResultsNotificationBell } from "../../features/results/ResultsNotificationBell";
import {
  resetResultsNotifications,
  syncNotifications,
} from "../../features/results/resultsNotifications";

vi.mock("../../features/reports/reportsService", () => ({
  reportsService: { getExceptions: vi.fn() },
}));

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 3600_000).toISOString();

function item(
  id: string,
  kind: ExceptionKind,
  hours: number,
  details: Record<string, unknown> = {},
): ExceptionItem {
  return {
    id,
    kind,
    title: `${kind} ${id}`,
    severity: "warning",
    reference_id: `ref-${id}`,
    reference_code: `ACC-${id}`,
    patient_name: kind === "integration_off" ? null : `Patient ${id}`,
    branch_name: "Main",
    created_at: hoursAgo(hours),
    details,
  };
}

function response(results: ExceptionItem[]): ExceptionsResponse {
  const of = (kind: ExceptionKind): number =>
    results.filter((row) => row.kind === kind).length;
  return {
    results,
    counts: {
      total: results.length,
      critical_unacknowledged: of("critical_unacknowledged"),
      failed_generation: of("failed_generation"),
      failed_delivery: of("failed_delivery"),
      late_transfer: of("late_transfer"),
      stuck_sample: of("stuck_sample"),
      integration_off: of("integration_off"),
    },
  };
}

const MIXED = response([
  item("s", "stuck_sample", 30, { sample_status: "in_process" }),
  item("c1", "critical_unacknowledged", 1, {
    result_id: "r1",
    test_name: "Potassium",
    value: "6.9",
    unit: "mmol/L",
  }),
  item("c2", "critical_unacknowledged", 5, { result_id: "r2" }),
  item("t", "late_transfer", 3, { from_branch: "Gulberg", to_branch: "DHA" }),
  item("d", "failed_delivery", 2, { channel: "whatsapp" }),
  item("off", "integration_off", 1),
]);

const get = vi.mocked(reportsService.getExceptions);

function show(): void {
  render(
    <MemoryRouter initialEntries={["/exceptions"]}>
      <ResultsNotificationBell />
      <ExceptionsScreen />
    </MemoryRouter>,
  );
}

function signIn(role: "owner" | "reception"): void {
  useAuthStore.getState().setSession("token", {
    id: role,
    email: `${role}@lab.pk`,
    role,
    branch_ids: ["b1"],
    totp_enabled: true,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  resetExceptionsFeed();
  resetResultsNotifications();
  signIn("reception");
  await i18n.changeLanguage("en");
});

describe("exceptions feed", () => {
  it("orders by severity, then the longest wait", () => {
    expect(inTriageOrder(MIXED.results).map((row) => row.id)).toEqual([
      "c2",
      "c1",
      "d",
      "t",
      "s",
      "off",
    ]);
  });

  it("shares a running request and drops an answer for the last user", async () => {
    let answer: (value: ExceptionsResponse) => void = () => undefined;
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const first = refreshExceptions();
    expect(refreshExceptions()).toBe(first);
    expect(get).toHaveBeenCalledTimes(1);

    resetExceptionsFeed();
    answer(MIXED);
    await first;
    render(
      <MemoryRouter>
        <ResultsNotificationBell />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("button", { name: "Open notifications" }),
    ).toBeInTheDocument();
  });
});

describe("page and bell together", () => {
  it("show the same total, and the tabs add up to it", async () => {
    get.mockResolvedValue(MIXED);
    show();
    expect(
      await screen.findByRole("tab", { name: "All 6" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Open notifications, 6 open exceptions",
      }),
    ).toBeInTheDocument();
    const counts = screen
      .getAllByRole("tab")
      .slice(1)
      .map((tab) => Number(/\d+$/.exec(tab.textContent ?? "")?.[0]));
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(6);
  });

  it("lists the five worst in the bell, with the page's own links", async () => {
    const user = userEvent.setup();
    get.mockResolvedValue(MIXED);
    show();
    await screen.findByRole("tablist");
    const button = screen.getByRole("button", { name: /Open notifications/ });
    await user.click(button);
    const panel = screen.getByRole("dialog", { name: "Notifications" });
    expect(panel).toHaveFocus();
    const hrefs = within(panel)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/results/r2",
      "/results/r1",
      "/reports/ref-d",
      "/samples/ref-t",
      "/samples/ref-s",
      "/exceptions",
    ]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("keeps desk alerts out of the number and drops a repeated result", async () => {
    const user = userEvent.setup();
    get.mockResolvedValue(MIXED);
    const alert = { kind: "critical" as const, title: "K", detail: "x", at: 1 };
    syncNotifications([
      { ...alert, id: "critical:r1", href: "/results/r1" },
      { ...alert, id: "critical:r9", href: "/results/r9" },
    ]);
    show();
    await user.click(
      await screen.findByRole("button", { name: /6 open exceptions/ }),
    );
    const desk = screen.getByRole("region", { name: "New on this desk" });
    expect(within(desk).getAllByRole("link")).toHaveLength(1);
  });

  it("offers retry on failure, in both places, then recovers", async () => {
    const user = userEvent.setup();
    get.mockRejectedValueOnce(new Error("down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Exceptions could not be loaded",
    );
    get.mockResolvedValue(MIXED);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("tablist")).toBeInTheDocument();
  });

  it("keeps the list when a refresh fails and says so", async () => {
    const user = userEvent.setup();
    get.mockResolvedValueOnce(MIXED);
    show();
    await screen.findByRole("tablist");
    get.mockRejectedValueOnce(new Error("down"));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "All 6" })).toBeInTheDocument();
  });

  it("sends only the owner to the services screen", async () => {
    get.mockResolvedValue(MIXED);
    show();
    const row = await screen.findByTestId("exception-row-integration_off");
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(row).toHaveTextContent("Ask the owner");
    signIn("owner");
    await waitFor(() =>
      expect(within(row).getByRole("link")).toHaveAttribute(
        "href",
        "/settings/integrations",
      ),
    );
  });
});
