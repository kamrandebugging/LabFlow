import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiRequest, ApiError, onboardingReasonForCode } from "@/lib/apiClient";
import { useAuthStore } from "@/features/auth/authStore";

/**
 * Regression for the "Something went wrong" dashboard bug: a session whose
 * access token never carried onboarding state (minted before the TOTP rule
 * existed, or outliving a TOTP reset) must learn it from the 403 itself, not
 * only from /login or /auth/refresh — see apps/accounts/authentication.py.
 */
describe("onboarding-incomplete 403 routing", () => {
  const origLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clear();
    Object.defineProperty(window, "location", {
      value: {
        pathname: "/patients",
        search: "",
        href: "http://localhost/patients",
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      value: origLocation,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("flips totp_enabled to false on a totp_enrollment_required 403, so the existing gate redirects to enrolment", async () => {
    useAuthStore.getState().setSession("stale_token", {
      id: "owner-1",
      role: "owner",
      branch_ids: ["br-1"],
      must_change_password: false,
      totp_enabled: true,
    });

    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "totp_enrollment_required", message: "Enrol 2FA" },
        }),
        { status: 403 },
      ),
    );

    await expect(apiRequest("/patients", { session: "staff" })).rejects.toThrow(
      ApiError,
    );

    expect(useAuthStore.getState().user?.totp_enabled).toBe(false);
  });

  it("flips must_change_password to true on a password_change_required 403, so the existing gate blocks with the forced-change screen", async () => {
    useAuthStore.getState().setSession("stale_token", {
      id: "owner-1",
      role: "owner",
      branch_ids: ["br-1"],
      must_change_password: false,
      totp_enabled: true,
    });

    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "password_change_required", message: "Change it" },
        }),
        { status: 403 },
      ),
    );

    await expect(apiRequest("/invoices", { session: "staff" })).rejects.toThrow(
      ApiError,
    );

    expect(useAuthStore.getState().user?.must_change_password).toBe(true);
  });

  it("leaves the user untouched for an unrelated 403 (e.g. forbidden)", async () => {
    useAuthStore.getState().setSession("stale_token", {
      id: "owner-1",
      role: "owner",
      branch_ids: ["br-1"],
      must_change_password: false,
      totp_enabled: true,
    });

    global.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: "forbidden", message: "No." } }),
          { status: 403 },
        ),
      );

    await expect(apiRequest("/catalog", { session: "staff" })).rejects.toThrow(
      ApiError,
    );

    expect(useAuthStore.getState().user?.must_change_password).toBe(false);
    expect(useAuthStore.getState().user?.totp_enabled).toBe(true);
  });

  it("onboardingReasonForCode only recognises the two onboarding codes", () => {
    expect(onboardingReasonForCode("totp_enrollment_required")).toBe(
      "totp_enrollment_required",
    );
    expect(onboardingReasonForCode("password_change_required")).toBe(
      "password_change_required",
    );
    expect(onboardingReasonForCode("forbidden")).toBeNull();
    expect(onboardingReasonForCode(null)).toBeNull();
  });
});
