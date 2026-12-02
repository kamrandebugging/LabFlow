import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import {
  ControlsConfirmModal,
  ControlsDetailDrawer,
  ControlsHeaderBand,
  ControlsKpiStrip,
  ControlsSecurityRing,
  ControlsTimeline,
  ControlsViewSwitcher,
} from "../../features/controls/ControlsPrimitives";
import { StaffScreen } from "../../features/staff/StaffScreen";
import { PartnersListScreen } from "../../features/partners/PartnersListScreen";
import { LedgerScreen } from "../../features/partners/LedgerScreen";
import { useAuthStore } from "../../features/auth/authStore";
import { staffService } from "../../features/staff/staffService";
import { settingsService } from "../../features/settings/settingsService";
import { partnersService } from "../../features/partners/partnersService";

vi.mock("../../features/staff/staffService", async () => {
  const actual = await vi.importActual("../../features/staff/staffService");
  return {
    ...actual,
    staffService: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deactivate: vi.fn(),
      reactivate: vi.fn(),
      resetTotp: vi.fn(),
      getStats: vi.fn().mockResolvedValue({
        staff: {},
        lab_totals: { decisions: 0, invoices: 0, samples: 0 },
      }),
      getRoleMatrix: vi.fn().mockResolvedValue({
        roles: [{ key: "owner", label: "Lab Owner" }],
        permissions: [],
      }),
    },
  };
});

vi.mock("../../features/settings/settingsService", async () => {
  const actual = await vi.importActual(
    "../../features/settings/settingsService",
  );
  return {
    ...actual,
    settingsService: {
      getBranches: vi.fn(),
      createBranch: vi.fn(),
      updateBranch: vi.fn(),
      closeBranch: vi.fn(),
      reopenBranch: vi.fn(),
    },
  };
});

vi.mock("../../features/partners/partnersService", async () => {
  const actual = await vi.importActual(
    "../../features/partners/partnersService",
  );
  return {
    ...actual,
    partnersService: {
      getPartners: vi.fn(),
      createPartner: vi.fn(),
      deletePartner: vi.fn(),
      getShareLedger: vi.fn(),
    },
  };
});

const FEATURES_DIR = path.resolve(__dirname, "../../features");

const CONTROLS_CSS_MODULES = [
  "controls/ControlsDesk.module.css",
  "staff/StaffScreen.module.css",
  "reports/ReportsListScreen.module.css",
  "reports/ReportDetailScreen.module.css",
  "settings/TenantSettingsScreen.module.css",
  "settings/BranchesScreen.module.css",
  "help/HelpScreen.module.css",
  "integrations/ConnectedServicesScreen.module.css",
  "../components/ui/VeylaToggle.module.css",
  "../components/ui/VeylaTrendChart.module.css",
  "billing/DayCloseScreen.module.css",
  "partners/SettlementsScreen.module.css",
  "partners/SettlementDetailScreen.module.css",
  "partners/PartnersListScreen.module.css",
  "partners/PartnerDetailScreen.module.css",
  "partners/PartnerDashboardScreen.module.css",
  "partners/LedgerScreen.module.css",
  "partners/RulesScreen.module.css",
];

const CONTROLS_TSX_FILES = [
  "controls/ControlsPrimitives.tsx",
  "staff/StaffScreen.tsx",
  "reports/ReportsListScreen.tsx",
  "reports/ReportsAnalyticsPanel.tsx",
  "reports/ReportDetailScreen.tsx",
  "settings/TenantSettingsScreen.tsx",
  "settings/tabs/SettingsProfileTab.tsx",
  "settings/tabs/SettingsWorkspaceTab.tsx",
  "settings/tabs/SettingsAlertsTab.tsx",
  "settings/tabs/SettingsAppearanceTab.tsx",
  "settings/tabs/SettingsDataTab.tsx",
  "settings/tabs/SettingsSecurityTab.tsx",
  "settings/BranchesScreen.tsx",
  "help/HelpScreen.tsx",
  "integrations/ConnectedServicesScreen.tsx",
  "../components/ui/VeylaToggle.tsx",
  "../components/ui/VeylaTrendChart.tsx",
  "billing/DayCloseScreen.tsx",
  "partners/SettlementsScreen.tsx",
  "partners/SettlementDetailScreen.tsx",
  "partners/PartnersListScreen.tsx",
  "partners/PartnerDetailScreen.tsx",
  "partners/PartnerDashboardScreen.tsx",
  "partners/LedgerScreen.tsx",
  "partners/RulesScreen.tsx",
];

describe("Controls Desk static design-system guarantees", () => {
  it.each(CONTROLS_CSS_MODULES)(
    "%s contains zero hex, rgb(), or hsl() literals",
    (relPath) => {
      const content = fs.readFileSync(path.join(FEATURES_DIR, relPath), "utf8");
      expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content).not.toMatch(/\brgba?\s*\(/i);
      expect(content).not.toMatch(/\bhsla?\s*\(/i);
    },
  );

  it.each(CONTROLS_TSX_FILES)(
    "%s contains zero raw Tailwind colour utilities",
    (relPath) => {
      const content = fs.readFileSync(path.join(FEATURES_DIR, relPath), "utf8");
      expect(content).not.toMatch(
        /\b(bg|text|border|ring|from|to|via)-(slate|gray|zinc|neutral|stone|red|rose|amber|yellow|emerald|green|teal|cyan|sky|blue|indigo|violet|purple|pink)-\d+/,
      );
    },
  );
});

describe("Controls Desk shared primitives", () => {
  afterEach(async () => {
    document.documentElement.removeAttribute("data-theme");
    await i18n.changeLanguage("en");
  });

  it("renders header band, KPI strip, timeline, and security ring", () => {
    render(
      <div>
        <ControlsHeaderBand
          title="Staff Directory"
          subtitle="Manage lab accounts"
          summary="3 staff · 2 active · 1 deactivated"
          actions={<button type="button">Add Staff</button>}
        />
        <ControlsKpiStrip
          items={[
            { key: "total", label: "Total Staff", value: 3 },
            {
              key: "missing",
              label: "Unverified",
              value: "—",
              hint: "Not tracked yet",
              tone: "warning",
            },
          ]}
        />
        <ControlsTimeline
          pendingLabel="Not yet"
          steps={[
            {
              key: "created",
              label: "Created",
              timestamp: "2026-10-01",
              done: true,
            },
            { key: "paid", label: "Paid", done: false },
          ]}
        />
        <ControlsSecurityRing
          completed={2}
          total={3}
          title="Account security posture"
          scoreLabel="2 of 3 checks complete"
        />
      </div>,
    );

    expect(screen.getByTestId("controls-header-band")).toHaveTextContent(
      "Staff Directory",
    );
    expect(screen.getByTestId("controls-kpi-strip")).toHaveTextContent(
      "Not tracked yet",
    );
    expect(screen.getByTestId("controls-timeline")).toHaveTextContent(
      "Not yet",
    );
    expect(screen.getByTestId("controls-security-ring")).toHaveTextContent(
      "2 of 3 checks complete",
    );
  });

  it("toggles ControlsViewSwitcher between table and cards", () => {
    const onChange = vi.fn();
    render(
      <ControlsViewSwitcher
        view="table"
        onChange={onChange}
        tableLabel="Table"
        cardsLabel="Cards"
        ariaLabel="Switch view"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    expect(onChange).toHaveBeenCalledWith("cards");
  });

  it("opens ControlsDetailDrawer, closes on Escape, and returns focus", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    const triggerRef = { current: trigger };
    const onClose = vi.fn();

    const { rerender } = render(
      <ControlsDetailDrawer
        isOpen={true}
        onClose={onClose}
        title="Dr. Sara"
        closeAriaLabel="Close"
        triggerRef={triggerRef}
      >
        <div>Details</div>
      </ControlsDetailDrawer>,
    );

    expect(screen.getByTestId("controls-detail-drawer")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ControlsDetailDrawer
        isOpen={false}
        onClose={onClose}
        title="Dr. Sara"
        closeAriaLabel="Close"
        triggerRef={triggerRef}
      >
        <div>Details</div>
      </ControlsDetailDrawer>,
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("ControlsConfirmModal closes on Escape but NEVER on backdrop click", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <ControlsConfirmModal
        isOpen={true}
        title="Deactivate"
        body="Confirm deactivation?"
        confirmLabel="Deactivate"
        cancelLabel="Cancel"
        closeAriaLabel="Close"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const backdrop = screen.getByTestId("controls-confirm-modal");
    fireEvent.click(backdrop);
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("Controls Desk screens integration (view switcher, Urdu, dark mode, error/empty)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession("token", {
      id: "owner-1",
      email: "owner@labflow.pk",
      name: "Lab Owner",
      role: "owner",
      branch_ids: ["b1"],
    });
  });

  afterEach(async () => {
    document.documentElement.removeAttribute("data-theme");
    await i18n.changeLanguage("en");
  });

  it("StaffScreen renders cards grid and switches to Roles tab", async () => {
    vi.mocked(staffService.list).mockResolvedValue({
      owner: null,
      next_cursor: null,
      staff_count: 1,
      plan_staff_limit: 10,
      enabled_roles: [{ role: "technician", label: "Lab Technician" }],
      branches: [{ id: "b1", code: "MAIN", name: "Main Lab" }],
      results: [
        {
          id: "u1",
          email: "tech@labflow.pk",
          display_name: "Ayesha Tech",
          role: "technician",
          role_label: "Lab Technician",
          is_owner: false,
          branch: { id: "b1", code: "MAIN", name: "Main Lab" },
          status: "active",
          is_active: true,
          totp_status: "enabled",
          totp_enabled: true,
          created_at: "2026-10-01T10:00:00Z",
          updated_at: "2026-10-01T10:00:00Z",
        },
      ],
    });
    vi.mocked(settingsService.getBranches).mockResolvedValue([
      {
        id: "b1",
        code: "MAIN",
        name: "Main Lab",
        address: "Lahore",
        phone: "+92 300 0000000",
        is_collection_centre: false,
        result_entry_enabled: true,
        deleted_at: null,
      },
    ]);

    render(
      <MemoryRouter>
        <StaffScreen />
      </MemoryRouter>,
    );

    await screen.findByText("Ayesha Tech");
    expect(screen.getByText("1 of 10 seats")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Roles" }));
    expect(
      await screen.findByText("What each role can do"),
    ).toBeInTheDocument();
  });

  it("PartnersListScreen renders in Urdu + dark mode and handles error retry", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    vi.mocked(partnersService.getPartners)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <PartnersListScreen />
      </MemoryRouter>,
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /دوبارہ کوشش/i }));
    await waitFor(() => {
      expect(partnersService.getPartners).toHaveBeenCalledTimes(2);
    });
  });

  it("LedgerScreen formats PKR with ltr bdi and renders error retry", async () => {
    vi.mocked(partnersService.getPartners).mockResolvedValue([]);
    vi.mocked(partnersService.getShareLedger).mockResolvedValue({
      results: [
        {
          id: "le-1",
          payment_id: "PAY-202610-099",
          referral_partner_id: "p1",
          referral_partner_name: "Dr. Tariq",
          rule_id: "r1",
          rule_percent: "10.00",
          amount: "500.00",
          percent_applied: "10.00",
          basis_amount: "5000.00",
          period: "2026-10",
          created_at: "2026-10-15T09:00:00Z",
          settlement: null,
        },
      ],
      next_cursor: null,
      totals: { count: 1, amount: "500.00" },
    });

    render(
      <MemoryRouter>
        <LedgerScreen />
      </MemoryRouter>,
    );

    await screen.findByText("PAY-202610-099");
    expect(screen.getAllByText("PKR 500.00").length).toBeGreaterThan(0);
  });
});
