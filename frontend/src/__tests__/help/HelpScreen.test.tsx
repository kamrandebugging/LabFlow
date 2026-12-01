import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { HelpScreen } from "../../features/help/HelpScreen";
import { supportService } from "../../features/help/supportService";
import { useAuthStore } from "../../features/auth/authStore";

vi.mock("../../features/help/supportService", async () => {
  const actual = await vi.importActual("../../features/help/supportService");
  return {
    ...actual,
    supportService: {
      listTickets: vi.fn(),
      createTicket: vi.fn(),
      getTicket: vi.fn(),
      changelog: vi.fn(),
    },
  };
});

function renderHelp(entry = "/help"): void {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/help" element={<HelpScreen />} />
        <Route
          path="/results/approvals"
          element={<div data-testid="approvals-dest">Approvals</div>}
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("HelpScreen (locked Veyla design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "r1",
      email: "rec@lab.pk",
      name: "Receptionist",
      role: "reception",
      branch_ids: ["b1"],
    });

    vi.mocked(supportService.listTickets).mockResolvedValue([]);
    vi.mocked(supportService.changelog).mockResolvedValue([
      {
        id: "c1",
        version: "62ef204",
        date: "2026-12-01",
        title_key: "help:changelog.62ef204.title",
        body_key: "help:changelog.62ef204.body",
        badge: "new",
        roles: [],
        try_it_route: "/results/approvals",
      },
      {
        id: "c2",
        version: "9732192",
        date: "2026-12-01",
        title_key: "help:changelog.9732192.title",
        body_key: "help:changelog.9732192.body",
        badge: "improved",
        roles: [],
        try_it_route: "/exceptions",
      },
    ]);
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("filters guides by role and searches with no-match clear", async () => {
    renderHelp();

    // Receptionist sees billing/refund guide, NOT pathologist approve/reject
    expect(
      screen.getByText("Refund vs credit note — what is the difference?"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("How do I approve or reject a result?"),
    ).not.toBeInTheDocument();

    const search = screen.getByPlaceholderText("Search the guides");
    fireEvent.change(search, { target: { value: "zzzznotfound" } });
    expect(
      screen.getByText(/No guides match "zzzznotfound"/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(
      screen.getByText("Refund vs credit note — what is the difference?"),
    ).toBeInTheDocument();
  });

  it("creates a support ticket and refreshes Your tickets", async () => {
    vi.mocked(supportService.listTickets)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "t1",
          subject: "Printer issue",
          topic: "reports",
          status: "open",
          replied_at: null,
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-01T10:00:00Z",
          has_reply: false,
          created_by: {
            id: "r1",
            display_name: "Receptionist",
            role: "reception",
          },
        },
      ]);
    vi.mocked(supportService.createTicket).mockResolvedValue({
      id: "t1",
      subject: "Printer issue",
      topic: "reports",
      message: "PDF not printing",
      status: "open",
      reply: "",
      replied_at: null,
      has_reply: false,
      created_by: { id: "r1", display_name: "Receptionist", role: "reception" },
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:00:00Z",
    });

    renderHelp("/help?tab=contact");

    expect(await screen.findByText("No tickets")).toBeInTheDocument();
    expect(screen.getByText("Weekdays, Pakistan time")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Subject"), {
      target: { value: "Printer issue" },
    });
    fireEvent.change(screen.getByLabelText("What happened"), {
      target: { value: "PDF not printing" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(supportService.createTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: "Printer issue",
          message: "PDF not printing",
        }),
      );
    });
    expect(await screen.findByText("Printer issue")).toBeInTheDocument();
  });

  it("renders What's new hero and Try it navigates to real route", async () => {
    renderHelp("/help?tab=whatsnew");

    expect(
      await screen.findByText("Verdict-first Pathologist Approvals"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Try it/i }));
    expect(await screen.findByTestId("approvals-dest")).toBeInTheDocument();
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    renderHelp("/help?tab=guides");
    expect(screen.getByRole("heading", { name: "مدد" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "گائیڈز" })).toBeInTheDocument();
  });
});
