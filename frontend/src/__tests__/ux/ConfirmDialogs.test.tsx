/**
 * Confirmations use the app's own dialog, never window.confirm: translated,
 * keyboard-operable, and nothing happens until the user confirms.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import i18n from "../../i18n";
import { useAuthStore } from "../../features/auth/authStore";
import { StaffPasswordSection } from "../../features/dashboard/StaffPasswordSection";
import { ResultEntryScreen } from "../../features/results";
import { SampleDetailScreen } from "../../features/samples/SampleDetailScreen";
import { sampleService } from "../../features/samples/sampleService";
import { staffService } from "../../features/staff/staffService";

vi.mock("../../features/staff/staffService", () => ({
  staffService: { list: vi.fn(), resetPassword: vi.fn(), resetTotp: vi.fn() },
}));
vi.mock("../../features/samples/sampleService", () => ({
  sampleService: { getSample: vi.fn(), cancelTransfer: vi.fn() },
}));
vi.mock("../../features/settings/settingsService", () => ({
  settingsService: { getBranches: vi.fn().mockResolvedValue([]) },
}));

const SAMPLE = {
  id: "smp-1",
  accession_number: "ACC-1",
  status: "received",
  patient_name: "Test Patient",
  patient_age_years: 40,
  patient_sex: "M",
  branch_id: "b1",
  branch_name: "Main",
  invoice_id: "inv-1",
  collected_at: "2026-12-01T08:00:00Z",
  events: [],
  open_transfer: null,
  sample_tests: [
    {
      id: "st-1",
      test_id: "t-1",
      code: "HB",
      name: "Hemoglobin",
      unit: "g/dL",
      result: null,
      reference_range: { low: "13", high: "17", unit: "g/dL" },
    },
  ],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  void i18n.changeLanguage("en");
  useAuthStore.getState().setSession("token", {
    id: "u1",
    email: "owner@lab.test",
    name: "Owner",
    role: "owner",
    branch_ids: ["b1"],
  });
});

afterEach(() => {
  void i18n.changeLanguage("en");
});

describe("app confirmation dialogs", () => {
  it("leaves no browser pop-up in the source", () => {
    const offenders = sourceFiles(join(process.cwd(), "src")).filter((path) =>
      /window\.(confirm|alert|prompt)\(/.test(readFileSync(path, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("asks before issuing a setup code or resetting 2FA", async () => {
    const user = userEvent.setup();
    vi.mocked(staffService.list).mockResolvedValue({
      results: [
        {
          id: "s1",
          display_name: "Usman",
          email: "u@lab.test",
          role: "technician",
          is_owner: false,
          is_active: true,
        },
      ],
    } as never);
    vi.mocked(staffService.resetTotp).mockResolvedValue({} as never);
    render(<StaffPasswordSection />);

    await user.click(
      await screen.findByRole("button", { name: "Issue setup code" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Usman");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(staffService.resetPassword).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Reset 2FA" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Reset 2FA",
      }),
    );
    expect(staffService.resetTotp).toHaveBeenCalledWith("s1");
  });

  it("keeps unsaved results until the user chooses to leave", async () => {
    const user = userEvent.setup();
    vi.mocked(sampleService.getSample).mockResolvedValue(SAMPLE as never);
    render(
      <MemoryRouter initialEntries={["/results/entry/smp-1"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
          <Route path="/worklist" element={<p>worklist page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findAllByText("Test Patient");
    const input = screen.getAllByRole("textbox")[0] as HTMLInputElement;
    await user.type(input, "14.2");

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "You have entered values that have not been saved.",
    );
    // The second Escape closes the dialog and stays on the page.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(input).toHaveValue("14.2");

    await user.keyboard("{Escape}");
    await user.click(
      screen.getByRole("button", { name: "Leave without saving" }),
    );
    expect(await screen.findByText("worklist page")).toBeInTheDocument();
  });

  it("asks in Urdu before cancelling a transfer", async () => {
    await i18n.changeLanguage("ur");
    const user = userEvent.setup();
    vi.mocked(sampleService.getSample).mockResolvedValue({
      ...SAMPLE,
      open_transfer: {
        id: "tr-1",
        from_branch: { id: "b1", name: "Main" },
        to_branch: { id: "b2", name: "Second" },
        status: "open",
      },
    } as never);
    render(
      <MemoryRouter>
        <SampleDetailScreen sampleId="smp-1" />
      </MemoryRouter>,
    );
    const label = i18n.t("samples:detail_page.cancel_transfer");
    await user.click(await screen.findByRole("button", { name: label }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      i18n.t("samples:detail_page.cancel_transfer_confirm"),
    );
    expect(sampleService.cancelTransfer).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: label }));
    await waitFor(() =>
      expect(sampleService.cancelTransfer).toHaveBeenCalledWith("tr-1"),
    );
  });
});
