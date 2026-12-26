import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeToggle } from "../../components/ui/ThemeToggle";
import { ThemeProvider } from "../../theme/ThemeProvider";

const isDark = (): boolean =>
  document.documentElement.getAttribute("data-theme") === "dark";

function openAt(path: string): void {
  window.history.replaceState(null, "", path);
  render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Theme of the console and of the labs' app", () => {
  it("follows a dark computer in the console only", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("dark"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    openAt("/platform/overview");
    expect(isDark()).toBe(true);
  });

  it("leaves a lab light on a dark computer", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("dark"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    openAt("/login");
    expect(isDark()).toBe(false);
  });

  it("remembers the console's choice without touching a lab's", async () => {
    openAt("/platform/overview");
    await userEvent.click(screen.getByRole("button", { name: "Dark theme" }));
    expect(isDark()).toBe(true);
    expect(window.localStorage.getItem("labflow.console-theme")).toBe("dark");
    expect(window.localStorage.getItem("labflow.theme")).toBeNull();
  });
});
