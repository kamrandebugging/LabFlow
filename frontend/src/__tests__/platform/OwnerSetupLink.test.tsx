import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { LabDetailScreen } from "../../features/platform/LabDetailScreen";
import { platformService } from "../../features/platform/platformService";
import type { TenantDetail } from "../../features/platform/types";

vi.mock("../../features/platform/platformService", () => ({
  platformService: { getTenant: vi.fn(), sendOwnerSetupLink: vi.fn() },
}));

const tenant = {
  id: "tenant-1",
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
  staff_count: 2,
  schema_size_bytes: 1024,
  migration_state: {
    schema_exists: true,
    applied_migrations: 1,
    pending_migrations: 0,
    in_sync: true,
    latest_applied: null,
  },
  provisioning: {
    current_step: null,
    completed_steps: [],
    failed_step: null,
    error: null,
    owner_email: "owner@citylab.pk",
    last_action: null,
    last_action_at: null,
  },
} as TenantDetail;

const send = async (): Promise<void> => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/platform/tenants/tenant-1"]}>
        <Routes>
          <Route path="/platform/tenants/:id" element={<LabDetailScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Email set-up link" }),
  );
  await user.type(screen.getByLabelText("Security code"), "123456");
  await user.click(screen.getByRole("button", { name: "Send Link" }));
};

describe("Owner set-up link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(platformService.getTenant).mockResolvedValue(tenant);
  });

  it("says the link was emailed and never mentions a temporary password", async () => {
    vi.mocked(platformService.sendOwnerSetupLink).mockResolvedValue({
      expires_at: "2026-11-02T00:00:00Z",
      email_sent: true,
    });

    await send();

    expect(
      await screen.findByText(/Set-up link emailed to the Owner/),
    ).toBeInTheDocument();
    expect(platformService.sendOwnerSetupLink).toHaveBeenCalledWith(
      "tenant-1",
      "123456",
    );
    expect(screen.queryByText(/temporary|temp password/i)).toBeNull();
  });

  it("tells the operator when the email did not go out", async () => {
    vi.mocked(platformService.sendOwnerSetupLink).mockResolvedValue({
      expires_at: "2026-11-02T00:00:00Z",
      email_sent: false,
    });

    await send();

    expect(
      await screen.findByText(/email could not be sent/),
    ).toBeInTheDocument();
  });
});
