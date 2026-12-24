import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StepUpDialog } from "@/features/auth/StepUpDialog";
import { partnersService } from "@/features/partners/partnersService";
import { ApiError, apiRequest } from "@/lib/apiClient";

const reply = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status });
const needsCode = (): Response =>
  reply(403, {
    code: "step_up_required",
    error: { code: "step_up_required", message: "Fresh TOTP required" },
  });

function typeCode(code: string): void {
  fireEvent.paste(screen.getByLabelText("Digit 1"), {
    clipboardData: { getData: () => code },
  });
}

describe("fresh 2FA code for money actions", () => {
  const fetchMock = vi.fn();
  const sentCodes = (): unknown[] =>
    fetchMock.mock.calls.map(
      ([, init]) =>
        (init as { headers: Record<string, string> }).headers["X-StepUp-Token"],
    );

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks for the code, asks again when it is wrong, then completes", async () => {
    fetchMock
      .mockResolvedValueOnce(needsCode())
      .mockResolvedValueOnce(needsCode())
      .mockResolvedValueOnce(reply(200, { status: "approved" }));
    render(<StepUpDialog />);

    const result = apiRequest("/settlements/1/approve", { method: "POST" });
    await screen.findByRole("dialog", { name: "Two-step verification" });
    expect(screen.queryByRole("alert")).toBeNull();
    typeCode("111111");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That code is not correct",
    );
    typeCode("222222");

    await expect(result).resolves.toEqual({ status: "approved" });
    expect(sentCodes()).toEqual([undefined, "111111", "222222"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends nothing more when the person cancels", async () => {
    fetchMock.mockResolvedValueOnce(needsCode());
    render(<StepUpDialog />);

    const result = apiRequest("/settlements/1/approve", { method: "POST" });
    const refused = expect(result).rejects.toMatchObject({
      code: "step_up_required",
      i18nKey: "errors.step_up_required",
    } satisfies Partial<ApiError>);
    await screen.findByRole("dialog");
    fireEvent.keyDown(window, { key: "Escape" });

    await refused;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("also asks on settlements, which read their own responses", async () => {
    fetchMock
      .mockResolvedValueOnce(needsCode())
      .mockResolvedValueOnce(reply(200, { id: "s-1" }));
    render(<StepUpDialog />);

    const result = partnersService.approveSettlement("s-1", "3");
    await screen.findByRole("dialog");
    typeCode("222222");

    await expect(result).resolves.toEqual({ id: "s-1" });
    expect(sentCodes()).toEqual([undefined, "222222"]);
  });

  it("does not ask for an ordinary refusal", async () => {
    fetchMock.mockResolvedValueOnce(reply(403, { code: "forbidden" }));
    render(<StepUpDialog />);

    await expect(apiRequest("/staff")).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
