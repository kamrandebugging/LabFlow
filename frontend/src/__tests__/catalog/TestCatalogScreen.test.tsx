import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { TestCatalogScreen } from "../../features/catalog/TestCatalogScreen";
import type { DiagnosticTest } from "../../features/catalog/types";
import { TESTS, codedError, makeService, makeTest } from "./catalogFixtures";

const table = () => screen.findByTestId("test-catalog-table");
const rowOf = (code: string): HTMLElement =>
  screen.getByText(code).closest("tr") as HTMLElement;
const search = () =>
  screen.getByRole("searchbox", { name: "Test name, code or department" });

describe("Test catalog screen", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists each test under its department with its range, critical limits and price", async () => {
    render(<TestCatalogScreen service={makeService()} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Test catalog" }),
    ).toBeInTheDocument();
    const list = await table();
    expect(within(list).getAllByRole("columnheader")).toHaveLength(5);
    expect(within(list).getByText("2 tests")).toBeInTheDocument();

    expect(rowOf("ACTH")).toHaveTextContent("7.2 – 63.3 pg/mL");
    expect(rowOf("ACTH")).toHaveTextContent("1 of 3 ranges");
    expect(rowOf("ACTH")).toHaveTextContent("Not set");
    expect(rowOf("ACTH")).toHaveTextContent(/PKR\s1,200\.00/);
    expect(rowOf("NORNG")).toHaveTextContent("No normal range");
    expect(rowOf("NORNG")).toHaveTextContent("No price");
    expect(rowOf("OLD")).toHaveTextContent("Inactive");
  });

  it("filters what is already loaded without asking the server again", async () => {
    const user = userEvent.setup();
    const service = makeService();
    render(<TestCatalogScreen service={service} />);
    await table();

    await user.click(screen.getByTestId("catalog-filter-missing_range"));
    expect(screen.getByText("NORNG")).toBeInTheDocument();
    expect(screen.queryByText("ACTH")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("catalog-filter-missing_critical"));
    expect(screen.getByText("ACTH")).toBeInTheDocument();
    expect(screen.queryByText("NORNG")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("catalog-filter-inactive"));
    expect(screen.getByText("OLD")).toBeInTheDocument();
    expect(screen.queryByText("ACTH")).not.toBeInTheDocument();

    expect(service.listTests).toHaveBeenCalledTimes(1);
    expect(service.listTests).toHaveBeenCalledWith({
      q: undefined,
      category: undefined,
    });
  });

  it("asks the server for one department when it is chosen", async () => {
    const user = userEvent.setup();
    const service = makeService();
    render(<TestCatalogScreen service={service} />);
    await table();

    const choice = within(
      screen.getByRole("navigation", { name: "Departments" }),
    ).getByRole("button", { name: /^Biochemistry/ });
    await user.click(choice);

    await waitFor(() =>
      expect(service.listTests).toHaveBeenLastCalledWith({
        q: undefined,
        category: "Biochemistry",
      }),
    );
    expect(choice).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("NORNG")).not.toBeInTheDocument();
  });

  it("waits 300 ms after typing before it searches", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const service = makeService();
    render(<TestCatalogScreen service={service} />);
    await waitFor(() => expect(service.listTests).toHaveBeenCalledTimes(1));

    for (const value of ["G", "GL", "GLU"])
      fireEvent.change(search(), { target: { value } });
    expect(service.listTests).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(310);
    await waitFor(() => expect(service.listTests).toHaveBeenCalledTimes(2));
    expect(service.listTests).toHaveBeenLastCalledWith({
      q: "GLU",
      category: undefined,
    });
  });

  it("finds tests by department name, which the server does not search", async () => {
    const user = userEvent.setup();
    const service = makeService({
      listTests: vi
        .fn()
        .mockImplementation(({ q }: { q?: string }) =>
          Promise.resolve(q ? [] : TESTS),
        ),
    });
    render(<TestCatalogScreen service={service} />);
    await table();

    await user.type(search(), "haemato");
    await waitFor(() => expect(service.listTests).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("NORNG")).toBeInTheDocument();
    expect(screen.queryByText("ACTH")).not.toBeInTheDocument();
  });

  it("shows a way back when nothing matches, and an invitation when there is nothing", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<TestCatalogScreen service={makeService()} />);
    await table();
    await user.type(search(), "ZZZZ");
    expect(await screen.findByText("No tests found")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all tests" }));
    expect(await screen.findByText("ACTH")).toBeInTheDocument();
    unmount();

    render(
      <TestCatalogScreen
        service={makeService({ listTests: vi.fn().mockResolvedValue([]) })}
      />,
    );
    expect(await screen.findByText("No tests yet")).toBeInTheDocument();
  });

  it("says when the list could not be loaded, and tries again on request", async () => {
    const user = userEvent.setup();
    const service = makeService({
      listTests: vi
        .fn()
        .mockRejectedValueOnce(new Error("Failed to load tests (500)"))
        .mockResolvedValue(TESTS),
    });
    render(<TestCatalogScreen service={service} />);
    expect(
      await screen.findByText("The tests could not be loaded"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Something went wrong. Please try again."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByText("ACTH")).toBeInTheDocument();
  });

  it("keeps the newest answer when an older one arrives late", async () => {
    const user = userEvent.setup();
    let answerOld: (tests: DiagnosticTest[]) => void = () => undefined;
    const service = makeService({
      listTests: vi
        .fn()
        .mockResolvedValueOnce(TESTS)
        .mockImplementationOnce(
          () => new Promise((resolve) => (answerOld = resolve)),
        )
        .mockResolvedValue([TESTS[1]]),
    });
    render(<TestCatalogScreen service={service} />);
    await table();
    const nav = within(screen.getByRole("navigation", { name: "Departments" }));
    await user.click(nav.getByRole("button", { name: /^Biochemistry/ }));
    await user.click(nav.getByRole("button", { name: /^Haematology/ }));
    await waitFor(() => expect(service.listTests).toHaveBeenCalledTimes(3));
    answerOld([TESTS[0] as DiagnosticTest]);
    await waitFor(() => expect(screen.getByText("NORNG")).toBeInTheDocument());
    expect(screen.queryByText("ACTH")).not.toBeInTheDocument();
  });

  it("adds a test and leads on to its normal range", async () => {
    const user = userEvent.setup();
    const created = makeTest({
      id: "t-new",
      code: "LFT-ALT",
      name: "Alanine Aminotransferase",
      has_ranges: false,
      range_summary: null,
    });
    const service = makeService({
      createTest: vi.fn().mockResolvedValue(created),
      listTestRanges: vi.fn().mockResolvedValue([]),
    });
    render(<TestCatalogScreen service={service} />);
    await table();

    await user.click(screen.getByRole("button", { name: "Add a test" }));
    const form = screen.getByRole("dialog", { name: "Add a test" });
    await user.click(within(form).getByRole("button", { name: "Add test" }));
    expect(within(form).getByText("Enter the test name.")).toBeInTheDocument();
    expect(within(form).getByText("Enter a short code.")).toBeInTheDocument();
    expect(service.createTest).not.toHaveBeenCalled();

    await user.type(
      within(form).getByLabelText("Test name"),
      "Alanine Aminotransferase",
    );
    expect(
      within(form).queryByText("Enter the test name."),
    ).not.toBeInTheDocument();
    await user.type(within(form).getByLabelText("Short code"), "lft-alt");
    await user.selectOptions(
      within(form).getByLabelText("Department"),
      "Biochemistry",
    );
    await user.type(within(form).getByLabelText(/^Unit/), "U/L");
    await user.type(within(form).getByLabelText(/^Price/), "600.00");
    await user.click(within(form).getByRole("button", { name: "Add test" }));

    expect(service.createTest).toHaveBeenCalledWith({
      code: "LFT-ALT",
      name: "Alanine Aminotransferase",
      category: "Biochemistry",
      unit: "U/L",
      initial_price: "600.00",
    });
    await screen.findByRole("dialog", { name: "Test added" });
    await user.click(
      screen.getByRole("button", { name: "Set its normal range" }),
    );
    expect(await screen.findByText("No normal range yet")).toBeInTheDocument();
    expect(service.listTestRanges).toHaveBeenCalledWith("t-new");
  });

  it("points at the code when it is taken, and keeps what was typed after closing", async () => {
    const user = userEvent.setup();
    const service = makeService({
      createTest: vi.fn().mockRejectedValue(codedError("duplicate_code")),
    });
    render(<TestCatalogScreen service={service} />);
    await table();
    await user.click(screen.getByRole("button", { name: "Add a test" }));
    await user.type(screen.getByLabelText("Test name"), "Zinc");
    await user.type(screen.getByLabelText("Short code"), "ACTH");
    await user.click(screen.getByRole("button", { name: "Add test" }));

    expect(
      await screen.findByText(/Another test already uses this code/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("Short code")).toHaveFocus(),
    );

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add a test" }));
    expect(screen.getByLabelText("Test name")).toHaveValue("Zinc");
  });

  it("says the test exists when only its price was refused", async () => {
    const user = userEvent.setup();
    const service = makeService({
      createTest: vi.fn().mockRejectedValue(codedError("price_not_saved")),
    });
    render(<TestCatalogScreen service={service} />);
    await table();
    await user.click(screen.getByRole("button", { name: "Add a test" }));
    await user.type(screen.getByLabelText("Test name"), "Zinc");
    await user.type(screen.getByLabelText("Short code"), "ZN");
    await user.type(screen.getByLabelText(/^Price/), "450");
    await user.click(screen.getByRole("button", { name: "Add test" }));
    expect(
      await screen.findByText(/Zinc was added, but its price was not saved/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sends only what changed when a test is edited", async () => {
    const user = userEvent.setup();
    const service = makeService({
      updateTest: vi.fn().mockResolvedValue(makeTest({ name: "ACTH, plasma" })),
      setTestPrice: vi.fn().mockResolvedValue({}),
    });
    render(<TestCatalogScreen service={service} />);
    await table();
    await user.click(
      within(rowOf("ACTH")).getByRole("button", { name: /^Edit/ }),
    );
    const name = screen.getByLabelText("Test name");
    expect(screen.getByLabelText("Short code")).toHaveAttribute("readonly");
    await user.clear(name);
    await user.type(name, "ACTH, plasma");
    const price = screen.getByLabelText(/^Price/);
    await user.clear(price);
    await user.type(price, "1,350");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Test updated.")).toBeInTheDocument();
    expect(service.updateTest).toHaveBeenCalledWith("t-acth", {
      name: "ACTH, plasma",
    });
    expect(service.setTestPrice).toHaveBeenCalledWith("t-acth", {
      amount: "1350",
    });
  });

  it("asks before it deactivates a test", async () => {
    const user = userEvent.setup();
    const service = makeService({
      updateTest: vi.fn().mockResolvedValue(makeTest({ is_active: false })),
    });
    render(<TestCatalogScreen service={service} />);
    await table();
    await user.click(
      within(rowOf("ACTH")).getByRole("button", { name: /^Edit/ }),
    );
    await user.click(screen.getByRole("button", { name: "Deactivate" }));
    expect(service.updateTest).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Keep it active" }),
    ).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Yes, deactivate" }));
    expect(await screen.findByText("Test deactivated.")).toBeInTheDocument();
    expect(service.updateTest).toHaveBeenCalledWith("t-acth", {
      is_active: false,
    });
  });

  it("switches to the panels", async () => {
    const user = userEvent.setup();
    const onSwitchToPanels = vi.fn();
    render(
      <TestCatalogScreen
        service={makeService()}
        onSwitchToPanels={onSwitchToPanels}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Panels" }));
    expect(onSwitchToPanels).toHaveBeenCalled();
  });
});
