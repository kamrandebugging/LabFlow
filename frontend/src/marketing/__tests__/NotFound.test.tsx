import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import NotFound from "../NotFound";

describe("Marketing 404 NotFound page", () => {
  it("renders LabFlow header/footer, 404 heading, short line, and both CTAs", () => {
    render(<NotFound />);

    expect(
      screen.getByRole("navigation", { name: "Main Navigation" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("contentinfo", { name: "Footer" }),
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("404");
    expect(
      screen.getByText("We couldn't find that page on LabFlow."),
    ).toBeInTheDocument();

    const mainBookDemo = screen
      .getAllByRole("link", { name: "Book a Demo" })
      .find((el) => el.getAttribute("href") === "/hero-preview#demo");
    expect(mainBookDemo).toBeDefined();

    const whatsappLink = screen.getByRole("link", { name: "WhatsApp us" });
    expect(whatsappLink).toHaveAttribute("href", "https://wa.me/923206744652");
  });
});
