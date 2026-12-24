import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { AuthShell } from "../../features/auth/AuthShell";

describe("AuthShell", () => {
  it("renders the lab name, eyebrow, children and footer credit", () => {
    const { container } = render(
      <AuthShell labName="City Diagnostic Lab" eyebrow="Lahore">
        <button type="button">Sign in</button>
      </AuthShell>,
    );

    // The decorative ghost type behind the slab is hidden from readers.
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      "City Diagnostic Lab",
    );
    // The identity heading colours the last word, so it is split in two.
    expect(screen.getByText("Lab")).toBeInTheDocument();
    expect(screen.getByText("Lahore")).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("button", { name: "Sign in" }),
    );
    expect(screen.getByText("Software by LabFlow")).toBeInTheDocument();
  });

  it("renders identityExtra without an eyebrow", () => {
    render(
      <AuthShell labName="City Lab" identityExtra={<span>Lab open</span>}>
        form
      </AuthShell>,
    );

    expect(screen.getByText("Lab open")).toBeInTheDocument();
    expect(screen.queryByText("Lahore")).not.toBeInTheDocument();
  });
});
