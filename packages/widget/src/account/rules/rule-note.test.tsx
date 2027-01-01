import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RuleNote } from "./rule-note";
import { rulesOf } from "./test-fixtures";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/frame/navigation", () => ({
  useFrameNavigation: () => ({ navigate }),
}));
afterEach(cleanup);

it.each([
  ["rules_tighten", "Made stricter"],
  ["rules_propose", "Rules changed"],
])("says what %s did to which wallet, and opens its rules", (tool, words) => {
  render(
    <RuleNote tool={tool} result={{ status: "applied", rules: rulesOf() }} />,
  );
  expect(screen.getByText(words)).toBeVisible();
  expect(screen.getByText("Trading")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(navigate).toHaveBeenCalledWith({ name: "rules", wallet: "w-1" });
});

it.each([
  ["waits for the owner", { status: "waiting", rules: rulesOf() }],
  ["changed nothing", { status: "unchanged", rules: rulesOf() }],
  ["failed", null],
])("says nothing of a change that %s", (_name, result) => {
  const { container } = render(
    <RuleNote tool="rules_propose" result={result} />,
  );
  expect(container).toBeEmptyDOMElement();
});
