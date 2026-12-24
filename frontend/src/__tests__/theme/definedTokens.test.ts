import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((file) => file.replace(/\\/g, "/"))
  .filter((file) => /\.(css|tsx?)$/.test(file) && !file.includes("__tests__"));

/**
 * A `var()` whose name nobody defines is not an error in the browser: the
 * whole declaration is dropped, so a colour, radius or shadow just goes
 * missing. This is how the partner and ledger screens lost their status tints.
 */
describe("design tokens", () => {
  it("defines every custom property the stylesheets use", () => {
    const defined = new Set<string>();
    const used = new Map<string, string>();

    for (const file of files) {
      const source = readFileSync(path.join(SRC, file), "utf8");
      for (const [, name = ""] of source.matchAll(
        /(--[\w-]+)["']?(?: as string)?\]?\s*:/g,
      )) {
        defined.add(name);
      }
      // The platform console still carries pre-Veyla shadows.
      if (file.includes("/platform/")) continue;
      for (const [, name = ""] of source.matchAll(/var\((--[\w-]+)\s*[,)]/g)) {
        used.set(name, file);
      }
    }

    const missing = [...used].filter(([name]) => !defined.has(name));
    expect(missing).toEqual([]);
  });
});
