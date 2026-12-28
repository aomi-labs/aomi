import { describe, expect, it } from "vitest";
import {
  askName,
  limitName,
  type AomiCommitRules,
  type AomiRuleAsk,
} from "./rules";

const limit = (label: string, rule = "r1") => ({
  rule,
  label,
  symbol: "USDC",
  limit: "0.03",
  used: "0",
  adds: "0.04",
});
const ask = (reason: string, title: string, id?: string) =>
  ({ reason, title, allow: id && { id } }) as unknown as AomiRuleAsk;

describe("a limit's short name", () => {
  it.each([
    ["Aave · 0.03 USDC a day", "Aave today"],
    ["Aave · take out 500 USDC a week", "Aave this week"],
    ["Uniswap · 9 USDC in total", "Uniswap in total"],
    ["Any app · 100 USDC per transaction", "Any app per transaction"],
    ["Rule b", "Rule b"],
  ])("reads %s as %s", (label, name) => {
    expect(limitName(limit(label)).name).toBe(name);
  });
});

describe("an ask's short name", () => {
  const rules = {
    asks: [],
    limits: [
      limit("Any app · 100 USDC per transaction", "any"),
      limit("Aave · 0.03 USDC a day", "aave"),
    ],
  } as AomiCommitRules;

  it.each([
    ["Over your Aave limit", "aave"],
    ["Over your limit", "any"],
    ["Over your limit", undefined],
  ])("is %s", (name, id) => {
    expect(
      askName(rules, ask("over_rule", "Above your rule · 0.01 USDC over", id)),
    ).toBe(name);
  });

  it("is what the server calls anything else", () => {
    expect(askName(rules, ask("new_address", "New address · 0x9a1b…"))).toBe(
      "New address",
    );
  });
});
