import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { EnrollScreen } from "@/features/enroll/EnrollScreen";
import {
  captureEnrollLink,
  takeEnrollLink,
} from "@/features/enroll/enrollLink";
import {
  EnrollError,
  enrollService,
  type EnrollService,
} from "@/features/enroll/enrollService";
import { formatSetupCode } from "@/features/enroll/enrollRules";
import { ThemeProvider } from "@/theme/ThemeProvider";
import i18n from "@/i18n";

const PASSWORD = "quiet-harbour-lantern";

const mockService = (
  needsTotp = true,
  totpMandatory = false,
): EnrollService => {
  const session = {
    token: "sess",
    header: "X-Enrollment-Session",
    needsTotp,
    totpMandatory,
  };
  return {
    redeemCode: vi.fn().mockResolvedValue(session),
    redeemLink: vi.fn().mockResolvedValue(session),
    setPassword: vi.fn().mockResolvedValue(undefined),
    startTotp: vi.fn().mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/LabFlow:a@lab.test?secret=JBSWY3DPEHPK3PXP",
    }),
    confirmTotp: vi.fn().mockResolvedValue(["AAAA1111", "BBBB2222"]),
    complete: vi.fn().mockResolvedValue(undefined),
  };
};

const renderScreen = (service: EnrollService, onGoToSignIn = vi.fn()) =>
  render(
    <ThemeProvider>
      <EnrollScreen service={service} onGoToSignIn={onGoToSignIn} />
    </ThemeProvider>,
  );

async function redeemAndSetPassword(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.type(screen.getByLabelText("Work email"), "a@lab.test");
  await user.type(screen.getByLabelText("Setup code"), "k7m2p9qx4d");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await user.type(await screen.findByLabelText("New password"), PASSWORD);
  await user.type(screen.getByLabelText("Repeat password"), PASSWORD);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

describe("enrollment", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
    takeEnrollLink();
  });

  it("formats a typed or pasted setup code", () => {
    expect(formatSetupCode(" k7m2p 9qx4d ")).toBe("K7M2P-9QX4D");
    expect(formatSetupCode("K7M2P-9QX4D-extra")).toBe("K7M2P-9QX4D");
    expect(formatSetupCode("k7m")).toBe("K7M");
  });

  it("walks code, password, two-step, recovery codes and done", async () => {
    const user = userEvent.setup();
    const service = mockService();
    const onGoToSignIn = vi.fn();
    renderScreen(service, onGoToSignIn);

    await redeemAndSetPassword(user);
    expect(service.redeemCode).toHaveBeenCalledWith(
      "a@lab.test",
      "K7M2P-9QX4D",
    );
    expect(
      await screen.findByRole("img", { name: /QR code/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Digit 1"));
    await user.paste("123456");

    expect(await screen.findByText("AAAA1111")).toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Continue" });
    expect(next).toBeDisabled();
    expect(service.complete).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox"));
    await user.click(next);

    expect(await screen.findByText("You are all set")).toBeInTheDocument();
    expect(onGoToSignIn).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Go to sign in" }));
    expect(onGoToSignIn).toHaveBeenCalledTimes(1);
  });

  it("drops the skip option once the server says the role needs it", async () => {
    const user = userEvent.setup();
    const service = mockService();
    vi.mocked(service.complete).mockRejectedValueOnce(
      new EnrollError(400, "totp_required"),
    );
    renderScreen(service);

    await redeemAndSetPassword(user);
    await user.click(
      await screen.findByRole("button", { name: "Skip for now" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your role requires two-step verification",
    );
    expect(
      screen.queryByRole("button", { name: "Skip for now" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Digit 1")).toBeInTheDocument();
  });

  it("never offers skip to a mandatory two-step role", async () => {
    const user = userEvent.setup();
    renderScreen(mockService(true, true));

    await redeemAndSetPassword(user);
    expect(await screen.findByLabelText("Digit 1")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Skip for now" }),
    ).not.toBeInTheDocument();
  });

  it("lets an optional role skip two-step", async () => {
    const user = userEvent.setup();
    const service = mockService();
    renderScreen(service);

    await redeemAndSetPassword(user);
    await user.click(
      await screen.findByRole("button", { name: "Skip for now" }),
    );

    expect(await screen.findByText("You are all set")).toBeInTheDocument();
    expect(service.confirmTotp).not.toHaveBeenCalled();
  });

  it("shows one generic error for a refused code", async () => {
    const user = userEvent.setup();
    const service = mockService();
    vi.mocked(service.redeemCode).mockRejectedValueOnce(
      new EnrollError(400, "invalid_or_expired"),
    );
    renderScreen(service);

    await user.type(screen.getByLabelText("Work email"), "a@lab.test");
    await user.type(screen.getByLabelText("Setup code"), "0000000000");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "do not match a live setup code",
    );
  });

  it("returns to the code step when the setup session ends", async () => {
    const user = userEvent.setup();
    const service = mockService();
    vi.mocked(service.setPassword).mockRejectedValueOnce(
      new EnrollError(403, ""),
    );
    renderScreen(service);

    await redeemAndSetPassword(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "setup session has ended",
    );
    expect(screen.getByLabelText("Setup code")).toHaveValue("");
  });

  it("takes the link token out of the address and redeems it", async () => {
    const service = mockService();
    window.history.replaceState(null, "", "/enroll#abc.def");
    captureEnrollLink();
    expect(window.location.hash).toBe("");

    renderScreen(service);

    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
    await waitFor(() =>
      expect(service.redeemLink).toHaveBeenCalledWith("abc.def"),
    );
    expect(service.redeemLink).toHaveBeenCalledTimes(1);
  });

  it("sends enrollment calls without cookies, on the session header", async () => {
    const originalFetch = global.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: "ok" }),
    } as unknown as Response);
    global.fetch = fetchMock;

    await enrollService.setPassword(
      {
        token: "sess",
        header: "X-Enrollment-Session",
        needsTotp: false,
        totpMandatory: false,
      },
      PASSWORD,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/enroll/set-password",
      expect.objectContaining({
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          "X-Enrollment-Session": "sess",
        },
      }),
    );
    global.fetch = originalFetch;
  });
});
