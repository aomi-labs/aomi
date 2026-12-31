import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RuleNote } from "./rule-note";
import { rulesOf } from "./test-fixtures";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/frame/navigation", () => ({
  useFrameNavigation: () => ({ navigate }),
}));
afterEach(cleanup);

it("says which wallet's rules the agent changed, and opens them", () => {
  render(<RuleNote result={{ status: "applied", rules: rulesOf() }} />);
  expect(screen.getByText("Rules changed")).toBeVisible();
  expect(screen.getByText("Trading")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(navigate).toHaveBeenCalledWith({ name: "rules", wallet: "w-1" });
});

it.each([
  ["waits for the owner", { status: "waiting", rules: rulesOf() }],
  ["changed nothing", { status: "unchanged", rules: rulesOf() }],
  ["failed", null],
])("says nothing of a change that %s", (_name, result) => {
  const { container } = render(<RuleNote result={result} />);
  expect(container).toBeEmptyDOMElement();
});
