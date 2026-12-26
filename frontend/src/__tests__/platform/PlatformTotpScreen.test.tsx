import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { PlatformTotpScreen } from "@/features/platform/PlatformTotpScreen";
import { usePlatformAuthStore } from "@/features/platform/platformAuthStore";
import { ThemeProvider } from "@/theme/ThemeProvider";

describe("Platform 2FA", () => {
  beforeEach(() => {
    usePlatformAuthStore.getState().clear();
  });

  function openPage(): void {
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/platform/login/2fa"]}>
          <Routes>
            <Route
              path="/platform/login/2fa"
              element={<PlatformTotpScreen />}
            />
            <Route path="/platform/login" element={<p>Sign-in page</p>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>,
    );
  }

  it("sends a visitor with no sign-in in progress to the sign-in page", () => {
    openPage();
    expect(screen.getByText("Sign-in page")).toBeInTheDocument();
    expect(screen.queryByText("Verify it's you")).toBeNull();
  });

  it("mounts the same shared Verify Code card as the tenant screen", () => {
    usePlatformAuthStore.setState({
      pendingEmail: "operator@labflow.pk",
      pendingChallengeId: "challenge-1",
    });
    openPage();

    expect(screen.getByText("Verify it's you")).toBeInTheDocument();
    expect(screen.getByText("Open your authenticator app")).toBeInTheDocument();
    expect(screen.getByText("Security check")).toBeInTheDocument();
    for (let index = 1; index <= 6; index += 1) {
      expect(screen.getByLabelText(`Digit ${index}`)).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", { name: "Use backup code" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Back to sign in")).toBeInTheDocument();
  });
});
