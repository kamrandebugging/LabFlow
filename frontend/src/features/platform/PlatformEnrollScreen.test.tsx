import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlatformEnrollScreen } from "./PlatformEnrollScreen";
import { PlatformGuard } from "./PlatformGuard";
import { usePlatformAuthStore } from "./platformAuthStore";
import { ThemeProvider } from "../../theme/ThemeProvider";

const fetchMock = vi.fn();

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

describe("PlatformEnrollScreen", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith("/confirm")
          ? json({ backup_codes: ["AAAA1111", "BBBB2222"] })
          : json({
              secret: "JBSWY3DPEHPK3PXP",
              otpauth_uri: "otpauth://totp/LabFlow?secret=JBSWY3DPEHPK3PXP",
            }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    usePlatformAuthStore.getState().applySession({
      access: "access-token",
      expires_in: 900,
      user: {
        id: "1",
        email: "op@example.test",
        role: "admin",
        totp_enabled: false,
      },
    });
  });

  afterEach(() => {
    usePlatformAuthStore.getState().clear();
    vi.unstubAllGlobals();
  });

  it("enrols with the session token and keeps the backup codes on screen", async () => {
    render(
      <StrictMode>
        <ThemeProvider>
          <MemoryRouter initialEntries={["/platform/enroll"]}>
            <Routes>
              <Route
                path="/platform/enroll"
                element={
                  <PlatformGuard>
                    <PlatformEnrollScreen />
                  </PlatformGuard>
                }
              />
              <Route path="/platform/overview" element={<p>Overview</p>} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </StrictMode>,
    );

    expect(await screen.findByRole("img", { name: /qr code/i })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await userEvent.type(screen.getByLabelText(/code from the app/i), "123456");
    await userEvent.click(
      screen.getByRole("button", { name: /activate two-factor/i }),
    );

    expect(await screen.findByText("AAAA1111")).toBeVisible();
    expect(screen.queryByText("Overview")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers.Authorization).toBe("Bearer access-token");
    }

    await userEvent.click(
      screen.getByRole("button", { name: /i have saved/i }),
    );
    expect(await screen.findByText("Overview")).toBeVisible();
  });
});
