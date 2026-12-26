import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { TestCatalogScreen } from "../../features/catalog/TestCatalogScreen";
import { TestPanelsScreen } from "../../features/catalog/TestPanelsScreen";
import { makeRange, makeService } from "./catalogFixtures";

const CATALOG = path.resolve(process.cwd(), "src/features/catalog");

function filesUnder(folder: string, extension: string): string[] {
  return fs
    .readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(extension))
    .map((name) => path.join(folder, name));
}

describe("Catalog design rules", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ur");
    document.documentElement.setAttribute("data-theme", "dark");
  });

  afterEach(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.removeAttribute("data-theme");
  });

  it("takes every colour from the tokens", () => {
    const files = filesUnder(CATALOG, ".css");
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const css = fs.readFileSync(file, "utf8");
      expect(css, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css, file).not.toMatch(/\b(rgba?|hsla?)\(/i);
    }
    for (const file of filesUnder(CATALOG, ".tsx")) {
      expect(fs.readFileSync(file, "utf8"), file).not.toMatch(/indigo/);
    }
  });

  it("shows the tests screen and its ranges in Urdu", async () => {
    const user = userEvent.setup();
    render(
      <TestCatalogScreen
        service={makeService({
          listTestRanges: () =>
            Promise.resolve([makeRange({ critical_low: "3.000" })]),
        })}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "ٹیسٹ کیٹلاگ" }),
    ).toBeInTheDocument();
    await screen.findByText("ACTH");
    expect(document.body).not.toHaveTextContent("Test catalog");
    // No key was left untranslated.
    expect(document.body).not.toHaveTextContent(/(catalog|ranges|panels)\.\w/);

    await user.click(
      screen.getAllByRole("button", { name: /^رینجز/ })[0] as HTMLElement,
    );
    const range = await screen.findByTestId("range-row-range-001");
    expect(range).toHaveTextContent("کریٹیکل کم");
    // Numbers, units and dates keep their own order inside Urdu.
    expect(range.querySelector('bdi[dir="ltr"]')).toHaveTextContent("3 pg/mL");
    expect(range.textContent).toMatch(/\u2066\d{2} \w{3} \d{4}\u2069/);
  });

  it("shows the panels screen in Urdu", async () => {
    render(<TestPanelsScreen service={makeService()} />);
    await screen.findByTestId("panel-row-LFT");
    expect(document.body).not.toHaveTextContent("Test panels");
    expect(document.body).not.toHaveTextContent(/(catalog|ranges|panels)\.\w/);
  });
});
