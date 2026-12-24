import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { useAuthStore } from "@/features/auth/authStore";
import { TenantEnrollScreen } from "@/features/auth/TenantEnrollScreen";
import { ThemeProvider } from "@/theme/ThemeProvider";

const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

describe("TenantEnrollScreen (/login/enroll)", () => {
  const fetchMock = vi.fn();
  let confirmStatus = 200;
  let startStatus = 200;

  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    confirmStatus = 200;
    startStatus = 200;
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/totp/enroll")) {
        return Promise.resolve(
          json(startStatus, {
            secret: SECRET,
            otpauth_uri: `otpauth://totp/x?secret=${SECRET}`,
          }),
        );
      }
      if (url.endsWith("/totp/enroll/confirm")) {
        return Promise.resolve(
          json(confirmStatus, { backup_codes: ["AAAA-1111", "BBBB-2222"] }),
        );
      }
      return Promise.resolve(json(404, {}));
    });
    vi.stubGlobal("fetch", fetchMock);
    useAuthStore.setState({
      accessToken: "access",
      user: {
        email: "manager@lab.pk",
        role: "manager",
        totp_enabled: false,
      } as never,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthStore.setState({ accessToken: null, user: null });
  });

  const open = (): void => {
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/login/enroll"]}>
          <Routes>
            <Route path="/login/enroll" element={<TenantEnrollScreen />} />
            <Route path="*" element={<div>Lab console</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>,
    );
  };

  const enterCode = async (): Promise<void> => {
    await screen.findByRole("img", { name: /qr code/i });
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("textbox")[0]!);
    await user.paste("123456");
  };

  it("shows a QR code and key, then recovery codes gated by the tick", async () => {
    open();

    expect(await screen.findByText(/JBSW Y3DP/)).toBeInTheDocument();
    await enterCode();

    expect(await screen.findByText("AAAA-1111")).toBeInTheDocument();
    const onward = screen.getByRole("button", { name: "Continue" });
    expect(onward).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(onward);

    expect(screen.getByText("Lab console")).toBeInTheDocument();
  });

  it("says when the code did not match and stays on the set-up step", async () => {
    confirmStatus = 400;
    open();

    await enterCode();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /did not match/i,
    );
    expect(screen.queryByText("AAAA-1111")).toBeNull();
  });

  it.each([
    ["the set-up is waiting for a code", 200, "Sign out and go back"],
    ["the set-up could not start", 500, "Sign in again"],
  ])("lets the person leave when %s", async (_case, status, label) => {
    startStatus = status;
    open();

    await userEvent.click(await screen.findByRole("button", { name: label }));

    expect(await screen.findByText("Lab console")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith("/logout")),
    ).toBe(true);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});
