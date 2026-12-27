import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { forgetAddressOwner } from "../../features/auth/tenantContext";
import {
  captureInviteLink,
  forgetInviteToken,
} from "../../features/platform/inviteLink";
import i18n from "../../i18n";
import { ThemeProvider } from "../../theme/ThemeProvider";

const TOKEN = "3f0c9a52-6f3e-4a55-9d0e-0d5a3b1f7c11.link-secret";
const PASSWORD = "quiet-harbour-lantern";
const ENROLL = "/api/v1/platform/users/enroll";

type Answer = [status: number, body: unknown];

const fetchMock = vi.fn();

/** The platform's own address, with these answers to the password, in order. */
function serve(...answers: Answer[]): void {
  fetchMock.mockImplementation(async (url: string) => {
    const [status, body] = url.endsWith("/auth/tenant")
      ? [200, { tenant: null }]
      : url === ENROLL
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

/** Opens the emailed link as main.tsx does: the token is captured first. */
function openLink(hash = `#${TOKEN}`): void {
  window.history.replaceState(null, "", `/platform-enroll${hash}`);
  captureInviteLink();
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

const sent = (): unknown[] =>
  fetchMock.mock.calls
    .filter(([url]) => url === ENROLL)
    .map(([, init]) => JSON.parse(init.body as string));

describe("The operator invitation link", () => {
  beforeEach(() => {
    forgetAddressOwner();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    forgetInviteToken();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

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
