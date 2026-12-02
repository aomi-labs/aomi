import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DetailRow, detailValueClass } from "./detail-row";

describe("DetailRow", () => {
  it("draws the label, the muted line under it and the value at the row end", () => {
    const { container } = render(
      <DetailRow label="Approval" hint="When the agent must ask">
        <span className={detailValueClass}>Ask every time</span>
      </DetailRow>,
    );
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toContain("sm:flex-row");
    expect(row.className).toContain("sm:justify-between");
    expect(screen.getByText("Approval").className).toContain("type-row");
    expect(screen.getByText("When the agent must ask").className).toContain(
      "text-aomi-muted",
    );
    const value = screen.getByText("Ask every time");
    expect(value.className).toContain("font-medium");
    expect(value.parentElement?.className).toBe("shrink-0");
  });

  it("lets a long value wrap in half the row, and takes a host's inset", () => {
    const { container } = render(
      <DetailRow label="Allowed origins" wrap className="sm:px-4">
        a.example, b.example
      </DetailRow>,
    );
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toContain("sm:px-4");
    expect(row.className).not.toContain("sm:px-5");
    expect(screen.getByText("a.example, b.example").className).toContain(
      "sm:max-w-1/2",
    );
  });

  it("keeps the end block when there is no value, as Chat's Settings did", () => {
    const { container } = render(<DetailRow label="Wallets" hint="0 linked" />);
    const row = container.firstElementChild as HTMLElement;
    expect(row.children).toHaveLength(2);
  });
});
