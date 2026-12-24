import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ResetPasswordScreen } from "@/features/auth/ResetPasswordScreen";
import { forgetResetToken } from "@/features/auth/resetLink";
import { ThemeProvider } from "@/theme/ThemeProvider";

const PASSWORD = "quiet-harbour-lantern";

describe("ResetPasswordScreen", () => {
  const fetchMock = vi.fn();

  const answer = (status: number, body: unknown = {}): void => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes("password-reset")
          ? new Response(JSON.stringify(body), { status })
          : new Response("{}", { status: 404 }),
      ),
    );
  };
  const confirmCalls = () =>
    fetchMock.mock.calls.filter(([url]) => String(url).includes("confirm"));

  const open = (hash: string): void => {
    window.history.replaceState(null, "", `/reset-password${hash}`);
    render(
      <ThemeProvider>
        <ResetPasswordScreen onGoToSignIn={vi.fn()} />
      </ThemeProvider>,
    );
  };

  const save = async (): Promise<void> => {
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("New password"), PASSWORD);
    await user.type(screen.getByLabelText("Repeat password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Save new password" }));
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    forgetResetToken();
    window.history.replaceState(null, "", "/");
  });

  it("takes the token out of the address bar and sets the password", async () => {
    answer(200);
    open("#token=abc123");
    expect(window.location.hash).toBe("");

    await save();

    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    const [, init] = confirmCalls()[0] as [string, RequestInit];
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(String(init.body))).toEqual({
      token: "abc123",
      new_password: PASSWORD,
    });
  });

  it("says a spent or expired link cannot be used", async () => {
    answer(400, { error: { code: "invalid_reset_token" } });
    open("#token=spent");

    await save();

    expect(
      await screen.findByText("This link cannot be used"),
    ).toBeInTheDocument();
  });

  it("keeps the form when the server rejects the password", async () => {
    answer(422, { error: { code: "password_too_common" } });
    open("#token=abc123");

    await save();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("offers no form without a token", () => {
    answer(200);
    open("");

    expect(screen.getByText("This link cannot be used")).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(confirmCalls()).toHaveLength(0);
  });
});
