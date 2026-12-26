import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { ReferenceRangesManager } from "../../features/catalog/ReferenceRangesManager";
import type { ReferenceRange } from "../../features/catalog/types";
import { day, makeRange, makeService } from "./catalogFixtures";

// AST after its critical limits were set: two rows in use since today, and the
// two rows they replaced.
const activeF = makeRange({
  id: "act-f",
  sex: "F",
  effective_from: day(),
  created_at: `${day()}T08:00:00Z`,
});
const activeM = makeRange({
  id: "act-m",
  sex: "M",
  effective_from: day(),
  created_at: `${day()}T08:00:00Z`,
});
const closedOlder = makeRange({
  id: "hist-old",
  sex: "F",
  effective_from: day(-40),
  effective_to: day(-2),
});
const closedNewer = makeRange({
  id: "hist-new",
  sex: "M",
  effective_from: day(-40),
  effective_to: day(-1),
  critical_high: "500.000",
});
const ALL = [activeF, activeM, closedOlder, closedNewer];

function renderRanges(rows: ReferenceRange[]): void {
  render(
    <ReferenceRangesManager
      testId="t-acth"
      testCode="AST"
      service={makeService({
        listTestRanges: vi.fn().mockResolvedValue(rows),
      })}
    />,
  );
}

async function openHistory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Past ranges (2)" }),
  );
  return screen.findByRole("dialog", { name: "Past ranges: AST" });
}

describe("Ranges in use and past ranges", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("lists and counts only the ranges in use", async () => {
    renderRanges(ALL);
    expect(await screen.findByTestId("range-row-act-f")).toBeInTheDocument();
    expect(screen.getByTestId("range-row-act-m")).toBeInTheDocument();
    expect(screen.getByText(/2 ranges\./)).toBeInTheDocument();
    expect(screen.queryByTestId("range-row-hist-old")).not.toBeInTheDocument();
    expect(screen.queryByTestId("range-row-hist-new")).not.toBeInTheDocument();
  });

  it("shows past ranges newest first, for reading only", async () => {
    const user = userEvent.setup();
    renderRanges(ALL);
    const dialog = await openHistory(user);
    const rows = within(dialog).getAllByTestId(/^history-row-/);
    expect(rows.map((row) => row.dataset.testid)).toEqual([
      "history-row-hist-new",
      "history-row-hist-old",
    ]);
    // The only button is the one that closes it.
    expect(within(dialog).getAllByRole("button")).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Critical high above 500 pg/mL");
    expect(rows[1]).toHaveTextContent("No critical limits set.");
  });

  it("goes back to the ranges when it is closed", async () => {
    const user = userEvent.setup();
    renderRanges(ALL);
    const dialog = await openHistory(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Close past ranges" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("range-row-act-f")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Past ranges (2)" }),
    ).toHaveFocus();
  });

  it("keeps Escape to itself, so the ranges behind it stay open", async () => {
    const user = userEvent.setup();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    try {
      renderRanges(ALL);
      await openHistory(user);
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(behind).not.toHaveBeenCalled();
      await user.keyboard("{Escape}");
      expect(behind).toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", behind);
    }
  });

  it("offers no history when nothing was ever replaced", async () => {
    renderRanges([activeF, activeM]);
    await screen.findByTestId("range-row-act-f");
    expect(
      screen.queryByRole("button", { name: /Past ranges/ }),
    ).not.toBeInTheDocument();
  });
});
