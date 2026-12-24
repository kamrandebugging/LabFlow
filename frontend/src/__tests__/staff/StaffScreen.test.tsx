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
      pendingEnrollments: vi.fn(),
      revokeEnrollment: vi.fn(),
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
    vi.mocked(staffService.pendingEnrollments).mockResolvedValue({
      pending: [],
    });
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

  const openAddStaff = async (): Promise<void> => {
    renderStaff();
    await screen.findByText("Dr. Sara Path");
    fireEvent.click(screen.getByRole("button", { name: "Add staff" }));
  };

  const fillPerson = (): void => {
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Ayesha Khan" },
    });
    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "Ayesha@lab.pk" },
    });
  };

  it("keeps roles disabled until a branch is picked and marks 2FA roles", async () => {
    await openAddStaff();

    const reception = screen.getByRole("radio", { name: "Receptionist" });
    expect(reception).toBeDisabled();
    expect(screen.getAllByText("2FA required")).toHaveLength(2);
    expect(
      screen.queryByRole("radio", { name: "Lab Owner" }),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Branch"), {
      target: { value: "b1" },
    });
    expect(reception).toBeEnabled();
  });

  it("creates by code and shows the code once", async () => {
    vi.mocked(staffService.create).mockResolvedValue({
      staff: STAFF_LIST.results[1]!,
      enrollment_code: "K7M2P-9QX4D",
      enrollment_kind: "code",
      activation_pending: true,
      expires_at: "2026-10-03T10:00:00+00:00",
    });
    await openAddStaff();
    fireEvent.change(screen.getByLabelText("Branch"), {
      target: { value: "b1" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Receptionist" }));
    fillPerson();
    fireEvent.click(
      screen.getByRole("button", { name: "Create and show code" }),
    );

    const panel = await screen.findByTestId("setup-result");
    expect(panel).toHaveTextContent("K7M2P-9QX4D");
    // UTC on the wire, Pakistan time on screen.
    expect(panel).toHaveTextContent("03 Oct 2026, 15:00");
    expect(staffService.create).toHaveBeenCalledWith({
      display_name: "Ayesha Khan",
      email: "ayesha@lab.pk",
      role: "reception",
      branch_id: "b1",
      enrollment_delivery: "code",
    });

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("K7M2P-9QX4D")).not.toBeInTheDocument();
  });

  it("creates by email link without a branch for a Pathologist", async () => {
    vi.mocked(staffService.create).mockResolvedValue({
      staff: STAFF_LIST.results[0]!,
      enrollment_kind: "link",
      delivery_status: "queued",
      activation_pending: true,
      expires_at: "2026-10-04T10:00:00+00:00",
    });
    await openAddStaff();
    fireEvent.change(screen.getByLabelText("Branch"), {
      target: { value: "b1" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Pathologist" }));
    fillPerson();
    fireEvent.click(screen.getByRole("radio", { name: "Email link" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Create and send link" }),
    );

    expect(await screen.findByTestId("setup-result")).toHaveTextContent(
      "Setup link queued for sending",
    );
    expect(staffService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "pathologist",
        branch_id: null,
        enrollment_delivery: "link",
      }),
    );
  });

  it("lists pending enrollments and revokes only after confirming", async () => {
    vi.mocked(staffService.pendingEnrollments).mockResolvedValue({
      pending: [
        {
          staff_user_id: "u2",
          kind: "code",
          delivery_status: "",
          expires_at: "2026-10-03T10:00:00+00:00",
          expired: false,
          locked: false,
          created_at: "2026-10-03T09:50:00+00:00",
        },
      ],
    });
    vi.mocked(staffService.revokeEnrollment).mockResolvedValue({
      staff_user_id: "u2",
      revoked: 1,
    });
    renderStaff("/settings/staff?tab=pending");

    expect(await screen.findByText("Bilal Tech")).toBeInTheDocument();
    expect(screen.getByText("Code on this PC")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Bilal Tech" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Revoke" }));
    expect(staffService.revokeEnrollment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

    await waitFor(() => {
      expect(staffService.revokeEnrollment).toHaveBeenCalledWith("u2");
    });
    expect(screen.queryByRole("button", { name: /undo/i })).toBeNull();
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
      screen.queryByRole("button", { name: "Add staff" }),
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
