import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { TestPanelsScreen } from "../../features/catalog/TestPanelsScreen";
import type { catalogService } from "../../features/catalog/catalogService";
import {
  codedError,
  makePanel,
  makeService,
  makeTest,
} from "./catalogFixtures";

const LFT = makePanel();
const LIPID = makePanel({
  id: "panel-lipid",
  code: "LIPID",
  name: "Lipid Profile",
  is_active: false,
  price: null,
});
const PICKABLE = (LFT.tests ?? []).map((test) => makeTest(test));

function panelService(
  overrides: Partial<typeof catalogService> = {},
): typeof catalogService {
  return makeService({
    listPanels: vi.fn().mockResolvedValue([LFT, LIPID]),
    listTests: vi.fn().mockResolvedValue(PICKABLE),
    ...overrides,
  });
}

const row = (code: string) => screen.findByTestId(`panel-row-${code}`);

async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  await row("LFT");
  await user.click(screen.getByRole("button", { name: "Create a panel" }));
  return screen.getByRole("dialog", { name: "Create a panel" });
}

describe("Test panels screen", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("lists panels with what is inside and their price", async () => {
    const service = panelService();
    const { container } = render(<TestPanelsScreen service={service} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Test panels" }),
    ).toBeInTheDocument();
    expect(await row("LFT")).toHaveTextContent(
      "4 tests: Alanine Transaminase, Aspartate Aminotransferase, Alkaline Phosphatase and 1 more",
    );
    expect(await row("LFT")).toHaveTextContent(/PKR\s2,200\.00/);
    expect(await row("LIPID")).toHaveTextContent("Inactive");
    expect(await row("LIPID")).toHaveTextContent("No price");
    expect(
      screen.getByText("8 tests in all, about 4 per panel"),
    ).toBeInTheDocument();

    expect(service.listPanels).toHaveBeenCalledWith({ q: undefined });
    expect(service.listTests).toHaveBeenCalledWith({ isActive: true });
    // Internal ids are never shown.
    expect(container).not.toHaveTextContent(/abcdef12/i);
  });

  it("opens a panel in place and closes it again", async () => {
    const user = userEvent.setup();
    render(<TestPanelsScreen service={panelService()} />);
    const lft = await row("LFT");
    const toggle = within(lft).getByRole("button", { expanded: false });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(
      within(lft).getByRole("heading", { name: "Tests in this panel" }),
    ).toBeInTheDocument();
    expect(within(lft).getAllByRole("listitem")).toHaveLength(4);
    expect(within(lft).getByText("BIL-T")).toBeInTheDocument();
    await user.click(toggle);
    expect(within(lft).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("filters by status without asking the server again", async () => {
    const user = userEvent.setup();
    const service = panelService();
    render(<TestPanelsScreen service={service} />);
    await row("LFT");
    await user.click(screen.getByTestId("catalog-filter-inactive"));
    expect(screen.queryByTestId("panel-row-LFT")).not.toBeInTheDocument();
    expect(await row("LIPID")).toBeInTheDocument();
    expect(service.listPanels).toHaveBeenCalledTimes(1);
  });

  it("asks for at least one test, then creates the panel and shows it open", async () => {
    const user = userEvent.setup();
    const created = makePanel({
      id: "panel-new",
      code: "RFT",
      name: "Renal Function Tests",
    });
    const service = panelService({
      createPanel: vi.fn().mockResolvedValue(created),
      listPanels: vi
        .fn()
        .mockResolvedValueOnce([LFT, LIPID])
        .mockResolvedValue([LFT, LIPID, created]),
    });
    render(<TestPanelsScreen service={service} />);
    const dialog = await openCreate(user);
    await user.type(
      within(dialog).getByLabelText("Panel name"),
      "Renal Function Tests",
    );
    await user.type(within(dialog).getByLabelText("Short code"), "rft");
    await user.type(within(dialog).getByLabelText(/^Panel price/), "1900.00");
    const save = within(dialog).getByRole("button", { name: "Create panel" });
    await user.click(save);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Tick at least one test.",
    );
    expect(service.createPanel).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole("checkbox", { name: /Alanine Transaminase/ }),
    );
    await user.click(save);
    expect(service.createPanel).toHaveBeenCalledWith({
      code: "RFT",
      name: "Renal Function Tests",
      test_ids: ["t-1"],
      initial_price: "1900.00",
      is_active: true,
    });
    expect(await screen.findByText("Panel created.")).toBeInTheDocument();
    expect(
      within(await row("RFT")).getByRole("button", { expanded: true }),
    ).toBeInTheDocument();
  });

  it("keeps the ticked tests when one of them turns out to be inactive", async () => {
    const user = userEvent.setup();
    const service = panelService({
      createPanel: vi.fn().mockRejectedValue(codedError("inactive_component")),
    });
    render(<TestPanelsScreen service={service} />);
    const dialog = await openCreate(user);
    await user.type(within(dialog).getByLabelText("Panel name"), "Endocrine");
    await user.type(within(dialog).getByLabelText("Short code"), "ENDO");
    await user.type(within(dialog).getByRole("searchbox"), "phosph");
    await user.click(
      within(dialog).getByRole("button", { name: "Tick the 1 test shown" }),
    );
    await user.clear(within(dialog).getByRole("searchbox"));
    await user.click(
      within(dialog).getByRole("button", { name: "Tick all 4 tests shown" }),
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "Remove Bilirubin Total",
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Create panel" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /now inactive/,
    );
    expect(
      within(dialog).getByText("3 tests in this panel"),
    ).toBeInTheDocument();
  });

  it("deactivates only after a clear yes, and never from a stray click", async () => {
    const user = userEvent.setup();
    const service = panelService({
      updatePanel: vi.fn().mockResolvedValue({ ...LFT, is_active: false }),
    });
    render(<TestPanelsScreen service={service} />);
    const lft = await row("LFT");
    await user.click(within(lft).getByRole("button", { expanded: false }));
    const deactivate = within(lft).getByRole("button", { name: /^Deactivate/ });
    await user.click(deactivate);

    expect(
      screen.getByRole("alertdialog", { name: "Deactivate this panel?" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keep it active" }),
    ).toHaveFocus();
    const backdrop = screen.getByTestId("catalog-dialog-backdrop");
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deactivate).toHaveFocus();
    expect(service.updatePanel).not.toHaveBeenCalled();

    await user.click(deactivate);
    await user.click(screen.getByRole("button", { name: "Yes, deactivate" }));
    await waitFor(() =>
      expect(service.updatePanel).toHaveBeenCalledWith(LFT.id, {
        is_active: false,
      }),
    );
    expect(await screen.findByText("Panel deactivated.")).toBeInTheDocument();
    expect(await row("LFT")).toHaveTextContent("Inactive");
  });

  it("changes a panel price in the open row", async () => {
    const user = userEvent.setup();
    const service = panelService({
      setPanelPrice: vi.fn().mockResolvedValue({}),
    });
    render(<TestPanelsScreen service={service} />);
    const lft = await row("LFT");
    await user.click(within(lft).getByRole("button", { expanded: false }));
    await user.click(within(lft).getByRole("button", { name: "Change price" }));
    const price = within(lft).getByLabelText("Panel price (PKR)");
    await user.clear(price);
    await user.type(price, "abc");
    await user.click(within(lft).getByRole("button", { name: "Save price" }));
    expect(service.setPanelPrice).not.toHaveBeenCalled();
    await user.clear(price);
    await user.type(price, "2,500");
    await user.click(within(lft).getByRole("button", { name: "Save price" }));
    expect(service.setPanelPrice).toHaveBeenCalledWith(LFT.id, {
      amount: "2500",
    });
    expect(await screen.findByText("Panel price saved.")).toBeInTheDocument();
  });

  it("switches to the tests", async () => {
    const user = userEvent.setup();
    const onSwitchToTests = vi.fn();
    render(
      <TestPanelsScreen
        service={panelService()}
        onSwitchToTests={onSwitchToTests}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Tests" }));
    expect(onSwitchToTests).toHaveBeenCalled();
  });
});
