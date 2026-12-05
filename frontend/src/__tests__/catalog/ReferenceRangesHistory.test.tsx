import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ReferenceRangesManager } from "../../features/catalog/ReferenceRangesManager";
import type { ReferenceRange } from "../../features/catalog/types";

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function range(overrides: Partial<ReferenceRange>): ReferenceRange {
  return {
    id: "range-x",
    test_id: "test-001",
    sex: "B",
    age_min_days: 6570,
    age_max_days: null,
    low: "8.000",
    high: "48.000",
    critical_low: null,
    critical_high: null,
    unit: "U/L",
    effective_from: isoDaysAgo(300),
    effective_to: null,
    created_at: `${isoDaysAgo(300)}T00:00:00Z`,
    updated_at: `${isoDaysAgo(300)}T00:00:00Z`,
    ...overrides,
  };
}

// AST after critical-value seeding: 2 active rows (since today) + 2 rows
// closed by the supersede backfill (windows ended in the past).
const activeF = range({ id: "act-f", sex: "F", effective_from: isoDaysAgo(0) });
const activeM = range({ id: "act-m", sex: "M", effective_from: isoDaysAgo(0) });
const closedOlder = range({
  id: "hist-old",
  sex: "F",
  effective_from: isoDaysAgo(40),
  effective_to: isoDaysAgo(2),
});
const closedNewer = range({
  id: "hist-new",
  sex: "M",
  effective_from: isoDaysAgo(40),
  effective_to: isoDaysAgo(1),
  critical_high: "500.000",
});

function renderManager(rows: ReferenceRange[]) {
  const service = {
    listTestRanges: vi.fn().mockResolvedValue(rows),
    createTestRange: vi.fn(),
    updateTestRange: vi.fn(),
  };
  render(
    <ReferenceRangesManager
      testId="test-001"
      testCode="AST"
      service={service as never}
    />,
  );
  return service;
}

describe("LAB-CRIT — active list vs history popup", () => {
  it("main modal lists only active ranges and counts them", async () => {
    renderManager([activeF, activeM, closedOlder, closedNewer]);

    await screen.findByTestId(`range-row-${activeF.id}`);
    expect(
      screen.getByText(/2 defined range\(s\)/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`range-row-${activeM.id}`)).toBeInTheDocument();
    // Closed rows are not rendered as apparent duplicates.
    expect(
      screen.queryByTestId(`range-row-${closedOlder.id}`),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId(`range-row-${closedNewer.id}`),
    ).not.toBeInTheDocument();
  });

  it("History button shows the closed count and opens a read-only popup", async () => {
    const user = userEvent.setup();
    renderManager([activeF, activeM, closedOlder, closedNewer]);

    const trigger = await screen.findByRole("button", {
      name: /history \(2\)/i,
    });
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", {
      name: /range history for ast/i,
    });
    expect(
      within(dialog).getByRole("heading", { name: /range history/i }),
    ).toBeInTheDocument();

    const cards = within(dialog).getAllByTestId(/history-row-/);
    expect(cards).toHaveLength(2);
    // Newest closed window first.
    expect(cards[0]).toHaveAttribute(
      "data-testid",
      `history-row-${closedNewer.id}`,
    );

    // Read-only: no Set/Edit critical or Retire anywhere on history rows.
    expect(
      within(dialog).queryByRole("button", { name: /critical/i }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /retire/i }),
    ).not.toBeInTheDocument();

    // Boundaries rendered: the closed row with a critical shows it, the
    // other reads "No critical set".
    expect(within(dialog).getByText(/No critical set/i)).toBeInTheDocument();
    expect(
      within(cards[0] as HTMLElement).getByText(/– – 500\.000|– – 500/),
    ).toBeInTheDocument();
  });

  it("closing history with X returns to the ranges modal underneath", async () => {
    const user = userEvent.setup();
    renderManager([activeF, activeM, closedOlder, closedNewer]);

    await user.click(
      await screen.findByRole("button", { name: /history \(2\)/i }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: /range history for ast/i,
    });
    await user.click(
      within(dialog).getByRole("button", { name: /close range history/i }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: /range history/i }),
      ).not.toBeInTheDocument(),
    );
    // Parent modal content is still there.
    expect(screen.getByTestId(`range-row-${activeF.id}`)).toBeInTheDocument();
  });

  it("Escape closes only the history popup, not the parent modal", async () => {
    const user = userEvent.setup();
    // Stand-in for the parent ranges-modal window keydown (bubble phase):
    // it must NOT fire while the history popup owns Escape.
    const parentEscapeSpy = vi.fn();
    window.addEventListener("keydown", parentEscapeSpy);
    try {
      renderManager([activeF, activeM, closedOlder, closedNewer]);
      await user.click(
        await screen.findByRole("button", { name: /history \(2\)/i }),
      );
      await screen.findByRole("dialog", { name: /range history for ast/i });

      await user.keyboard("{Escape}");

      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: /range history/i }),
        ).not.toBeInTheDocument(),
      );
      expect(parentEscapeSpy).not.toHaveBeenCalled();
      expect(screen.getByTestId(`range-row-${activeF.id}`)).toBeInTheDocument();

      // Once history is closed, Escape reaches the parent handler again.
      await user.keyboard("{Escape}");
      expect(parentEscapeSpy).toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", parentEscapeSpy);
    }
  });

  it("no History button when nothing was ever superseded (ACTH case)", async () => {
    renderManager([activeF, activeM]);
    await screen.findByTestId(`range-row-${activeF.id}`);
    expect(
      screen.queryByRole("button", { name: /history/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/2 defined range\(s\)/i),
    ).toBeInTheDocument();
  });
});
