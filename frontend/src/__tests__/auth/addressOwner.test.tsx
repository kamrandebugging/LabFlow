import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { forgetAddressOwner } from "../../features/auth/tenantContext";
import { ThemeProvider } from "../../theme/ThemeProvider";

/** Answers as the server does on each kind of address; no one is signed in. */
function serve(status: number, body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const isQuestion = String(url).endsWith("/auth/tenant");
      const code = isQuestion ? status : 401;
      return {
        ok: code < 300,
        status: code,
        json: async () => (isQuestion ? body : {}),
        headers: new Headers(),
      } as unknown as Response;
    }),
  );
}

function open(path: string): void {
  window.history.replaceState(null, "", path);
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const CITY_LAB = { tenant: { id: "1", name: "City Lab", slug: "citylab" } };

describe("What each address shows", () => {
  beforeEach(() => {
    forgetAddressOwner();
    // The public page reveals its sections as they scroll into view.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it.each(["/login", "/", "/platform/login"])(
    "says no lab was found at an address no lab has (%s)",
    async (path) => {
      serve(404, {});
      open(path);
      expect(
        await screen.findByRole("heading", { name: "Lab not found" }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/password/i)).toBeNull();
    },
  );

  it("shows a lab its own sign-in", async () => {
    serve(200, CITY_LAB);
    open("/login");
    expect((await screen.findAllByText(/City Lab/)).length).toBeGreaterThan(0);
  });

  it("shows the public page at the platform's address, with the demo form", async () => {
    serve(200, { tenant: null });
    open("/");
    expect(await screen.findByLabelText("WhatsApp number")).toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute("data-theme", "dark");
  });

  it("has no staff sign-in on the platform's address", async () => {
    serve(200, { tenant: null });
    open("/login");
    expect(
      await screen.findByRole("heading", {
        name: "Sign in at your lab's address",
      }),
    ).toBeInTheDocument();
  });

  it("points an unknown console address at the console, never at a lab", async () => {
    serve(200, { tenant: null });
    open("/platform/nowhere");
    expect(
      await screen.findByRole("link", { name: "Go to platform sign in" }),
    ).toHaveAttribute("href", "/platform/login");
  });
});
