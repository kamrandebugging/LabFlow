import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { LanguageSwitcher } from "../../components/LanguageSwitcher";

describe("Staff screens type and language toggle contrast", () => {
  it("sets the design font on the Staff page and its dialogs", () => {
    const css = readFileSync(
      resolve(__dirname, "../../features/staff/StaffScreen.module.css"),
      "utf8",
    ).replace(/\r\n/g, "\n");

    expect(css).toContain(
      ".page,\n.modalBackdrop {\n  font-family: var(--font-body);",
    );
  });

  it("draws the inactive language in a shade that meets 4.5:1", () => {
    render(<LanguageSwitcher compact />);

    // slate-500 on slate-100 is 4.34:1.
    const inactive = screen.getByRole("button", { name: "اردو" });
    expect(inactive).toHaveClass("text-slate-600");
    expect(inactive).not.toHaveClass("text-slate-500");
  });

  it("colours the active language from the theme, not a fixed dark teal", () => {
    render(<LanguageSwitcher compact />);

    expect(screen.getByRole("button", { name: "English" })).toHaveClass(
      "text-[var(--color-brand)]",
    );
  });

  it("keeps toasts centred in Urdu", () => {
    const css = readFileSync(
      resolve(
        __dirname,
        "../../features/results/ResultsNotifications.module.css",
      ),
      "utf8",
    );
    const region = css.slice(css.indexOf(".toastRegion {")).split("}")[0];

    expect(region).toContain("left: 50%;");
    expect(region).not.toContain("inset-inline-start");
  });

  it("keeps the 2FA set-up screen readable on its light panels in dark mode", () => {
    // Dark mode recolours slate text and white backgrounds, not teal or amber.
    const source = readFileSync(
      resolve(__dirname, "../../features/auth/TenantEnrollScreen.tsx"),
      "utf8",
    );

    expect(source).toContain(
      '<strong className="font-semibold text-teal-950">',
    );
    expect(source).not.toMatch(/bg-white[^"]*text-amber/);
  });
});
