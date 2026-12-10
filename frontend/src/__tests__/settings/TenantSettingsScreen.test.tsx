import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { THEME_STORAGE_KEY } from "../../theme/themeContext";
import { TenantSettingsScreen } from "../../features/settings/TenantSettingsScreen";
import { settingsService } from "../../features/settings/settingsService";
import { accountService } from "../../features/settings/accountService";
import { integrationsService } from "../../features/integrations/integrationsService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/settings/settingsService", async () => {
  const actual = await vi.importActual(
    "../../features/settings/settingsService",
  );
  return {
    ...actual,
    settingsService: {
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
      requestExport: vi.fn(),
      getExportStatus: vi.fn(),
    },
  };
});

vi.mock("../../features/settings/accountService", async () => {
  const actual = await vi.importActual(
    "../../features/settings/accountService",
  );
  return {
    ...actual,
    accountService: {
      changePassword: vi.fn(),
      startTotpEnroll: vi.fn(),
      confirmTotpEnroll: vi.fn(),
      disableTotp: vi.fn(),
    },
  };
});

vi.mock("../../features/integrations/integrationsService", () => ({
  integrationsService: {
    health: vi.fn(),
  },
}));

const BASE_SETTINGS = {
  brand_display_name: { value: "City Diagnostic Lab" },
  brand_accent_colour: { value: "#005C55" },
  brand_logo_url: { value: "" },
  billing_hold_enabled: { value: false },
  report_default_language: { value: "en" },
  report_link_validity_days: { value: 7 },
  transfer_late_after_hours: { value: 24 },
  record_retention_months: { value: 18 },
  alert_queue_threshold: { value: true },
  alert_new_signin_places: { value: true },
  alert_source_trouble: { value: true },
  alert_morning_digest: { value: true },
  alert_critical_chime: { value: false },
};

function renderSettings(initialEntry = "/settings/tenant"): void {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <TenantSettingsScreen />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("TenantSettingsScreen (locked 6-tab Veyla design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    delete document.documentElement.dataset.density;
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@citylab.pk",
      name: "Dr. Ali Raza",
      role: "owner",
      branch_ids: ["b1"],
      must_change_password: false,
      totp_enabled: false,
    });

    vi.mocked(settingsService.getSettings).mockResolvedValue(
      BASE_SETTINGS as never,
    );
    vi.mocked(settingsService.updateSettings).mockResolvedValue(
      BASE_SETTINGS as never,
    );
    vi.mocked(integrationsService.health).mockResolvedValue({
      state: "none",
      connected: 0,
      troubled: [],
    });
  });

  afterEach(() => {
    delete document.documentElement.dataset.density;
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders all 6 locked tabs and Profile tab defaults", async () => {
    renderSettings();

    expect(
      await screen.findByText(/Your account and the City Diagnostic Lab/i),
    ).toBeInTheDocument();

    for (const label of [
      "Profile",
      "Workspace",
      "Alerts",
      "Appearance",
      "Data",
      "Security",
    ]) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }

    expect(screen.getByText("OP")).toBeInTheDocument();
    expect(screen.getByText(/signs in with a password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();
  });

  it("switches to Workspace, shows Pakistan + disabled auto-assign, and saves", async () => {
    renderSettings("/settings/tenant?tab=workspace");

    const nameInput = await screen.findByLabelText("Workspace name");
    // The field renders before the settings query resolves; wait for the
    // loaded value instead of racing it (flaked on main CI, 11 Dec 2026).
    await waitFor(() => expect(nameInput).toHaveValue("City Diagnostic Lab"));
    expect(screen.getByText("Pakistan")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: /Hand out results automatically/i }),
    ).toBeDisabled();

    fireEvent.change(nameInput, { target: { value: "City Lab Updated" } });
    fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));

    await waitFor(() => {
      expect(settingsService.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ brand_display_name: "City Lab Updated" }),
      );
    });
  });

  it("flips an Alert toggle and persists immediately", async () => {
    renderSettings("/settings/tenant?tab=alerts");

    const chimeToggle = await screen.findByRole("switch", {
      name: /Sound for escalations/i,
    });
    expect(chimeToggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(chimeToggle);

    await waitFor(() => {
      expect(settingsService.updateSettings).toHaveBeenCalledWith({
        alert_critical_chime: "true",
      });
    });
  });

  it("switches theme and compact density on Appearance tab", async () => {
    renderSettings("/settings/tenant?tab=appearance");

    const darkBtn = await screen.findByRole("radio", { name: "Dark" });
    fireEvent.click(darkBtn);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    const compactToggle = screen.getByRole("switch", {
      name: /Compact tables/i,
    });
    fireEvent.click(compactToggle);
    expect(document.documentElement.dataset.density).toBe("compact");
  });

  it("triggers data export on Data tab", async () => {
    vi.mocked(settingsService.requestExport).mockResolvedValue({
      export_id: "exp-1",
      status: "processing",
    });
    vi.mocked(settingsService.getExportStatus).mockResolvedValue({
      id: "exp-1",
      status: "ready",
      requested_at: "2026-12-01T10:00:00Z",
      completed_at: "2026-12-01T10:00:05Z",
      download_url: "/downloads/exp-1.zip",
    });

    renderSettings("/settings/tenant?tab=data");

    const exportBtn = await screen.findByRole("button", { name: "Export" });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(settingsService.requestExport).toHaveBeenCalledTimes(1);
    });
  });

  it("fixes D1 (real posture count) and D2 (single temp-password banner) on Security tab", async () => {
    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@citylab.pk",
      name: "Dr. Ali Raza",
      role: "owner",
      branch_ids: ["b1"],
      must_change_password: true,
      totp_enabled: true,
    });
    vi.mocked(accountService.startTotpEnroll).mockResolvedValue({
      secret: "ABCDEF",
      otpauth_uri: "otpauth://totp/LabFlow",
    } as never);

    renderSettings("/settings/tenant?tab=security");

    // D1: real posture count, never {{done}}
    expect(
      await screen.findByText("1 / 2 security checks complete"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\{\{done\}\}/)).not.toBeInTheDocument();

    // D2: ONE temp-password banner only
    expect(screen.getAllByTestId("temp-password-banner")).toHaveLength(1);
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    renderSettings("/settings/tenant?tab=profile");

    expect(
      await screen.findByRole("heading", { name: "ترتیبات" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "سیکیورٹی" })).toBeInTheDocument();
  });
});
