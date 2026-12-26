import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { ReferenceRangesManager } from "../../features/catalog/ReferenceRangesManager";
import type { catalogService } from "../../features/catalog/catalogService";
import type { ReferenceRange } from "../../features/catalog/types";
import { codedError, day, makeRange, makeService } from "./catalogFixtures";

const HB = makeRange({
  sex: "F",
  low: "12.000",
  high: "15.500",
  unit: "g/dL",
});

function renderRanges(
  rows: ReferenceRange[],
  overrides: Partial<typeof catalogService> = {},
): typeof catalogService {
  const service = makeService({
    listTestRanges: vi.fn().mockResolvedValue(rows),
    ...overrides,
  });
  render(
    <ReferenceRangesManager
      testId="t-acth"
      testCode="HB"
      testUnit="g/dL"
      service={service}
    />,
  );
  return service;
}

const card = (id: string) => screen.findByTestId(`range-row-${id}`);

describe("Editing normal ranges", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("names the patients and every limit with its unit", async () => {
    renderRanges([
      makeRange({ ...HB, critical_low: "7.000", critical_high: "20.000" }),
    ]);
    const range = await card(HB.id);
    expect(
      within(range).getByRole("heading", { name: "Female, 18 years and over" }),
    ).toBeInTheDocument();
    expect(
      within(within(range).getByRole("list"))
        .getAllByRole("listitem")
        .map((zone) => zone.textContent),
    ).toEqual([
      "Critical low below 7 g/dL",
      "Low below 12 g/dL",
      "Normal 12 – 15.5 g/dL",
      "High above 15.5 g/dL",
      "Critical high above 20 g/dL",
    ]);
  });

  it("saves only the critical limits, and shows the replacement once", async () => {
    const user = userEvent.setup();
    // A PATCH supersedes: the replacement has a new id, the old row is closed.
    const next = {
      ...HB,
      id: "range-002",
      critical_low: "6.500",
      effective_from: day(),
      created_at: `${day()}T09:00:00Z`,
    };
    const service = renderRanges([], {
      listTestRanges: vi
        .fn()
        .mockResolvedValueOnce([HB])
        .mockResolvedValue([next, { ...HB, effective_to: day(-1) }]),
      updateTestRange: vi.fn().mockResolvedValue(next),
    });
    await user.click(
      within(await card(HB.id)).getByRole("button", {
        name: /^Add critical limits/,
      }),
    );
    await user.type(screen.getByLabelText("Critical below"), "6.500");
    await user.click(
      screen.getByRole("button", { name: "Save critical limits" }),
    );

    expect(service.updateTestRange).toHaveBeenCalledWith("t-acth", HB.id, {
      critical_low: "6.500",
      critical_high: null,
    });
    expect(await card("range-002")).toHaveTextContent("below 6.5 g/dL");
    expect(screen.queryByTestId(`range-row-${HB.id}`)).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /^Edit critical limits/ }),
    ).toHaveLength(1);
    expect(
      await screen.findByRole("button", { name: "Past ranges (1)" }),
    ).toBeInTheDocument();
  });

  it("refuses critical limits in the wrong order before sending them", async () => {
    const user = userEvent.setup();
    const service = renderRanges([HB]);
    await user.click(
      within(await card(HB.id)).getByRole("button", {
        name: /^Add critical limits/,
      }),
    );
    await user.type(screen.getByLabelText("Critical below"), "20");
    await user.type(screen.getByLabelText("Critical above"), "7");
    await user.click(
      screen.getByRole("button", { name: "Save critical limits" }),
    );
    expect(
      screen.getByText(/upper critical limit cannot be less/),
    ).toBeInTheDocument();
    expect(service.updateTestRange).not.toHaveBeenCalled();
  });

  it("keeps what was typed when the server finds an overlap", async () => {
    const user = userEvent.setup();
    renderRanges([HB], {
      createTestRange: vi
        .fn()
        .mockRejectedValue(codedError("overlapping_range")),
    });
    await card(HB.id);
    await user.click(screen.getByRole("button", { name: "Add a range" }));
    expect(screen.getByLabelText("Unit")).toHaveValue("g/dL");
    // The clash is visible before saving, by name.
    expect(
      screen.getByText(/already covers some of these patients: Female, 18/),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("Lowest normal"), "8.5");
    await user.click(screen.getByRole("button", { name: "Save range" }));
    expect(
      await screen.findByText(/another range covers the same patients/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Lowest normal")).toHaveValue("8.5");
  });

  it("offers one press to end a range the day before the next one starts", async () => {
    const user = userEvent.setup();
    const service = renderRanges([HB], {
      createTestRange: vi.fn().mockResolvedValue({ ...HB, id: "range-child" }),
    });
    await card(HB.id);
    await user.click(screen.getByRole("button", { name: "Add a range" }));
    await user.click(screen.getByRole("radio", { name: "Female" }));
    await user.type(screen.getByLabelText(/^To age \(optional\)/), "18");
    await user.type(screen.getByLabelText("Lowest normal"), "11");
    await user.type(screen.getByLabelText("Highest normal"), "14");
    await user.click(
      screen.getByRole("button", { name: "End it one day earlier" }),
    );
    await user.click(screen.getByRole("button", { name: "Save range" }));
    await waitFor(() =>
      expect(service.createTestRange).toHaveBeenCalledWith("t-acth", {
        sex: "F",
        age_min_days: 0,
        age_max_days: 6569,
        low: "11",
        high: "14",
        critical_low: null,
        critical_high: null,
        unit: "g/dL",
        effective_from: day(),
        effective_to: null,
      }),
    );
  });

  it("asks once before it saves a range without any number", async () => {
    const user = userEvent.setup();
    const service = renderRanges([], {
      createTestRange: vi
        .fn()
        .mockResolvedValue(makeRange({ low: null, high: null })),
    });
    await screen.findByText("No normal range yet");
    await user.click(screen.getByRole("button", { name: "Add a range" }));
    const save = screen.getByRole("button", { name: "Save range" });
    await user.click(save);
    expect(screen.getByText(/No numbers entered/)).toBeInTheDocument();
    expect(service.createTestRange).not.toHaveBeenCalled();
    await user.click(save);
    expect(service.createTestRange).toHaveBeenCalledTimes(1);
  });

  it("sends only what changed when a range is edited", async () => {
    const user = userEvent.setup();
    const service = renderRanges([HB], {
      updateTestRange: vi.fn().mockResolvedValue({ ...HB, id: "range-002" }),
    });
    await user.click(
      within(await card(HB.id)).getByRole("button", { name: /^Edit range/ }),
    );
    const save = screen.getByRole("button", { name: "Save range" });
    await user.click(save);
    expect(
      screen.getByText("Nothing has been changed yet."),
    ).toBeInTheDocument();
    const high = screen.getByLabelText("Highest normal");
    await user.clear(high);
    await user.type(high, "16");
    await user.click(save);
    await waitFor(() =>
      expect(service.updateTestRange).toHaveBeenCalledWith("t-acth", HB.id, {
        high: "16",
        effective_from: day(),
      }),
    );
  });

  it("stops using a range only after a clear yes", async () => {
    const user = userEvent.setup();
    const service = renderRanges([HB], {
      updateTestRange: vi.fn().mockResolvedValue({
        ...HB,
        effective_to: day(),
      }),
    });
    await user.click(
      within(await card(HB.id)).getByRole("button", { name: /^Stop using/ }),
    );
    expect(screen.getByRole("button", { name: "Keep using it" })).toHaveFocus();
    expect(service.updateTestRange).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Yes, stop using it" }),
    );
    await waitFor(() =>
      expect(service.updateTestRange).toHaveBeenCalledWith("t-acth", HB.id, {
        effective_to: day(),
      }),
    );
  });
});
