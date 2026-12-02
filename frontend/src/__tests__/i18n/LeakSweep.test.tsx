/**
 * Global leak sweep & Round 2 UI invariants (G-15, G-16, G-89, G-90).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { VeylaToggle } from "../../components/ui/VeylaToggle";
import { formatDate, humanizeDuration } from "../../lib/format";
import { ResultsToastHost } from "../../features/results/ResultsToastHost";
import { pushSuccessToast } from "../../features/results/resultsNotifications";
import { TenantSettingsScreen } from "../../features/settings/TenantSettingsScreen";
import { ConnectedServicesScreen } from "../../features/integrations/ConnectedServicesScreen";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/settings/settingsService", () => ({
  SettingsApiError: class extends Error {},
  settingsService: {
    getSettings: vi.fn().mockResolvedValue({
      brand_display_name: "Ahad Lab",
      record_retention_months: 18,
      alert_queue_threshold: true,
      alert_new_signin_places: true,
      alert_source_trouble: true,
      alert_morning_digest: true,
      alert_critical_chime: false,
      report_default_language: "en",
      report_link_validity_days: 7,
      billing_hold_on_unpaid: false,
      transfer_late_threshold_hours: 12,
    }),
    updateSettings: vi.fn().mockResolvedValue({}),
    getBranches: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../features/settings/accountService", () => ({
  AccountApiError: class extends Error {},
  accountService: {
    getTotpStatus: vi
      .fn()
      .mockResolvedValue({ enrolled: false, enrolled_at: null }),
    changePassword: vi.fn(),
    enrolTotp: vi.fn(),
    verifyTotp: vi.fn(),
    disableTotp: vi.fn(),
  },
}));

vi.mock("../../features/integrations/integrationsService", () => ({
  IntegrationsApiError: class extends Error {},
  integrationsService: {
    list: vi.fn().mockResolvedValue([]),
    catalog: vi.fn().mockResolvedValue([
      {
        provider: "email",
        name: "Email (SMTP)",
        description: "Transactional email",
        region: "Global",
        available: true,
        cost_per_unit_pkr: "0.00",
        cost_unit: "email",
        credential_fields: [
          { name: "host", label: "SMTP Host", type: "text", required: true },
        ],
      },
    ]),
    health: vi
      .fn()
      .mockResolvedValue({ state: "none", total: 0, off: 0, limited: 0 }),
    connect: vi.fn(),
    setStatus: vi.fn(),
    test: vi.fn(),
  },
}));

const FORBIDDEN_PATTERNS = [
  /\{\{[^}]+\}\}/,
  /\baccount\.(password_title|current_password|new_password|confirm_password|update_password)\b/,
  /\bintegrations\.pill_none\b/,
  /422\s+rule_overlap/,
  /\bRR-3\b/,
  /\beffective_to\b/,
];

function assertNoLeaks(container: HTMLElement): void {
  const text = container.textContent ?? "";
  for (const rx of FORBIDDEN_PATTERNS) {
    expect(text).not.toMatch(rx);
  }
}

describe("Round 2 Global Invariants (G-15, G-16, G-89, G-90)", () => {
  beforeEach(() => {
    useAuthStore.getState().setSession("tok", {
      id: "u1",
      email: "owner@verify.localhost",
      name: "Verification Owner",
      role: "owner",
      branch_ids: [],
    });
  });

  it("formats dates in PKT DD MMM YYYY and humanises durations (G-89, G-05)", () => {
    expect(formatDate("2026-12-02")).toBe("02 Dec 2026");
    expect(humanizeDuration(40)).toBe("40s");
    expect(humanizeDuration(6900)).toBe("1h 55m");
    expect(humanizeDuration(83229)).toBe("23h 07m");
  });

  it("VeylaToggle renders accessible switch with distinct ON/OFF classes (G-16)", () => {
    const { rerender } = render(
      <VeylaToggle checked={false} label="Alerts" onChange={() => {}} />,
    );
    const sw = screen.getByRole("switch", { name: "Alerts" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(sw.className).toMatch(/toggleOff/);

    rerender(<VeylaToggle checked={true} label="Alerts" onChange={() => {}} />);
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(sw.className).toMatch(/toggleOn/);
  });

  it("ResultsToastHost renders bottom-centre toast region (G-90)", async () => {
    render(<ResultsToastHost />);
    act(() => {
      pushSuccessToast("Saved successfully");
    });
    const toast = await screen.findByText("Saved successfully");
    expect(toast).toBeInTheDocument();
  });

  it.each(["en", "ur"] as const)(
    "Settings and Connected Services have zero template/i18n/error-code leaks in %s (G-15)",
    async (lang) => {
      await i18n.changeLanguage(lang);
      const { container, unmount } = render(
        <MemoryRouter initialEntries={["/settings/tenant?tab=workspace"]}>
          <TenantSettingsScreen />
        </MemoryRouter>,
      );
      await waitFor(() => {
        expect(container.textContent?.length).toBeGreaterThan(20);
      });
      assertNoLeaks(container);
      unmount();

      const svc = render(
        <MemoryRouter initialEntries={["/settings/integrations?tab=add"]}>
          <ConnectedServicesScreen />
        </MemoryRouter>,
      );
      await waitFor(() => {
        expect(svc.container.textContent?.length).toBeGreaterThan(40);
      });
      assertNoLeaks(svc.container);
      svc.unmount();
    },
  );
});
