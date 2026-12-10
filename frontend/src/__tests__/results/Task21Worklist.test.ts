import { describe, expect, it } from "vitest";

import { formatCollected } from "../../features/results/worklistFormat";

// Task 21: a 10-day-old sample must not show only "10:30".
describe("formatCollected (task 21)", () => {
  const now = new Date("2026-12-10T12:00:00+05:00");

  it("shows only the time for today's samples", () => {
    expect(formatCollected("2026-12-10T10:30:00+05:00", now)).toBe("10:30");
  });

  it("shows the date for older samples", () => {
    expect(formatCollected("2026-11-30T10:30:00+05:00", now)).toBe(
      "30 Nov, 10:30",
    );
  });
});
