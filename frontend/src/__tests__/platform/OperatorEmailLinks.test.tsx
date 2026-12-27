import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { forgetAddressOwner } from "../../features/auth/tenantContext";
import {
  inviteLink,
  operatorResetLink,
} from "../../features/platform/emailLinks";
import i18n from "../../i18n";
import { ThemeProvider } from "../../theme/ThemeProvider";

const TOKEN = "3f0c9a52-6f3e-4a55-9d0e-0d5a3b1f7c11.link-secret";
const PASSWORD = "quiet-harbour-lantern";
const ENROLL = "/api/v1/platform/users/enroll";
const ASK = "/api/v1/platform/auth/password-reset/request";
const RESET = "/api/v1/platform/auth/password-reset/confirm";

type Answer = [status: number, body: unknown];

const fetchMock = vi.fn();

/** The platform's own address, with these answers to what is sent, in order. */
function serve(...answers: Answer[]): void {
  fetchMock.mockImplementation(async (url: string) => {
    const [status, body] = url.endsWith("/auth/tenant")
      ? [200, { tenant: null }]
      : [ENROLL, ASK, RESET].includes(url)
        ? (answers.shift() ?? [500, {}])
        : [401, {}];
    return {
      ok: status < 300,
      status,
      json: async () => body,
      headers: new Headers(),
    } as unknown as Response;
  });
}

/** Opens an address as main.tsx does: a token is captured first. */
function openPage(address: string): void {
  window.history.replaceState(null, "", address);
  inviteLink.capture();
  operatorResetLink.capture();
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

async function submit(password = PASSWORD, repeat = password): Promise<void> {
  const user = userEvent.setup();
  const first = await screen.findByLabelText("New password");
  await user.clear(first);
  await user.type(first, password);
  await user.clear(screen.getByLabelText("Repeat password"));
  await user.type(screen.getByLabelText("Repeat password"), repeat);
  await user.click(screen.getByRole("button", { name: "Set password" }));
}

const openLink = (hash = `#${TOKEN}`): void =>
  openPage(`/platform-enroll${hash}`);

const sent = (to = ENROLL): unknown[] =>
  fetchMock.mock.calls
    .filter(([url]) => url === to)
    .map(([, init]) => JSON.parse(init.body as string));

beforeEach(() => {
  forgetAddressOwner();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  inviteLink.forget();
  operatorResetLink.forget();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("The operator invitation link", () => {
  it("sets the password and leads to the console sign-in", async () => {
    serve([200, { ok: true, email: "new.operator@labflow.test" }]);
    openLink();
    await submit();

    expect(
      await screen.findByRole("heading", { name: "Your password is set" }),
    ).toBeInTheDocument();
    expect(screen.getByText("new.operator@labflow.test")).toBeInTheDocument();
    expect(sent()).toEqual([{ token: TOKEN, password: PASSWORD }]);

    await userEvent.click(screen.getByRole("link", { name: "Go to sign in" }));
    expect(await screen.findByLabelText("Operator email")).toBeInTheDocument();
  });

  it("takes the token out of the address bar and touches no session", async () => {
    serve();
    openLink();
    await screen.findByLabelText("New password");

    expect(window.location.pathname).toBe("/platform-enroll");
    expect(window.location.hash).toBe("");
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith("/refresh")),
    ).toBe(false);
  });

  it("asks for matching passwords of the right length before sending", async () => {
    serve();
    openLink();

    await submit("short");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Use between 12 and 128 characters",
    );
    await submit(PASSWORD, `${PASSWORD}s`);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The two passwords are not the same.",
    );
    expect(sent()).toEqual([]);
  });

  it("shows a refused password and lets the same link try again", async () => {
    serve(
      [
        422,
        {
          code: "password_too_common",
          detail: "Password is too common and easily guessable",
        },
      ],
      [503, {}],
      [200, { ok: true, email: "new.operator@labflow.test" }],
    );
    openLink();

    await submit("password1234");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Password is too common and easily guessable",
    );
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "LabFlow could not be reached. Please try again.",
    );
    await submit();
    expect(
      await screen.findByRole("heading", { name: "Your password is set" }),
    ).toBeInTheDocument();
  });

  it("says when the link is used up or expired, and takes a newer one", async () => {
    serve([400, { code: "invalid_credential", detail: "Invalid" }]);
    openLink();
    await submit();

    expect(
      await screen.findByRole("heading", { name: "This link no longer works" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).toBeNull();

    window.history.replaceState(null, "", `/platform-enroll#${TOKEN}`);
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(window.location.hash).toBe("");
  });

  it("explains itself when it is opened without a link", async () => {
    serve();
    openLink("");
    expect(
      await screen.findByRole("heading", {
        name: "Open the link in your email",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("is an English console page, whatever a lab's language is", async () => {
    await i18n.changeLanguage("ur");
    try {
      serve();
      openLink();
      await screen.findByLabelText("New password");
      expect(document.documentElement).toHaveAttribute("lang", "en");
      expect(document.documentElement).toHaveAttribute("dir", "ltr");
      await userEvent.click(screen.getByRole("button", { name: "Dark theme" }));
      expect(localStorage.getItem("labflow.console-theme")).toBe("dark");
    } finally {
      localStorage.clear();
      window.history.replaceState(null, "", "/");
      await i18n.changeLanguage("en");
    }
  });
});

describe("An operator's forgotten password", () => {
  it("is asked for from the sign-in page, with the same answer for anyone", async () => {
    serve([202, { accepted: true }]);
    openPage("/platform/login");
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText("Operator email"),
      "someone@labflow.test",
    );
    await user.click(screen.getByRole("link", { name: "Forgot password?" }));

    expect(await screen.findByLabelText("Operator email")).toHaveValue(
      "someone@labflow.test",
    );
    await user.click(
      screen.getByRole("button", { name: "Email me a reset link" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If someone@labflow.test belongs to an active operator",
    );
    expect(sent(ASK)).toEqual([{ email: "someone@labflow.test" }]);
  });

  it("asks for an email address, and says when nothing was sent", async () => {
    serve([503, {}]);
    openPage("/platform/forgot-password");
    const user = userEvent.setup();
    const button = await screen.findByRole("button", {
      name: "Email me a reset link",
    });

    await user.click(button);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter the email address you sign in with.",
    );
    expect(sent(ASK)).toEqual([]);

    await user.type(screen.getByLabelText("Operator email"), "a@labflow.test");
    await user.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "LabFlow could not be reached. Please try again.",
    );
  });

  it("is replaced from the emailed link", async () => {
    serve([200, { status: "success" }]);
    openPage(`/platform-reset-password#${TOKEN}`);
    await submit();

    expect(
      await screen.findByRole("heading", { name: "Your password is set" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your two-factor authentication has not changed.",
    );
    expect(sent(RESET)).toEqual([{ token: TOKEN, new_password: PASSWORD }]);
    expect(sent(ENROLL)).toEqual([]);
    expect(window.location.hash).toBe("");
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith("/refresh")),
    ).toBe(false);
  });

  it("offers a new link when the old one is used up or expired", async () => {
    serve([400, { code: "invalid_reset_token", detail: "Invalid" }]);
    openPage(`/platform-reset-password#${TOKEN}`);
    await submit();

    expect(
      await screen.findByRole("heading", { name: "This link no longer works" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("link", { name: "Ask for a new link" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Forgot your password?" }),
    ).toBeInTheDocument();
  });
});
