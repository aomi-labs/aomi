import type { AomiRule, AomiRuleView } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  actionsAt,
  draftOf,
  draftRule,
  draftSentence,
  emptyDraft,
  tabRules,
} from "./rules-model";

const DEFAULT: AomiRule = { id: "r1", place: { kind: "any_app" } };
const DAILY: AomiRule = {
  id: "r2",
  action: "take_out",
  token: "usdc",
  limit: { amount: "500", per: "day" },
  place: { kind: "app", id: "aave" },
  chains: ["eip155:8453"],
};

const view = (rule: AomiRule, used = "0") =>
  ({ rule, used, held: "0", sentence: "" }) as AomiRuleView;

describe("a rule's form", () => {
  it.each([DEFAULT, DAILY])("saves an untouched rule as it was", (rule) => {
    expect(draftRule(draftOf(rule))).toEqual(rule);
  });

  it("offers everything only without a limit", () => {
    const place = { kind: "any_app" } as const;
    expect(actionsAt({ place, per: null }, null)).toContain("any");
    expect(actionsAt({ place, per: "day" }, null)).not.toContain("any");
    expect(
      actionsAt({ place: { kind: "any_address" }, per: null }, null),
    ).toEqual(["send"]);
  });

  it("is incomplete until a limit has an amount and a token", () => {
    expect(draftRule(emptyDraft())).toBeNull();
    expect(
      draftRule({ ...emptyDraft(), token: "usdc", amount: "0" }),
    ).toBeNull();
    expect(
      draftRule({ ...emptyDraft(), token: "usdc", amount: "1,200" })?.limit,
    ).toEqual({ amount: "1200", per: "day" });
  });

  it("reads as one sentence", () => {
    expect(draftSentence(draftOf(DEFAULT), null)).toBe(
      "Use any token without a limit in Any app.",
    );
    expect(draftSentence(draftOf(DAILY), null)).toBe(
      "Take out up to 500 USDC a day from Aave on Base, back to this wallet. Resets at 00:00 UTC.",
    );
  });
});

describe("tabRules", () => {
  const views = [view(DEFAULT), view(DAILY, "400")];

  it("sorts rules by how close they are to a limit", () => {
    const ids = (tab: "Active" | "Near limit" | "No limit") =>
      tabRules(views, tab, null).map((one) => one.rule.id);
    expect(ids("Active")).toEqual(["r1", "r2"]);
    expect(ids("Near limit")).toEqual(["r2"]);
    expect(ids("No limit")).toEqual(["r1"]);
  });

  it("keeps rules for every chain when one is picked", () => {
    expect(tabRules(views, "Active", "eip155:1")).toEqual([views[0]]);
  });
});
