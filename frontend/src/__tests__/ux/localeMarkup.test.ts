import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = resolve(process.cwd(), "src");

function markedKeys(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return /<\/?[a-z]+>/.test(node) ? [prefix] : [];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
    markedKeys(v, prefix ? `${prefix}.${k}` : k),
  );
}

describe("translations with markup", () => {
  it("are only shown through <Trans>, because t() prints the tags", () => {
    const source = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"))
      .map((f) => readFileSync(join(SRC, f), "utf8"))
      .join("\n");
    const wrong: string[] = [];
    for (const lang of ["en", "ur"]) {
      const dir = join(SRC, "locales", lang);
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
        const ns = basename(file, ".json");
        const data: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
        for (const key of markedKeys(data)) {
          const name = `${ns}:${key}`.replace(/\./g, "\\.");
          if (new RegExp(`\\bt\\(\\s*["'\`]${name}["'\`]`).test(source))
            wrong.push(`${lang} ${ns}:${key}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
