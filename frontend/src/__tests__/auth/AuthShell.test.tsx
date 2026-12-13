import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { AuthShell } from "../../features/auth/AuthShell";

describe("AuthShell", () => {
  it("renders the lab name, branch, children and footer credit", () => {
    render(
      <AuthShell labName="City Diagnostic Lab" branchName="Johar Town, Lahore">
        <button type="button">Sign in</button>
      </AuthShell>,
    );

    // Twice: the identity heading and the decorative ghost type behind it.
    const names = screen.getAllByText("City Diagnostic Lab");
    expect(names).toHaveLength(2);
    expect(
      names.filter((name) => name.getAttribute("aria-hidden") === "true"),
    ).toHaveLength(1);

    expect(screen.getByText("Johar Town, Lahore")).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("button", { name: "Sign in" }),
    );
    expect(screen.getByText("Software by LabFlow")).toBeInTheDocument();
  });

  it("renders identityExtra without a branch name", () => {
    render(
      <AuthShell labName="City Lab" identityExtra={<span>Lab open</span>}>
        form
      </AuthShell>,
    );

    expect(screen.getByText("Lab open")).toBeInTheDocument();
    expect(screen.queryByText("Johar Town, Lahore")).not.toBeInTheDocument();
  });
});
