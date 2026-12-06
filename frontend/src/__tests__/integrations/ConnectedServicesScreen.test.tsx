import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { ConnectedServicesScreen } from "../../features/integrations/ConnectedServicesScreen";
import { integrationsService } from "../../features/integrations/integrationsService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/integrations/integrationsService", async () => {
  const actual = await vi.importActual(
    "../../features/integrations/integrationsService",
  );
  return {
    ...actual,
    integrationsService: {
      list: vi.fn(),
      catalog: vi.fn(),
      health: vi.fn(),
      connect: vi.fn(),
      setStatus: vi.fn(),
      test: vi.fn(),
    },
  };
});

const CATALOG = [
  {
    service_key: "email",
    available: true,
    region: "Global",
    cost_per_unit_pkr: "0.00",
    cost_unit: "message",
    credential_fields: [
      { name: "host", required: true, secret: false },
      { name: "port", required: true, secret: false },
      { name: "username", required: true, secret: false },
      { name: "password", required: true, secret: true },
    ],
    gated_by_status: true,
    is_connected: true,
    status: "on",
  },
  {
    service_key: "n8n",
    available: true,
    region: "Global",
    cost_per_unit_pkr: "0.00",
    cost_unit: "call",
    credential_fields: [
      { name: "webhook_url", required: true, secret: false },
      { name: "secret", required: true, secret: true },
    ],
    gated_by_status: true,
    is_connected: false,
    status: null,
  },
  {
    service_key: "whatsapp",
    available: false,
    region: "Global",
    cost_per_unit_pkr: null,
    cost_unit: "message",
    credential_fields: [],
    gated_by_status: false,
    is_connected: false,
    status: null,
  },
];

const CONNECTED = [
  {
    service_key: "email",
    status: "on" as const,
    region: "Global",
    cost_per_unit_pkr: "0.00",
    cost_unit: "message",
    credentials_configured: true,
    credentials_masked: "4321",
    last_health_check_at: "2026-12-01T10:00:00Z",
    last_latency_ms: 145,
    calls_today: 12,
    cost_today: "0.00",
    median_latency_ms: 145,
    uptime: null,
  },
];

function renderScreen(entry = "/settings/integrations"): void {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ConnectedServicesScreen />
    </MemoryRouter>,
  );
}

describe("ConnectedServicesScreen (locked Veyla Sources design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u0",
      email: "owner@lab.pk",
      name: "Lab Owner",
      role: "owner",
      branch_ids: ["b1"],
    });

    vi.mocked(integrationsService.list).mockResolvedValue(CONNECTED);
    vi.mocked(integrationsService.catalog).mockResolvedValue(CATALOG);
    vi.mocked(integrationsService.health).mockResolvedValue({
      state: "on",
      connected: 1,
      troubled: [],
    });
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders KPIs, connected row with uptime —, and flips status with Undo toast", async () => {
    vi.mocked(integrationsService.setStatus)
      .mockResolvedValueOnce({ ...CONNECTED[0]!, status: "limited" })
      .mockResolvedValueOnce({ ...CONNECTED[0]!, status: "on" });

    renderScreen();

    expect((await screen.findAllByText("Email (SMTP)")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("Calls today")).toBeInTheDocument();
    expect(screen.getByText("Cost today")).toBeInTheDocument();
    expect(screen.getByText("Slowest")).toBeInTheDocument();
    expect(screen.getByText("145ms")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    const limitedBtns = screen.getAllByRole("button", { name: "Limited" });
    fireEvent.click(limitedBtns[limitedBtns.length - 1]!);

    await waitFor(() => {
      expect(integrationsService.setStatus).toHaveBeenCalledWith(
        "email",
        "limited",
      );
    });

    const undoBtn = await screen.findByRole("button", { name: "Undo" });
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(integrationsService.setStatus).toHaveBeenCalledWith("email", "on");
    });
  });

  it("disables status controls for non-owner", async () => {
    useAuthStore.getState().setSession("token", {
      id: "m1",
      email: "manager@lab.pk",
      name: "Manager",
      role: "manager",
      branch_ids: ["b1"],
    });

    renderScreen();
    await screen.findAllByText("Email (SMTP)");
    const limitedBtns = screen.getAllByRole("button", { name: "Limited" });
    expect(limitedBtns[limitedBtns.length - 1]).toBeDisabled();
  });

  it("renders Add a source with Coming soon disabled and Connect wizard dry_run -> save", async () => {
    vi.mocked(integrationsService.connect)
      .mockResolvedValueOnce({
        test: { ok: true, latency_ms: 88 },
      })
      .mockResolvedValueOnce({
        integration: {
          ...CONNECTED[0]!,
          service_key: "n8n",
          status: "off",
        },
        test: { ok: true, latency_ms: 88 },
      });

    renderScreen("/settings/integrations?tab=add");

    expect(
      await screen.findByText("WhatsApp Business Cloud"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Coming soon").length).toBeGreaterThanOrEqual(1);

    const n8nCard = screen.getByText("n8n Automations").closest("article")!;
    const n8nBtn = n8nCard.querySelector("button")!;
    fireEvent.click(n8nBtn);

    const testBtn = screen.getByRole("button", { name: "Test connection" });
    const saveBtn = screen.getByRole("button", { name: "Save & connect" });
    expect(testBtn).toBeDisabled();
    expect(saveBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Webhook URL/i), {
      target: { value: "https://n8n.example.pk/hook" },
    });
    fireEvent.change(screen.getByLabelText(/Signing secret/i), {
      target: { value: "supersecret123" },
    });

    expect(testBtn).not.toBeDisabled();
    fireEvent.click(testBtn);

    await waitFor(() => {
      expect(integrationsService.connect).toHaveBeenCalledWith(
        "n8n",
        {
          webhook_url: "https://n8n.example.pk/hook",
          secret: "supersecret123",
        },
        true,
      );
    });

    await waitFor(() => {
      expect(saveBtn).not.toBeDisabled();
    });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(integrationsService.connect).toHaveBeenCalledWith(
        "n8n",
        {
          webhook_url: "https://n8n.example.pk/hook",
          secret: "supersecret123",
        },
        false,
      );
    });
  });

  it("renders honest empty state when nothing is connected", async () => {
    vi.mocked(integrationsService.list).mockResolvedValue([]);
    renderScreen();
    expect(
      await screen.findByText("No connected services"),
    ).toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    renderScreen();
    expect(
      await screen.findByRole("heading", { name: "منسلک سروسز" }),
    ).toBeInTheDocument();
  });
});
