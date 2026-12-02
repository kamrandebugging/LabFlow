import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { StaffScreen } from "../../features/staff/StaffScreen";
import { staffService } from "../../features/staff/staffService";
import { useAuthStore } from "../../features/auth/authStore";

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
      resetPassword: vi.fn(),
      resetTotp: vi.fn(),
      getStats: vi.fn(),
      getRoleMatrix: vi.fn(),
    },
  };
});

const STAFF_LIST = {
  owner: {
    id: "u0",
    email: "owner@lab.pk",
    display_name: "Kamran Owner",
    role: "owner" as const,
    role_label: "Lab Owner",
    is_owner: true,
    branch: null,
    status: "active" as const,
    is_active: true,
    totp_status: "enabled" as const,
    totp_enabled: true,
    created_at: "2026-10-01T10:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
  },
  results: [
    {
      id: "u1",
      email: "sara@lab.pk",
      display_name: "Dr. Sara Path",
      role: "pathologist" as const,
      role_label: "Pathologist",
      is_owner: false,
      branch: null,
      status: "active" as const,
      is_active: true,
      totp_status: "enabled" as const,
      totp_enabled: true,
      created_at: "2026-10-02T10:00:00Z",
      updated_at: "2026-10-02T10:00:00Z",
    },
    {
      id: "u2",
      email: "bilal@lab.pk",
      display_name: "Bilal Tech",
      role: "technician" as const,
      role_label: "Lab Technician",
      is_owner: false,
      branch: { id: "b1", code: "LHQ", name: "Gulberg Main" },
      status: "active" as const,
      is_active: true,
      totp_status: "disabled" as const,
      totp_enabled: false,
      created_at: "2026-10-03T10:00:00Z",
      updated_at: "2026-10-03T10:00:00Z",
    },
  ],
  next_cursor: null,
  staff_count: 3,
  plan_staff_limit: 5,
  enabled_roles: [
    { role: "manager" as const, label: "Branch Manager" },
    { role: "reception" as const, label: "Receptionist" },
    { role: "technician" as const, label: "Lab Technician" },
    { role: "pathologist" as const, label: "Pathologist" },
  ],
  branches: [{ id: "b1", code: "LHQ", name: "Gulberg Main" }],
};

function renderStaff(entry = "/settings/staff"): void {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <StaffScreen />
    </MemoryRouter>,
  );
}

describe("StaffScreen (locked Veyla Team design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u0",
      email: "owner@lab.pk",
      name: "Kamran Owner",
      role: "owner",
      branch_ids: ["b1"],
    });

    vi.mocked(staffService.list).mockResolvedValue(STAFF_LIST);
    vi.mocked(staffService.getStats).mockResolvedValue({
      staff: {
        u1: { decisions_today: 14 },
        u2: { samples_today: 22 },
      },
      lab_totals: { decisions: 14, invoices: 0, samples: 22 },
    });
    vi.mocked(staffService.getRoleMatrix).mockResolvedValue({
      roles: [
        { key: "owner", label: "Lab Owner" },
        { key: "pathologist", label: "Pathologist" },
      ],
      permissions: [
        {
          key: "approve_results",
          roles: { owner: true, pathologist: true },
        },
        {
          key: "manage_staff",
          roles: { owner: true, pathologist: false },
        },
      ],
    });
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders seats line, cards with real today stats, and filters client-side", async () => {
    renderStaff();

    expect(await screen.findByText("3 of 5 seats")).toBeInTheDocument();
    expect(screen.getByText("Dr. Sara Path")).toBeInTheDocument();
    expect(screen.getByText("Bilal Tech")).toBeInTheDocument();
    expect(screen.getByText("Decided today")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("Samples collected today")).toBeInTheDocument();
    expect(screen.getByText("22")).toBeInTheDocument();

    // No Online/Away presence pills
    expect(screen.queryByText("Online")).not.toBeInTheDocument();
    expect(screen.queryByText("Away")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Find a person"), {
      target: { value: "Bilal" },
    });
    expect(screen.queryByText("Dr. Sara Path")).not.toBeInTheDocument();
    expect(screen.getByText("Bilal Tech")).toBeInTheDocument();
  });

  it("renders Roles tab with role cards and ROLE_POLICY permission matrix", async () => {
    renderStaff("/settings/staff?tab=roles");

    expect(
      await screen.findByText("What each role can do"),
    ).toBeInTheDocument();
    expect(screen.getByText("Approve results")).toBeInTheDocument();
    expect(screen.getByText("Manage staff")).toBeInTheDocument();
  });

  it("invites a staff member without face enrolment and shows temp password", async () => {
    vi.mocked(staffService.create).mockResolvedValue({
      staff: STAFF_LIST.results[1]!,
      temp_password: "LBF-TEMP-1234",
      password_is_temporary: true,
    });

    renderStaff();
    await screen.findByText("Dr. Sara Path");

    fireEvent.click(screen.getByRole("button", { name: "Invite" }));

    expect(
      screen.getByText(
        "They set their password and enrol 2FA on first sign-in.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/face/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Ayesha Khan" },
    });
    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "ayesha@lab.pk" },
    });
    fireEvent.click(screen.getByLabelText("Role"));
    fireEvent.click(screen.getByRole("option", { name: "Pathologist" }));
    fireEvent.click(screen.getByRole("button", { name: "Send invite" }));

    await waitFor(() => {
      expect(staffService.create).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByTestId("temp-password-panel")).toHaveTextContent(
      "LBF-TEMP-1234",
    );
  });

  it("gates menu actions for Manager (no Edit/Deactivate, reset only reception/technician)", async () => {
    useAuthStore.getState().setSession("token", {
      id: "m1",
      email: "manager@lab.pk",
      name: "Manager",
      role: "manager",
      branch_ids: ["b1"],
    });

    renderStaff();
    await screen.findByText("Bilal Tech");

    // Manager should NOT see Invite button
    expect(
      screen.queryByRole("button", { name: "Invite" }),
    ).not.toBeInTheDocument();

    // Manager has menu on Bilal Tech (technician)
    const menuBtn = screen.getByRole("button", {
      name: "Actions for Bilal Tech",
    });
    fireEvent.click(menuBtn);
    expect(
      screen.getByRole("menuitem", { name: "Reset password" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Deactivate" }),
    ).not.toBeInTheDocument();

    // Manager has NO menu on Dr. Sara Path (pathologist)
    expect(
      screen.queryByRole("button", { name: "Actions for Dr. Sara Path" }),
    ).not.toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    renderStaff();

    expect(
      await screen.findByRole("heading", { name: "عملہ" }),
    ).toBeInTheDocument();
  });
});
