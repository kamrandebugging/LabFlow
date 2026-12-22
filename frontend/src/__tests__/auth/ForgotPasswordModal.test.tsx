import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ForgotPasswordModal } from "@/features/auth/ForgotPasswordModal";
import i18n from "@/i18n";

describe("ForgotPasswordModal", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  it("offers exactly the two chooser options", () => {
    render(
      <ForgotPasswordModal
        tenantName="Abubakar Diagnostic Lab"
        slug="abubakarlab"
        email="owner@lab.pk"
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "I'm the Lab Owner" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "I'm Staff" }),
    ).toBeInTheDocument();
  });

  it("shows the owner contact card with dynamic tenant data in the WhatsApp link", async () => {
    const user = userEvent.setup();
    render(
      <ForgotPasswordModal
        tenantName="Abubakar Diagnostic Lab"
        slug="abubakarlab"
        email="owner@lab.pk"
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "I'm the Lab Owner" }));

    expect(screen.getByText("Contact LabFlow Support")).toBeInTheDocument();
    expect(screen.getByText("Muhammad Kamran")).toBeInTheDocument();
    expect(screen.getByText("kamrandebugging@gmail.com")).toBeInTheDocument();
    expect(screen.getByText("+92 320 6744652")).toBeInTheDocument();

    const chat = screen.getByRole("link", { name: "Chat" });
    const href = chat.getAttribute("href") ?? "";
    expect(href.startsWith("https://wa.me/923206744652?text=")).toBe(true);
    expect(decodeURIComponent(href)).toContain("Abubakar Diagnostic Lab");
    expect(decodeURIComponent(href)).toContain("abubakarlab");
    expect(decodeURIComponent(href)).toContain("owner@lab.pk");

    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(
      await screen.findByRole("button", { name: "Copied" }),
    ).toBeInTheDocument();
  });

  it("emails a reset link and answers the same for any address", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 202 }));
    render(
      <ForgotPasswordModal slug="lab" email="staff@lab.pk" onClose={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "I'm Staff" }));
    await user.click(
      screen.getByRole("button", { name: "Email me a reset link" }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/password-reset/request",
      expect.objectContaining({
        body: JSON.stringify({ email: "staff@lab.pk" }),
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /if that email belongs to an active account/i,
    );
    fetchMock.mockRestore();
  });

  it("also sends staff to the setup code, never a temporary password", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch");
    render(
      <ForgotPasswordModal
        tenantName="Abubakar Diagnostic Lab"
        slug="abubakarlab"
        email="staff@lab.pk"
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "I'm Staff" }));

    expect(
      screen.getByRole("link", { name: "Enter setup code" }),
    ).toHaveAttribute("href", "/enroll");
    // Temporary passwords no longer exist, and no endpoint takes a request.
    expect(screen.queryByText(/temporary password/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText("kamrandebugging@gmail.com"),
    ).not.toBeInTheDocument();
    fetchMock.mockRestore();
  });

  it("is translated into Urdu", async () => {
    await i18n.changeLanguage("ur");
    render(<ForgotPasswordModal slug="lab" email="" onClose={vi.fn()} />);

    expect(
      screen.getByRole("button", { name: "میں عملے میں ہوں" }),
    ).toBeInTheDocument();
    await i18n.changeLanguage("en");
  });
});
