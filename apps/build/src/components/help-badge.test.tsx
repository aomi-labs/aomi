import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HelpBadge } from "./help-badge";

describe("HelpBadge", () => {
  it("connects the labelled help button to its description", () => {
    render(<HelpBadge label="About this setting">Helpful context.</HelpBadge>);

    const trigger = screen.getByRole("button", { name: "About this setting" });
    const tooltip = screen.getByRole("tooltip");

    expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);
    expect(tooltip).toHaveTextContent("Helpful context.");
  });
});
