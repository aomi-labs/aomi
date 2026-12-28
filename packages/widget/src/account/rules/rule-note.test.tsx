import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AomiRule } from "@aomi-labs/client";
import { RuleNote, undoRules } from "./rule-note";

const rules = vi.hoisted(() => ({
  get: vi.fn(),
  change: vi.fn(),
  approveChange: vi.fn(),
  catalog: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/account/transport", () => {
  const aomi = { account: { rules } };
  return { useShellAomi: () => aomi };
});
vi.mock("@/frame/navigation", () => ({
  useFrameNavigation: () => ({ navigate }),
}));

const AAVE: AomiRule = {
  id: "aave",
  action: "spend",
  token: "usdc",
  symbol: "USDC",
  limit: { amount: "5", per: "day" },
  place: { kind: "app", id: "aave" },
};
const APPS: AomiRule = { id: "apps", place: { kind: "any_app" } };
const held = (...list: AomiRule[]) => ({
  agent_wallet_id: "w_1",
  wallet_name: "Test",
  revision: 4,
  rules: list.map((rule) => ({ rule, used: "0", held: "0" })),
  stopped_until: null,
  pending: null,
});
const result = {
  wallet: "Test",
  agent_wallet_id: "w_1",
  applied: true,
  changes: [{ text: "Add", loosens: false, after: AAVE }],
};

beforeEach(() => {
  rules.catalog.mockResolvedValue({ apps: [], tokens: [] });
  rules.get.mockResolvedValue(held(APPS, AAVE));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("names the rule the agent added and takes it back", async () => {
  rules.change.mockResolvedValue({
    status: "waiting",
    rules: { ...held(APPS, AAVE), pending: { id: "c_1" } },
  });
  rules.approveChange.mockResolvedValue(held(APPS));
  render(<RuleNote result={result} />);
  expect(screen.getByText("Aave · 5 USDC a day")).toBeTruthy();
  expect(screen.getByText("Rule added to Test")).toBeTruthy();

  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByText("Undone");
  expect(rules.change).toHaveBeenCalledWith("w_1", {
    revision: 4,
    rules: [APPS],
  });
  expect(rules.approveChange).toHaveBeenCalledWith("c_1");
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(navigate).toHaveBeenCalledWith({ name: "rules", wallet: "w_1" });
});

it("offers no undo once the rule moved on", async () => {
  rules.get.mockResolvedValue(held(APPS));
  render(<RuleNote result={result} />);
  await waitFor(() => expect(rules.get).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

it("leaves a change that waits to its approval", () => {
  const { container } = render(
    <RuleNote result={{ ...result, applied: undefined, status: "waiting" }} />,
  );
  expect(container.textContent).toBe("");
});

it("puts back what a change replaced or removed", () => {
  const lower = { ...AAVE, limit: { amount: "2", per: "day" as const } };
  expect(undoRules([APPS, lower], [{ before: AAVE, after: lower }])).toEqual([
    APPS,
    AAVE,
  ]);
  expect(undoRules([APPS], [{ before: AAVE }])).toEqual([APPS, AAVE]);
  expect(undoRules([APPS, AAVE], [{ before: AAVE }])).toBeNull();
});
