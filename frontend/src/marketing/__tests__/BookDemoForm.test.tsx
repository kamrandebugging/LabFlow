import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BookDemoForm } from "../BookDemoForm";

const answer = (status: number, body: unknown = {}) => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

async function fillAndSend(): Promise<void> {
  const user = userEvent.setup();
  render(<BookDemoForm />);
  await user.type(screen.getByLabelText("Lab name"), "City Lab");
  await user.type(screen.getByLabelText("Your name"), "Dr. Asma");
  await user.type(screen.getByLabelText("WhatsApp number"), "03001234567");
  await user.click(screen.getByRole("button", { name: "Book a Demo" }));
}

afterEach(() => vi.unstubAllGlobals());

describe("Book a demo", () => {
  it("sends the request and says what happens next", async () => {
    const fetchMock = answer(201);
    await fillAndSend();

    expect(await screen.findByRole("status")).toHaveTextContent(/WhatsApp/);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/demo-requests");
    expect(JSON.parse(String(options.body))).toEqual({
      lab_name: "City Lab",
      contact_person: "Dr. Asma",
      whatsapp: "03001234567",
      message: "",
    });
  });

  it("keeps what was typed when the server refuses it", async () => {
    answer(422, { detail: "Enter a WhatsApp number." });
    await fillAndSend();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a WhatsApp number.",
    );
    expect(screen.getByLabelText("Lab name")).toHaveValue("City Lab");
  });
});
