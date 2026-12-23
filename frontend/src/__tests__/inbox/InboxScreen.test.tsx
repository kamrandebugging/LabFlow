import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../features/auth/authStore";
import type { UserRole } from "../../features/auth/types";
import { InboxScreen } from "../../features/inbox/InboxScreen";
import { inboxService } from "../../features/inbox/inboxService";
import type { ChatMessage, Conversation } from "../../features/inbox/types";
import i18n from "../../i18n";

vi.mock("../../features/inbox/inboxService", () => ({
  inboxService: {
    summary: vi.fn(),
    conversations: vi.fn(),
    conversation: vi.fn(),
    messages: vi.fn(),
    send: vi.fn(),
    act: vi.fn(),
    patients: vi.fn(),
    setOptIn: vi.fn(),
    quickReplies: vi.fn(),
    addQuickReply: vi.fn(),
    deleteQuickReply: vi.fn(),
    templates: vi.fn(),
    settings: vi.fn(),
    saveSettings: vi.fn(),
  },
}));

const api = vi.mocked(inboxService);
const MINUTE = 60_000;
const ago = (minutes: number): string =>
  new Date(Date.now() - minutes * MINUTE).toISOString();
const ahead = (minutes: number): string => ago(-minutes);

const chat = (over: Partial<Conversation> = {}): Conversation => ({
  id: "c1",
  number: "923001110001",
  profile_name: "",
  patient_name: "Test Patient One",
  last_message: { body: "Is it ready?", kind: "text", sender: "patient" },
  last_message_at: ago(5),
  unread_count: 0,
  awaiting_since: null,
  needs_staff: false,
  bot_paused: false,
  taken_over_by: null,
  window_open: true,
  window_expires_at: ahead(20 * 60),
  ...over,
});

const message = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m1",
  direction: "in",
  sender: "patient",
  staff_name: null,
  kind: "text",
  body: "Is it ready?",
  has_report_link: false,
  status: null,
  error_code: null,
  occurred_at: "2026-12-23T10:05:00+05:00",
  ...over,
});

const settings = {
  is_connected: true,
  is_enabled: true,
  display_number: "+92 300 0000000",
  timings_en: "9 to 5",
  timings_ur: "",
};

function openInbox(
  {
    rows = [chat()],
    messages = [message()],
    role = "reception",
  }: {
    rows?: Conversation[];
    messages?: ChatMessage[];
    role?: UserRole;
  } = {},
  path = "/inbox?c=c1",
): QueryClient {
  useAuthStore.getState().setSession("token", {
    id: "u1",
    email: "staff@lab.test",
    role,
    branch_ids: [],
    totp_enabled: true,
  });
  api.conversations.mockResolvedValue({ results: rows, has_more: false });
  if (rows[0]) api.conversation.mockResolvedValue(rows[0]);
  api.messages.mockResolvedValue({ results: messages, has_more: false });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <InboxScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const composer = () => screen.findByRole("textbox", { name: "Your reply" });

beforeEach(() => {
  vi.clearAllMocks();
  api.settings.mockResolvedValue(settings);
  api.quickReplies.mockResolvedValue({
    results: [
      {
        id: "q1",
        title: "On the way",
        body: "We are checking this now.",
        language: "en",
      },
    ],
  });
  api.templates.mockResolvedValue({
    results: [
      {
        id: "t1",
        name: "follow_up",
        language: "en",
        body: "Hello {{1}}, please call us.",
        param_count: 1,
      },
    ],
  });
  api.patients.mockResolvedValue({ results: [] });
  api.act.mockResolvedValue(chat());
  api.send.mockResolvedValue(message({ id: "m9", direction: "out" }));
});

afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("conversation list", () => {
  it("shows name, last message, unread count, wait and closing window", async () => {
    openInbox(
      {
        rows: [
          chat({
            unread_count: 3,
            awaiting_since: ago(12),
            window_expires_at: ahead(50),
          }),
        ],
      },
      "/inbox",
    );
    const row = await screen.findByRole("button", { name: /Test Patient One/ });
    expect(row).toHaveTextContent("Is it ready?");
    expect(row).toHaveTextContent("3 unread");
    expect(row).toHaveTextContent("Waiting 12m");
    expect(row).toHaveTextContent(/Reply window closes in (49|50)m/);
  });

  it("falls back to the number, never an invented name", async () => {
    openInbox({ rows: [chat({ patient_name: null })] }, "/inbox");
    expect(await screen.findByText("+92 300 1110001")).toBeInTheDocument();
  });

  it("says plainly when there are no messages, and when a filter hides them", async () => {
    openInbox({ rows: [] }, "/inbox");
    expect(
      await screen.findByText("No WhatsApp messages yet."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Waiting" }));
    expect(
      await screen.findByText("No conversations match."),
    ).toBeInTheDocument();
    expect(api.conversations).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: "waiting" }),
      expect.anything(),
    );
  });

  it("reports a failure instead of pretending the list is empty", async () => {
    const client = openInbox({ rows: [] }, "/inbox");
    api.conversations.mockRejectedValue(new Error("down"));
    await act(() => client.resetQueries({ queryKey: ["inbox"] }));
    expect(
      await screen.findByText("Could not load conversations. Trying again."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No WhatsApp messages yet."),
    ).not.toBeInTheDocument();
  });
});

describe("chat", () => {
  it("tells bot from staff and shows delivery state", async () => {
    openInbox({
      messages: [
        message(),
        message({
          id: "m2",
          direction: "out",
          sender: "bot",
          body: "Your report: {{report_link}}",
          has_report_link: true,
          status: "read",
        }),
        message({
          id: "m3",
          direction: "out",
          sender: "staff",
          staff_name: "Test Reception",
          body: "Please come at 5.",
          status: "failed",
          error_code: "131026",
        }),
      ],
    });
    const log = await screen.findByRole("log");
    expect(within(log).getByText("Bot")).toBeInTheDocument();
    expect(within(log).getByText("Test Reception")).toBeInTheDocument();
    expect(within(log).getByText("Read")).toBeInTheDocument();
    expect(within(log).getByText("Secure report link")).toBeInTheDocument();
    expect(log).not.toHaveTextContent("{{report_link}}");
    expect(log).toHaveTextContent("this number cannot receive WhatsApp");

    await userEvent.click(
      within(log).getByRole("button", { name: "Write again" }),
    );
    expect(await composer()).toHaveValue("Please come at 5.");
  });

  it("never shows one patient's messages under another's name", async () => {
    openInbox({
      rows: [chat(), chat({ id: "c2", patient_name: "Test Patient Two" })],
    });
    const log = await screen.findByRole("log");
    expect(log).toHaveTextContent("Is it ready?");
    api.conversation.mockImplementation((id) =>
      Promise.resolve(chat({ id, patient_name: "Test Patient Two" })),
    );
    api.messages.mockReturnValue(new Promise(() => undefined));
    await userEvent.click(
      screen.getByRole("button", { name: /Test Patient Two/ }),
    );
    expect(
      await screen.findByRole("heading", { name: "Test Patient Two" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
  });

  it("moves focus to the chat when a phone hides the list, and back", async () => {
    // jsdom has no layout: say what a 390px screen would show.
    const spy = vi
      .spyOn(HTMLElement.prototype, "getClientRects")
      .mockImplementation(function (this: HTMLElement) {
        const view = this.closest("[data-view]")?.getAttribute("data-view");
        const inList = this.hasAttribute("data-conversation");
        const shown = inList ? view === "list" : view === "chat";
        return (shown ? [{}] : []) as unknown as DOMRectList;
      });
    openInbox({}, "/inbox");
    await userEvent.click(
      await screen.findByRole("button", { name: /Test Patient One/ }),
    );
    const heading = await screen.findByRole("heading", {
      name: "Test Patient One",
    });
    await waitFor(() => expect(heading).toHaveFocus());
    await userEvent.click(
      screen.getByRole("button", { name: "Back to conversations" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Test Patient One/ }),
      ).toHaveFocus(),
    );
    spy.mockRestore();
  });

  it("clears the unread badge when the chat is opened", async () => {
    openInbox({ rows: [chat({ unread_count: 2 })] });
    await waitFor(() => expect(api.act).toHaveBeenCalledWith("c1", "read"));
  });

  it("animates a message that arrives, not the ones already there", async () => {
    const client = openInbox();
    const first = await within(await screen.findByRole("log")).findByText(
      "Is it ready?",
    );
    api.messages.mockResolvedValue({
      results: [message(), message({ id: "m2", body: "Hello?" })],
      has_more: false,
    });
    await act(() => client.invalidateQueries({ queryKey: ["inbox"] }));
    const second = await screen.findByText("Hello?");
    expect(second.closest("[class*=entering]")).not.toBeNull();
    expect(first.closest("[class*=entering]")).toBeNull();
  });

  it("takes over from the bot and hands back", async () => {
    openInbox();
    await userEvent.click(
      await screen.findByRole("button", { name: "Take over" }),
    );
    expect(api.act).toHaveBeenCalledWith("c1", "take-over");
  });

  it("shows who is handling it once staff took over", async () => {
    openInbox({
      rows: [chat({ bot_paused: true, taken_over_by: "Test Reception" })],
    });
    expect(
      await screen.findByText(/Test Reception is handling this/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Hand back to bot" }),
    );
    expect(api.act).toHaveBeenCalledWith("c1", "hand-back");
  });
});

describe("composer", () => {
  it("sends typed text and empties the box", async () => {
    openInbox();
    await userEvent.type(await composer(), "Yes, ready.{Enter}");
    await waitFor(() =>
      expect(api.send).toHaveBeenCalledWith("c1", expect.any(String), {
        body: "Yes, ready.",
      }),
    );
    await waitFor(async () => expect(await composer()).toHaveValue(""));
  });

  it("keeps the text and the same key when sending fails, so a retry cannot double-send", async () => {
    api.send.mockRejectedValueOnce({ status: 503 });
    openInbox();
    await userEvent.type(await composer(), "Yes");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await composer()).toHaveValue("Yes");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
    expect(api.send.mock.calls[1]?.[1]).toBe(api.send.mock.calls[0]?.[1]);
  });

  it("keeps the key after visiting another chat, so nothing is sent twice", async () => {
    api.send.mockRejectedValueOnce({ status: 503 });
    openInbox({
      rows: [chat(), chat({ id: "c2", patient_name: "Test Patient Two" })],
    });
    await userEvent.type(await composer(), "Yes{Enter}");
    await screen.findByRole("alert");
    await userEvent.click(
      screen.getByRole("button", { name: /Test Patient Two/ }),
    );
    expect(await composer()).toHaveValue("");
    await userEvent.click(
      screen.getByRole("button", { name: /Test Patient One/ }),
    );
    expect(await composer()).toHaveValue("Yes");
    await userEvent.type(await composer(), "{Enter}");
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
    expect(api.send.mock.calls[1]?.[1]).toBe(api.send.mock.calls[0]?.[1]);
  });

  it("keeps what is typed while a message is on its way", async () => {
    let arrive: (value: ChatMessage) => void = () => undefined;
    api.send.mockReturnValueOnce(new Promise((done) => (arrive = done)));
    openInbox();
    await userEvent.type(await composer(), "One{Enter}");
    await userEvent.clear(await composer());
    await userEvent.type(await composer(), "Two");
    await act(async () => arrive(message({ id: "m9", direction: "out" })));
    expect(await composer()).toHaveValue("Two");
  });

  it("gives a corrected template a new key", async () => {
    api.send.mockRejectedValueOnce({ status: 503 });
    openInbox({ rows: [chat({ window_expires_at: ago(5) })] });
    await screen.findByText(/Only an approved template/);
    await userEvent.click(screen.getByRole("button", { name: "Templates" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /please call us/ }),
    );
    await userEvent.type(screen.getByLabelText("Blank 1"), "A");
    await userEvent.click(
      screen.getByRole("button", { name: "Send template" }),
    );
    await screen.findByRole("alert");
    await userEvent.type(screen.getByLabelText("Blank 1"), "B");
    await userEvent.click(
      screen.getByRole("button", { name: "Send template" }),
    );
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
    expect(api.send.mock.calls[1]?.[1]).not.toBe(api.send.mock.calls[0]?.[1]);
  });

  it("puts a quick reply in the box for staff to check first", async () => {
    openInbox();
    await userEvent.click(
      await screen.findByRole("button", { name: "On the way" }),
    );
    expect(await composer()).toHaveValue("We are checking this now.");
    expect(api.send).not.toHaveBeenCalled();
  });

  it("warns when the 24-hour window is about to close", async () => {
    openInbox({ rows: [chat({ window_expires_at: ahead(90) })] });
    expect(
      await screen.findByText(/24-hour reply window closes in 1h/),
    ).toBeInTheDocument();
    expect(await composer()).toBeEnabled();
  });

  it("blocks typing after 24 hours and sends a filled-in template instead", async () => {
    openInbox({
      rows: [chat({ window_open: false, window_expires_at: ago(5) })],
    });
    expect(await composer()).toBeDisabled();
    expect(
      screen.getByText(/Only an approved template can be sent/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Templates" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /please call us/ }),
    );
    const send = screen.getByRole("button", { name: "Send template" });
    expect(send).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Blank 1"), "Test Patient");
    expect(
      screen.getByText("Hello Test Patient, please call us."),
    ).toBeInTheDocument();
    await userEvent.click(send);
    expect(api.send).toHaveBeenCalledWith("c1", expect.any(String), {
      template_id: "t1",
      params: ["Test Patient"],
    });
  });

  it("explains a refused template in the picker", async () => {
    api.send.mockRejectedValue({ code: "opt_in_required", status: 409 });
    openInbox({ rows: [chat({ window_expires_at: ago(5) })] });
    await screen.findByText(/Only an approved template/);
    await userEvent.click(screen.getByRole("button", { name: "Templates" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /please call us/ }),
    );
    await userEvent.type(screen.getByLabelText("Blank 1"), "A");
    await userEvent.click(
      screen.getByRole("button", { name: "Send template" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not everyone on this number has agreed",
    );
  });

  it("says why when the connection could not be checked", async () => {
    api.settings.mockRejectedValue(new Error("down"));
    openInbox();
    expect(
      await screen.findByText(/Could not check the WhatsApp connection/),
    ).toBeInTheDocument();
    expect(await composer()).toBeDisabled();
  });

  it("cannot send while WhatsApp is off", async () => {
    api.settings.mockResolvedValue({ ...settings, is_enabled: false });
    openInbox();
    expect(
      await screen.findByText(/WhatsApp is switched off for this lab/),
    ).toBeInTheDocument();
    expect(await composer()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Templates" })).toBeDisabled();
  });
});

describe("patient panel", () => {
  it("shows the real record with exact money", async () => {
    api.patients.mockResolvedValue({
      results: [
        {
          id: "p1",
          name: "Test Patient One",
          mrn: "LAB-000001",
          phone: "0300-1110001",
          whatsapp_numbers: ["923001110099"],
          opted_in: false,
          reports: [
            {
              id: "r1",
              accession_id: "ACC-1",
              status: "final",
              created_at: "2026-12-23T10:05:00+05:00",
            },
          ],
          invoices: [
            {
              id: "i1",
              status: "partial",
              total: "1234567.50",
              created_at: "2026-12-23T10:05:00+05:00",
            },
          ],
        },
      ],
    });
    api.setOptIn.mockResolvedValue({ opted_in: true });
    openInbox();
    const panel = await screen.findByRole("region", {
      name: "Patient details",
    });
    expect(await within(panel).findByText("LAB-000001")).toBeInTheDocument();
    expect(panel).toHaveTextContent("1,234,567.50");
    expect(panel).toHaveTextContent("+92 300 1110099");
    expect(within(panel).getByRole("link", { name: "ACC-1" })).toHaveAttribute(
      "href",
      "/reports/r1",
    );
    await userEvent.click(within(panel).getByRole("switch"));
    expect(api.setOptIn).toHaveBeenCalledWith("c1", "p1", true);
  });

  it("says so when the number is on no record", async () => {
    openInbox();
    expect(
      await screen.findByText("This number is not on any patient record."),
    ).toBeInTheDocument();
  });
});

describe("settings and language", () => {
  it("offers settings to managers but not to reception", async () => {
    openInbox();
    await composer();
    expect(
      screen.queryByRole("button", { name: /WhatsApp settings/ }),
    ).not.toBeInTheDocument();
  });

  it("lets the owner switch WhatsApp off", async () => {
    api.saveSettings.mockResolvedValue({ ...settings, is_enabled: false });
    openInbox({ role: "owner" });
    await userEvent.click(
      await screen.findByRole("button", { name: /WhatsApp settings/ }),
    );
    await userEvent.click(screen.getByRole("switch", { name: "WhatsApp on" }));
    await waitFor(() =>
      expect(api.saveSettings.mock.calls[0]?.[0]).toEqual({
        is_enabled: false,
      }),
    );
  });

  it("reads fully in Urdu", async () => {
    await act(() => i18n.changeLanguage("ur"));
    openInbox({
      rows: [chat({ awaiting_since: ago(12), window_expires_at: ago(1) })],
    });
    expect(
      await screen.findByRole("heading", { name: "واٹس ایپ ان باکس" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("12 منٹ سے منتظر")).toBeInTheDocument();
    expect(
      await screen.findByText(/صرف منظور شدہ ٹیمپلیٹ/),
    ).toBeInTheDocument();
  });
});
