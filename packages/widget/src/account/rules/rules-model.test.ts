import type { AomiRule, AomiRuleView } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  actionsAt,
  changeRows,
  changeTitle,
  defaultsLabel,
  draftOf,
  draftRule,
  draftSentence,
  emptyDraft,
  ownRules,
  ruleDefaults,
  withDefault,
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

const view = (rule: AomiRule) =>
  ({ rule, used: "0", held: "0", sentence: "" }) as AomiRuleView;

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

describe("a wallet's defaults", () => {
  const sends: AomiRule = {
    id: "r3",
    action: "send",
    place: { kind: "any_address" },
  };

  it("are not among the rules someone set", () => {
    const views = [view(DEFAULT), view(sends), view(DAILY)];
    expect(ownRules(views).map(({ rule }) => rule.id)).toEqual(["r2"]);
    expect(ruleDefaults(views)).toEqual({ apps: true, sends: true });
  });

  it("no longer count once a rule has ended", () => {
    const views = [
      view({ ...DEFAULT, until: 50 }),
      view({ ...DAILY, until: 50 }),
    ];
    expect(ownRules(views, 100)).toEqual([]);
    expect(ruleDefaults(views, 100).apps).toBe(false);
  });

  it("change without touching the other rules", () => {
    const off = withDefault([DEFAULT, DAILY], "apps", false);
    expect(off).toEqual([DAILY]);
    const on = withDefault(off, "sends", true);
    expect(on[0]).toBe(DAILY);
    expect(ruleDefaults(on.map((rule) => view(rule)))).toEqual({
      apps: false,
      sends: true,
    });
  });

  it.each([
    ["always ask", { apps: false, sends: false }],
    ["always go ahead", { apps: true, sends: true }],
    ["apps go ahead, sends ask", { apps: true, sends: false }],
  ])("read as %s", (label, defaults) => {
    expect(defaultsLabel(defaults)).toBe(label);
  });
});
