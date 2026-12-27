import type { AomiRule, AomiRuleView } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  actionsAt,
  changeRows,
  changeTitle,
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
    // A comma is a decimal point to some and a thousands mark to others.
    for (const amount of ["1,5", "1,200"])
      expect(draftRule({ ...emptyDraft(), token: "usdc", amount })).toBeNull();
    expect(
      draftRule({ ...emptyDraft(), token: "usdc", amount: "1.5" })?.limit,
    ).toEqual({ amount: "1.5", per: "day" });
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

describe("a rule change", () => {
  const raised: AomiRule = { ...DAILY, limit: { amount: "800", per: "day" } };
  const line = (extra: object) => ({
    text: "",
    loosens: true,
    before: null,
    after: null,
    ...extra,
  });

  it("shows a rule once, with everything that changes on it", () => {
    const lines = [
      line({ before: DAILY, after: { ...raised, until: 1_800_000_000 } }),
      line({ before: DAILY, after: { ...raised, until: 1_800_000_000 } }),
    ];
    const [row, ...others] = changeRows({ lines }, null);
    expect(others).toEqual([]);
    expect(row).toMatchObject({ value: "500 → 800", loosens: true });
    expect(row!.line).toMatch(/^Aave · taking out · a day · Base · ends /);
  });

  it.each([
    ["Raise Aave limit", [line({ before: DAILY, after: raised })]],
    ["Lower Aave limit", [line({ before: raised, after: DAILY })]],
    ["Add Aave rule", [line({ after: DAILY })]],
    [
      "Change any app rule",
      [line({ before: DEFAULT, after: { ...DEFAULT, until: 1_800_000_000 } })],
    ],
    ["Remove any app rule", [line({ before: DEFAULT })]],
    ["Instant for Claude", [line({ text: "Instant for Claude" })]],
    [
      "2 rule changes",
      [line({ after: DAILY }), line({ text: "Instant for Claude" })],
    ],
  ])("is called %s", (title, lines) => {
    expect(changeTitle({ lines }, null)).toBe(title);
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
