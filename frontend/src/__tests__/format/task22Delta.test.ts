import { describe, expect, it } from "vitest";

import { deltaIsNoise } from "../../lib/format";

// Task 22: "↑ 11,350% vs (8)" is noise; screens show the absolute change.
describe("deltaIsNoise (task 22)", () => {
  it("flags huge percentages from a tiny baseline", () => {
    expect(deltaIsNoise(11350)).toBe(true);
    expect(deltaIsNoise(-600)).toBe(true);
  });
  it("keeps normal percentages", () => {
    expect(deltaIsNoise(42)).toBe(false);
    expect(deltaIsNoise(null)).toBe(false);
  });
});
