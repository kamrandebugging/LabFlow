import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  path.resolve(process.cwd(), "src/theme/tokens.css"),
  "utf8",
);
const darkAt = css.indexOf('[data-theme="dark"]');

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe.each([
  ["light", css.slice(0, darkAt)],
  ["dark", css.slice(darkAt)],
])("range band colours, %s theme", (_theme, block) => {
  const token = (name: string): string => {
    const hex = new RegExp(`--range-${name}:\\s*(#[0-9a-f]{6})`).exec(
      block,
    )?.[1];
    if (!hex) throw new Error(`--range-${name} is missing`);
    return hex;
  };

  it.each(["normal", "outside", "critical"])(
    "keeps the text readable on %s",
    (band) => {
      const [light, dark] = [luminance(token(band)), luminance(token("text"))];
      expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
      // Neither washed out nor heavy: a mid tone in both themes.
      expect(light).toBeGreaterThan(0.2);
      expect(light).toBeLessThan(0.7);
    },
  );
});
