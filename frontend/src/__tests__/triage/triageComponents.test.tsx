import fs from "node:fs";
import path from "node:path";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import {
  SeverityRack,
  TriageBadge,
  TriageBellItem,
  TriageEmpty,
  TriageError,
  TriageGroupHeader,
  TriageList,
  TriageRow,
  TriageSkeleton,
  TriageTabs,
  TriageTube,
  WaitChip,
  waitBand,
} from "../../components/ui/triage";
import { NeedsAttentionPanel } from "../../features/platform/NeedsAttentionPanel";
import { Activity } from "lucide-react";

const tube = (root: ParentNode): SVGElement =>
  root.querySelector("svg[data-tone]") as SVGElement;

beforeEach(async () => {
  document.documentElement.dir = "ltr";
  await i18n.changeLanguage("en");
});

describe("waiting time", () => {
  it.each([
    [0, 0],
    [119, 0],
    [120, 1],
    [239, 1],
    [240, 2],
    [1439, 2],
    [1440, 3],
  ])("puts %i minutes in band %i", (minutes, band) => {
    expect(waitBand(minutes)).toBe(band);
  });

  it("escalates the chip with age and names what the figure is", () => {
    const { rerender } = render(<WaitChip minutes={30} />);
    expect(screen.getByText("30m").parentElement).toHaveAttribute(
      "data-band",
      "0",
    );
    expect(screen.getByText("Waiting")).toBeInTheDocument();
    rerender(<WaitChip minutes={3060} />);
    expect(screen.getByText("2d 3h").parentElement).toHaveAttribute(
      "data-band",
      "3",
    );
  });

  it("shows no chip when the time was never recorded", () => {
    const { container } = render(<WaitChip minutes={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("TriageTube", () => {
  it("fills with waiting time, is full without one and empty when clear", () => {
    const { container, rerender } = render(
      <TriageTube tone="critical" minutes={200} />,
    );
    expect(tube(container)).toHaveAttribute("data-level", "1");
    expect(tube(container)).toHaveAttribute("aria-hidden", "true");
    rerender(<TriageTube tone="critical" />);
    expect(tube(container)).toHaveAttribute("data-level", "full");
    rerender(<TriageTube tone="critical" empty />);
    expect(tube(container)).toHaveAttribute("data-level", "empty");
  });

  it("tells failure from critical by texture, not only colour", () => {
    const { container, rerender } = render(<TriageTube tone="failure" />);
    const failurePaths = container.querySelectorAll("path").length;
    rerender(<TriageTube tone="critical" />);
    expect(failurePaths).toBeGreaterThan(
      container.querySelectorAll("path").length,
    );
  });
});

describe("SeverityRack", () => {
  it("stands one tube per item, says the count, and caps a long lane", () => {
    render(
      <SeverityRack
        label="Open work"
        lanes={[
          {
            tone: "critical",
            label: "Critical",
            summary: "Longest wait 3h",
            total: 12,
            items: Array.from({ length: 12 }, (_, n) => ({
              id: String(n),
              minutes: 10,
            })),
          },
          {
            tone: "failure",
            label: "Failed",
            summary: "None open",
            total: 0,
            items: [],
          },
        ]}
      />,
    );
    const critical = screen.getByTestId("rack-critical");
    expect(critical.querySelectorAll("svg")).toHaveLength(8);
    expect(critical).toHaveTextContent("+4");
    expect(critical).toHaveTextContent("12 open");
    const failed = screen.getByTestId("rack-failure");
    expect(tube(failed)).toHaveAttribute("data-level", "empty");
    expect(failed).toHaveTextContent("None open");
  });
});

describe("TriageTabs", () => {
  function Harness(): JSX.Element {
    const [value, setValue] = useState<"all" | "a" | "b">("all");
    return (
      <TriageTabs
        label="Filters"
        panelId="p"
        value={value}
        onChange={setValue}
        tabs={[
          { id: "all", label: "All", count: 3 },
          { id: "a", label: "Late", count: 3 },
          { id: "b", label: "Stuck", count: 0 },
        ]}
      />
    );
  }

  it("is one tab stop, moved with arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    expect(screen.getByRole("tab", { name: "All 3" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Late 3" })).toHaveFocus();
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent(
      "Late",
    );
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Stuck 0" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "All 3" })).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it("follows the reading direction in Urdu", async () => {
    const user = userEvent.setup();
    render(
      <div dir="rtl">
        <Harness />
      </div>,
    );
    await user.tab();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Late 3" })).toHaveFocus();
  });
});

describe("rows", () => {
  it("groups rows under a named header with one action each", () => {
    render(
      <>
        <TriageGroupHeader id="g" icon={Activity} title="Stuck" help="Why" />
        <TriageList labelledBy="g">
          <TriageRow
            tone="delay"
            minutes={300}
            title="Sana Tariq"
            subject="Sample not moving"
            place="ACC-1"
            action={<a href="/samples/1">Open sample</a>}
          />
        </TriageList>
      </>,
    );
    const list = screen.getByRole("list", { name: "Stuck" });
    const row = within(list).getByRole("listitem");
    expect(row).toHaveTextContent("Sana Tariq");
    expect(row).toHaveTextContent("5h 0m");
    expect(within(row).getAllByRole("link")).toHaveLength(1);
    expect(tube(row)).toHaveAttribute("data-level", "2");
  });

  it("opens a bell item, and is plain text without a destination", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <MemoryRouter>
        <ul>
          <TriageBellItem
            tone="critical"
            title="Ayesha Khan"
            subject="Potassium"
            to="/results/1"
            onOpen={onOpen}
          />
          <TriageBellItem
            tone="delay"
            title="whatsapp"
            subject="Switched off"
            onOpen={onOpen}
          />
        </ul>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link");
    expect(link).toHaveAccessibleName("Ayesha Khan Potassium");
    await user.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("TriageBadge", () => {
  it("speaks its meaning and disappears at zero", () => {
    const { container, rerender } = render(
      <TriageBadge count={120} tone="critical" label="120 open exceptions" />,
    );
    expect(screen.getByTitle("120 open exceptions")).toHaveTextContent("99+");
    rerender(<TriageBadge count={0} tone="critical" label="none" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("states", () => {
  it("retries from the error state and blocks a second press", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(
      <TriageError message="Network down" onRetry={onRetry} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Network down");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<TriageError message="Network down" onRetry={onRetry} busy />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("announces loading once, and an empty bench as empty tubes", () => {
    const { container } = render(
      <>
        <TriageSkeleton rows={3} />
        <TriageEmpty title="All clear" body="Nothing open." />
      </>,
    );
    expect(screen.getByText("Loading exceptions…")).toBeInTheDocument();
    expect(screen.getByText("All clear")).toBeInTheDocument();
    expect(container.querySelectorAll('svg[data-level="empty"]')).toHaveLength(
      3,
    );
  });
});

describe("platform needs-attention panel", () => {
  it("links each lab and has an intentional empty state", () => {
    const { rerender } = render(
      <MemoryRouter>
        <NeedsAttentionPanel
          items={[
            {
              id: "overdue-1",
              type: "overdue",
              severity: "high",
              title: "Subscription overdue",
              detail: "PKR 5,000",
              tenant_id: "t1",
              subscription_id: "s1",
              action: "View Billing",
            },
            {
              id: "suspended-2",
              type: "suspended",
              severity: "medium",
              title: "Lab suspended",
              detail: "City Lab",
              tenant_id: "t2",
              action: "Review Lab",
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "View Billing" })).toHaveAttribute(
      "href",
      "/platform/subscriptions/s1",
    );
    expect(screen.getByRole("link", { name: "Review Lab" })).toHaveAttribute(
      "href",
      "/platform/tenants/t2",
    );
    expect(screen.getByText("2 open")).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <NeedsAttentionPanel items={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Nothing needs you")).toBeInTheDocument();
    expect(screen.queryByText(/0 open/)).not.toBeInTheDocument();
  });
});

describe("triage styles", () => {
  it("use tokens only and mirror by themselves", () => {
    const dir = path.resolve(process.cwd(), "src/components/ui/triage");
    const css = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".css"))
      .map((file) => fs.readFileSync(path.join(dir, file), "utf8"))
      .join("\n");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
    expect(css).not.toMatch(/(margin|padding|border)-(left|right)|gradient/);
  });
});
