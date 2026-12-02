import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { BranchesScreen } from "../../features/settings/BranchesScreen";
import { settingsService } from "../../features/settings/settingsService";
import { useAuthStore } from "../../features/auth/authStore";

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

const SAMPLE_BRANCHES = [
  {
    id: "b1",
    code: "LHQ",
    name: "Gulberg Main Lab",
    address: "14-B Gulberg III, Lahore",
    phone: "+92 42 35789000",
    is_collection_centre: false,
    result_entry_enabled: true,
    deleted_at: null,
    samples_today: 42,
    staff_count: 8,
  },
  {
    id: "b2",
    code: "KHI",
    name: "Clifton Collection",
    address: null,
    phone: null,
    is_collection_centre: true,
    result_entry_enabled: false,
    deleted_at: null,
    samples_today: 11,
    staff_count: 3,
  },
];

describe("BranchesScreen (locked Veyla design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@lab.pk",
      name: "Lab Owner",
      role: "owner",
      branch_ids: ["b1"],
    });

    vi.mocked(settingsService.getBranches).mockResolvedValue(SAMPLE_BRANCHES);
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders Cards view by default, 4 KPIs, no {{active}} leak, and collapsed protocol banner", async () => {
    render(<BranchesScreen />);

    expect(await screen.findByText("Gulberg Main Lab")).toBeInTheDocument();
    expect(screen.getByText("LHQ")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No street address recorded · Edit details to add address",
      ),
    ).toBeInTheDocument();

    // 4 KPI labels
    expect(screen.getByText("Total Facilities")).toBeInTheDocument();
    expect(screen.getByText("Full Testing Labs")).toBeInTheDocument();
    expect(screen.getByText("Collection Centres")).toBeInTheDocument();
    expect(screen.getByText("Closed")).toBeInTheDocument();

    // D3: zero {{active}} template leak
    expect(document.body.textContent).not.toContain("{{active}}");

    // Cards is default
    expect(screen.getByRole("button", { name: "Cards" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // D4: protocol banner collapsed by default, expands on click
    const bannerBtn = screen.getByRole("button", {
      name: /Branch code & transfer rules/i,
    });
    expect(bannerBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bannerBtn);
    expect(bannerBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/permanently sealed once referenced/i),
    ).toBeInTheDocument();
  });

  it("opens detail drawer on card click", async () => {
    render(<BranchesScreen />);

    await screen.findByText("Gulberg Main Lab");
    fireEvent.click(screen.getByText("Gulberg Main Lab"));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("14-B Gulberg III, Lahore");
    expect(dialog).toHaveTextContent("42");
    expect(dialog).toHaveTextContent("Open Staff to see the full roster");
  });

  it("creates a branch with exact payload", async () => {
    vi.mocked(settingsService.createBranch).mockResolvedValue({
      id: "b3",
      code: "FSD",
      name: "Faisalabad Lab",
      address: null,
      phone: null,
      is_collection_centre: false,
      result_entry_enabled: true,
      deleted_at: null,
      samples_today: 0,
      staff_count: 0,
    });

    render(<BranchesScreen />);
    await screen.findByText("Gulberg Main Lab");

    fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
    fireEvent.change(screen.getByLabelText("Branch Code *"), {
      target: { value: "fsd" },
    });
    fireEvent.change(screen.getByLabelText(/Branch Name/i), {
      target: { value: "Faisalabad Lab" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Branch" }));

    await waitFor(() => {
      expect(settingsService.createBranch).toHaveBeenCalledWith({
        code: "FSD",
        name: "Faisalabad Lab",
        address: null,
        phone: null,
        is_collection_centre: false,
      });
    });
  });

  it("requires a reason to close a branch and sends it to closeBranch", async () => {
    vi.mocked(settingsService.closeBranch).mockResolvedValue({
      ...SAMPLE_BRANCHES[0]!,
      deleted_at: "2026-12-01T12:00:00Z",
    });

    render(<BranchesScreen />);
    await screen.findByText("Gulberg Main Lab");

    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const closeBtns = screen.getAllByRole("button", { name: "Close branch" });
    fireEvent.click(closeBtns[0]!);

    // Backdrop click does NOT close destructive modal
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(dialog.parentElement!);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Why is this branch closing/i), {
      target: { value: "Relocating facility" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Close" }));

    await waitFor(() => {
      expect(settingsService.closeBranch).toHaveBeenCalledWith(
        "b1",
        "Relocating facility",
      );
    });
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    render(<BranchesScreen />);

    expect(
      await screen.findByRole("heading", { name: "برانچیں" }),
    ).toBeInTheDocument();
  });
});
