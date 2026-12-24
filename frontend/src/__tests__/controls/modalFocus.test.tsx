import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ControlsConfirmModal } from "../../features/controls/ControlsPrimitives";

function Harness({ onCancel }: { onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <ControlsConfirmModal
      isOpen
      title="Cancel settlement"
      confirmLabel="Confirm"
      cancelLabel="Keep"
      closeAriaLabel="Close"
      body={
        <textarea
          aria-label="Reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      }
      onConfirm={vi.fn()}
      onCancel={() => onCancel()}
    />
  );
}

describe("modal contract", () => {
  it("keeps focus in the field while typing, with an inline onCancel", () => {
    const onCancel = vi.fn();
    render(<Harness onCancel={onCancel} />);
    const field = screen.getByLabelText("Reason");
    field.focus();
    fireEvent.change(field, { target: { value: "W" } });
    fireEvent.change(field, { target: { value: "Wr" } });
    expect(field).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
