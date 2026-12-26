/**
 * Component & Integration tests for LabFlow Screen 01: Staff Login
 * Specification: docs/screen-pack/01-staff-login.html, Doc 07 §5.1
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  StaffLoginScreen,
  type StaffLoginScreenProps,
} from "@/features/auth/StaffLoginScreen";
import { defaultAuthService } from "@/features/auth/authService";
import type { AuthService, AuthUser } from "@/features/auth/types";
import { ThemeProvider } from "@/theme/ThemeProvider";
import i18n from "@/i18n";

describe("Screen 01: Staff Login (01-staff-login.html & Doc 07 §5.1)", () => {
  const mockUser: AuthUser = {
    id: "usr_1001",
    name: "Dr. Ali Raza",
    role: "pathologist",
    branch_ids: ["br_lahore_01"],
  };

  const createMockAuthService = (): AuthService => ({
    login: vi.fn(),
    verifyTotp: vi.fn(),
    logout: vi.fn(),
  });

  let mockAuthService: AuthService;
  const mockOnSuccess = vi.fn();
  const mockOnTotpRequired = vi.fn();

  const renderLogin = (props: Partial<StaffLoginScreenProps> = {}) =>
    render(
      <ThemeProvider>
        <StaffLoginScreen
          authService={mockAuthService}
          onSuccess={mockOnSuccess}
          onTotpRequired={mockOnTotpRequired}
          {...props}
        />
      </ThemeProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthService = createMockAuthService();
    void i18n.changeLanguage("en");
  });

  describe("UI Rendering and Compliance Elements", () => {
    it("renders the mint slab with language and theme controls", () => {
      renderLogin();

      expect(screen.getByText("Software by LabFlow")).toBeInTheDocument();
      expect(screen.queryByText(/LIS v4\.2/i)).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Switch to dark theme/i }),
      ).toBeInTheDocument();
    });

    it("names the lab and city without an invented node badge", () => {
      renderLogin({ tenantName: "City Diagnostic Lab", city: "Lahore" });

      expect(screen.getByText("Lahore")).toBeInTheDocument();
      expect(
        screen.getByText(/Sign in to City Diagnostic Lab\./),
      ).toBeInTheDocument();
      expect(screen.queryByText(/PK-[A-Z]{3}-0\d/)).not.toBeInTheDocument();
      expect(screen.getByText("Staff sign in")).toBeInTheDocument();
    });

    it("renders form inputs for email and password with labels", () => {
      renderLogin();

      const emailInput = screen.getByLabelText(/Email/i);
      expect(emailInput).toBeInTheDocument();
      expect(emailInput).toHaveAttribute("type", "email");
      expect(emailInput).toHaveAttribute("required");

      const passwordInput = screen.getByLabelText(/^Password/i);
      expect(passwordInput).toBeInTheDocument();
      expect(passwordInput).toHaveAttribute("type", "password");
      expect(passwordInput).toHaveAttribute("required");

      expect(
        screen.getByRole("button", { name: /Sign in/i }),
      ).toBeInTheDocument();
    });
  });

  describe("Password Visibility Toggle", () => {
    it("toggles password field between password and text type", async () => {
      const user = userEvent.setup();
      renderLogin();

      const passwordInput = screen.getByLabelText(/^Password/i);
      const toggleBtn = screen.getByRole("button", {
        name: /Toggle password visibility/i,
      });

      expect(passwordInput).toHaveAttribute("type", "password");

      await user.click(toggleBtn);
      expect(passwordInput).toHaveAttribute("type", "text");

      await user.click(toggleBtn);
      expect(passwordInput).toHaveAttribute("type", "password");
    });
  });

  describe("Language Toggle (English / Urdu)", () => {
    it("renders language switcher and triggers language change", async () => {
      const user = userEvent.setup();
      const changeLanguageSpy = vi.spyOn(i18n, "changeLanguage");

      renderLogin();

      const urduBtn = screen.getByRole("button", { name: /اردو/i });
      const englishBtn = screen.getByRole("button", { name: /English/i });

      expect(urduBtn).toBeInTheDocument();
      expect(englishBtn).toBeInTheDocument();

      await user.click(urduBtn);
      expect(changeLanguageSpy).toHaveBeenCalledWith("ur");
      await waitFor(() => {
        expect(document.documentElement.dir).toBe("rtl");
        expect(document.documentElement.lang).toBe("ur");
        expect(window.localStorage.getItem("labflow.lang")).toBe("ur");
        expect(screen.getByText("پاس ورڈ")).toBeInTheDocument();
      });

      await user.click(englishBtn);
      expect(changeLanguageSpy).toHaveBeenCalledWith("en");
      await waitFor(() => {
        expect(document.documentElement.dir).toBe("ltr");
        expect(window.localStorage.getItem("labflow.lang")).toBe("en");
      });
    });
  });

  describe("Forgot password", () => {
    it("opens the existing forgot-password chooser", async () => {
      const user = userEvent.setup();
      renderLogin();

      await user.click(
        screen.getByRole("button", { name: "Forgot password?" }),
      );

      expect(await screen.findByRole("dialog")).toBeInTheDocument();
    });
  });

  describe("Form Validation", () => {
    it("prevents form submission when email or password is empty", async () => {
      const user = userEvent.setup();
      renderLogin();

      const submitBtn = screen.getByRole("button", { name: /Sign in/i });
      await user.click(submitBtn);

      expect(mockAuthService.login).not.toHaveBeenCalled();
    });
  });

  describe("Credential Submission and Transitions", () => {
    it("submits valid credentials to auth service and calls onSuccess on direct login", async () => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockResolvedValueOnce({
        totpRequired: false,
        session: {
          access: "jwt_token_sample",
          expires_in: 900,
          user: mockUser,
        },
      });

      renderLogin();

      const emailInput = screen.getByLabelText(/Email/i);
      const passwordInput = screen.getByLabelText(/^Password/i);
      const submitBtn = screen.getByRole("button", { name: /Sign in/i });

      await user.type(emailInput, "staff@citylab.pk");
      await user.type(passwordInput, "ValidPassword123!");
      await user.click(submitBtn);

      expect(mockAuthService.login).toHaveBeenCalledWith({
        email: "staff@citylab.pk",
        password: "ValidPassword123!",
      });

      await waitFor(() => {
        expect(mockOnSuccess).toHaveBeenCalledWith(
          expect.objectContaining({
            access: "jwt_token_sample",
            user: mockUser,
          }),
        );
      });
      expect(mockOnTotpRequired).not.toHaveBeenCalled();
    });

    it("still succeeds the login call when TOTP enrolment is missing (mandatory-TOTP blocking is TenantLayout's job, not login's — 10 Dec 2026 decision, replaces old D2)", async () => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockResolvedValueOnce({
        totpRequired: false,
        totpEnrollmentRequired: true,
        session: {
          access: "jwt_no_totp",
          expires_in: 900,
          user: { ...mockUser, totp_enabled: false },
        },
      });

      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "staff@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "ValidPassword123!");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      await waitFor(() => {
        expect(mockOnSuccess).toHaveBeenCalledWith(
          expect.objectContaining({ access: "jwt_no_totp" }),
        );
      });
    });

    it("triggers onTotpRequired callback when server returns totp_required=true", async () => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockResolvedValueOnce({
        totpRequired: true,
      });

      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "ali.raza@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "CorrectPass123!");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      await waitFor(() => {
        expect(mockOnTotpRequired).toHaveBeenCalledWith("ali.raza@citylab.pk");
      });
      expect(mockOnSuccess).not.toHaveBeenCalled();
    });
  });

  describe("Loading State ('Authenticating...')", () => {
    it("displays 'Signing in…', disables submit button, and shows spinner during request", async () => {
      const user = userEvent.setup();

      let resolvePromise: (value: unknown) => void = () => {};
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      vi.mocked(mockAuthService.login).mockReturnValueOnce(
        pendingPromise as unknown as ReturnType<AuthService["login"]>,
      );

      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "staff@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "Secret123!");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      const submitBtn = screen.getByRole("button", {
        name: /Signing in…/i,
      });
      expect(submitBtn).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();

      resolvePromise({
        totpRequired: false,
        session: { access: "tok", expires_in: 900, user: mockUser },
      });

      await waitFor(() => {
        expect(mockOnSuccess).toHaveBeenCalled();
      });
    });
  });

  describe("Generic Error Handling (Doc 07 §5.1)", () => {
    it.each([
      ["ACCOUNT_LOCKED:3600", /This account is locked.*(1:00:00|59:5\d)/],
      ["RATE_LIMITED:90", /Too many attempts\. Try again in 1:(30|29)/],
    ])("shows the wait and disables submit for %s", async (thrown, text) => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockRejectedValueOnce(new Error(thrown));
      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "a@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "whatever-pass");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(screen.getByRole("button", { name: /Sign in/i })).toBeDisabled();
    });

    it("does not call an unreachable server a wrong password", async () => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockRejectedValueOnce(
        new TypeError("Failed to fetch"),
      );
      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "a@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "whatever-pass");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /temporarily unavailable/i,
      );
    });

    it("displays exact generic error message on 401 or invalid credentials without leaking reason", async () => {
      const user = userEvent.setup();
      vi.mocked(mockAuthService.login).mockRejectedValueOnce(
        new Error("401 invalid_credentials"),
      );

      renderLogin();

      await user.type(screen.getByLabelText(/Email/i), "wrong@citylab.pk");
      await user.type(screen.getByLabelText(/^Password/i), "WrongPassword");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      const errorNotice = await screen.findByRole("alert");
      expect(errorNotice).toBeInTheDocument();
      expect(errorNotice).toHaveTextContent(
        "Email, password or code is not correct",
      );

      const submitBtn = screen.getByRole("button", { name: /Sign in/i });
      expect(submitBtn).toBeEnabled();
    });

    it("says the lab is suspended, on arrival and on a refused sign-in", async () => {
      const suspended = /This lab is suspended\. Nobody can sign in/;
      window.history.replaceState(null, "", "/login?reason=tenant_suspended");
      const { unmount } = renderLogin();
      expect(screen.getByRole("status")).toHaveTextContent(suspended);
      unmount();

      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json(
            { error: { code: "tenant_suspended" } },
            { status: 403 },
          ),
        ),
      );
      renderLogin({ authService: defaultAuthService });
      const user = userEvent.setup();
      await user.type(screen.getByLabelText(/Email/i), "owner@lab.test");
      await user.type(screen.getByLabelText(/^Password/i), "whatever-it-is");
      await user.click(screen.getByRole("button", { name: /Sign in/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(suspended);
      vi.unstubAllGlobals();
    });

    it("displays session expired banner when reason=session_expired query param is present", () => {
      const origLocation = window.location;
      Object.defineProperty(window, "location", {
        value: new URL("http://localhost/login?reason=session_expired"),
        writable: true,
        configurable: true,
      });

      renderLogin();

      expect(
        screen.getByText(/Your session has expired\. Please sign in again\./i),
      ).toBeInTheDocument();

      Object.defineProperty(window, "location", {
        value: origLocation,
        writable: true,
        configurable: true,
      });
    });
  });
});
