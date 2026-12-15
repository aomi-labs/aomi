import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { MarkStack } from "./mark-stack";

it("keeps a single logo bare, including after a filter narrows a stack", () => {
  const logo = <span key="one">Base</span>;
  const { container, rerender } = render(<MarkStack marks={[]} />);
  expect(container.childElementCount).toBe(0);
  rerender(<MarkStack marks={[logo, <span key="two">Solana</span>]} />);
  expect(container.querySelectorAll(".ring-2")).toHaveLength(2);
  rerender(<MarkStack marks={[logo]} />);
  expect(container.innerHTML).toBe("<span>Base</span>");
});

it("limits stacks to three logos and shows the remaining count", () => {
  const marks = ["ETH", "USDC", "SOL", "USDT", "WBTC"].map((name) => (
    <span key={name}>{name}</span>
  ));
  const { container } = render(<MarkStack marks={marks} />);
  expect(container.textContent).toBe("ETHUSDCSOL+2");
});
