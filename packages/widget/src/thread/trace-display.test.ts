import { describe, expect, it } from "vitest";
import type { Display } from "@aomi-labs/client";

import {
  chipExact,
  chipIcon,
  chipMark,
  chipLabel,
  chipRank,
  chipTitle,
  foldMoved,
  groupMembers,
  groupRows,
  stepView,
  sumChips,
  withoutRepeats,
} from "./trace-display";
import {
  allowance,
  amount,
  ARBITRUM,
  balance,
  BASE,
  count,
  problem,
  quiet,
  SOLANA,
  STAGED,
  step,
  text,
  token,
  wallet,
} from "@/test/trace-fixtures";

const steps = (displays: Display[], done = true) =>
  displays.map((display, index) => ({
    view: stepView(`tool_${index}`, display, done),
    groupable: true,
  }));
const write = (noun: string, extra = {}) =>
  step("Prepared", noun, {
    tier: 1,
    icon: "glyph:prepare",
    chips: [BASE, STAGED],
    ...extra,
  });
const check = (noun: string) => step("Checked", noun);
const group = (key: string) => ({ group: { key } });

describe("a simulation's moved result", () => {
  const out = amount(BASE, "5", "USDC", { direction: "out", label: "−5 USDC" });
  const received = amount(BASE, "4.99", "USDT", {
    direction: "in",
    label: "+4.99 USDT",
  });
  const simulated = (into: string[], chip = out, extra = {}) =>
    step("Simulated", "transactions", {
      tier: 1,
      icon: "glyph:simulate",
      absorb: { kind: "simulate", into },
      result: { kind: "moved", chip, ...extra },
    });

  it("shows on the one step that staged every call it simulated, whose row it leaves", () => {
    const approval = step("Staged", "USDC approval", {
      tier: 1,
      refs: ["call:1", "eip155:8453:0xusdc"],
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    const swap = write("swap", { refs: ["call:1", "call:2"] });
    const folded = foldMoved(
      steps([
        approval,
        swap,
        simulated(["call:1", "call:2"], out, { received }),
      ]),
    );
    // Its amounts show once, after the swap's pills, never on the approval.
    expect(folded.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base"],
      ["Base", "−5 USDC", "+4.99 USDT", "Staged"],
    ]);
  });

  it("stays on the simulation when its calls are several steps' or none's", () => {
    const withdraw = write("Morpho vault withdrawal", { refs: ["tx-1"] });
    const swap = write("USDT to USDC swap", { refs: ["tx-2"] });
    const labels = (displays: Display[]) =>
      foldMoved(steps(displays)).map((s) =>
        s.view.chips.map((chip) => chip.label),
      );
    const both = simulated(["tx-1", "tx-2"], out, { received });
    expect(labels([withdraw, swap, both])).toEqual([
      ["Base", "Staged"],
      ["Base", "Staged"],
      ["Base"],
    ]);
    expect(labels([swap, both])).toEqual([["Base", "Staged"], ["Base"]]);
    // An approval staged apart is another step's call too.
    const approval = step("Staged", "USDC approval", {
      tier: 1,
      refs: ["tx-1"],
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    expect(labels([approval, swap, both])).toEqual([
      ["Base"],
      ["Base", "Staged"],
      ["Base"],
    ]);
  });

  it("moves the amount chips, in order, when several go one way (no result)", () => {
    const withdraw = write("Morpho withdrawal", { refs: ["tx-1"] });
    const usdt = amount(BASE, "3", "USDT", {
      direction: "out",
      label: "−3 USDT",
    });
    const several = step("Simulated", "transactions", {
      tier: 1,
      icon: "glyph:simulate",
      absorb: { kind: "simulate", into: ["tx-1"] },
      chips: [BASE, out, usdt, received],
    });
    const folded = foldMoved(steps([withdraw, several]));
    expect(folded.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base", "−5 USDC", "−3 USDT", "+4.99 USDT", "Staged"],
    ]);
  });

  it("goes before the row's counts and status, within four pills", () => {
    const swap = write("swap", {
      refs: ["tx-1"],
      chips: [
        BASE,
        text("package:aomi/swap", "Swap"),
        count(1, "transaction"),
        STAGED,
      ],
    });
    const [row] = foldMoved(
      steps([swap, simulated(["tx-1"], out, { received })]),
    );
    expect(row!.view.chips.map((chip) => chip.label)).toEqual([
      "Base",
      "Swap",
      "−5 USDC",
      "+4.99 USDT",
      "Staged",
    ]);
  });
});

describe("a closed header's pills", () => {
  it("drop the chain and wallet named above, unless none would be left", () => {
    const rabby = wallet("rabby", "Rabby");
    const swap = text("package:aomi/swap", "Swap");
    expect(withoutRepeats([BASE, swap, rabby], [BASE, rabby])).toEqual([swap]);
    expect(withoutRepeats([BASE, rabby], [BASE, rabby])).toEqual([BASE, rabby]);
  });

  it("rank a package target with tokens and targets, above counts and context", () => {
    expect(chipRank(text("package:aomi/swap", "Swap"))).toBe(
      chipRank(token(BASE, "USDC", "0xusdc")),
    );
    expect(chipRank(text("glyph:x", "note"))).toBe(chipRank(BASE));
  });
});

describe("grouping inside the dropdown", () => {
  const usdtGroup = group("g:5a1c0e9d2b7f4386");
  const usdt = (on: typeof BASE, value: string, name: string, extra = {}) =>
    balance(on, value, "USDT", name, { ...usdtGroup, ...extra });

  it("folds identical consecutive reads from two on: shared chips and the sum", () => {
    const rows = groupRows(
      steps([
        usdt(BASE, "0", "A"),
        usdt(BASE, "2.5", "B"),
        usdt(BASE, "0", "C"),
        quiet("Checked", "network"),
      ]),
    );
    expect(rows.map((row) => row.kind)).toEqual(["group", "step"]);
    const folded = rows[0]!;
    if (folded.kind !== "group") throw new Error("not a group");
    // A repeat folds silently: the steps' own title, no count.
    expect(folded.view.title).toBe("Checked USDT balance");
    expect(folded.view.chips.map((chip) => chip.label)).toEqual([
      "Base",
      "2.5 USDT",
    ]);
    expect(
      groupMembers(folded.steps).map((step) => step.view.chips[2]!.label),
    ).toEqual(["B", "A", "C"]);
  });

  it("keeps failed, write, differently keyed and interrupted steps apart", () => {
    const kinds = (displays: Display[]) =>
      groupRows(steps(displays)).map((row) => row.kind);
    const failed = usdt(BASE, "0", "C", problem("Rpc unavailable"));
    expect(kinds([usdt(BASE, "1", "A"), failed])).toEqual(["step", "step"]);
    const deposit = write("USDC", group("g:7c4f19a0e2b85d36"));
    expect(kinds([deposit, deposit])).toEqual(["step", "step"]);
    // Keys are opaque: another case is another key.
    const other = usdt(BASE, "1", "D", group("G:5A1C0E9D2B7F4386"));
    expect(kinds([usdt(BASE, "1", "A"), other])).toEqual(["step", "step"]);
    // Only consecutive rows fold.
    expect(
      kinds([usdt(BASE, "1", "A"), check("network"), usdt(BASE, "1", "B")]),
    ).toEqual(["step", "step", "step"]);
  });

  it("says the running title while it runs", () => {
    const rows = groupRows(
      steps(
        ["A", "B", "C"].map((name) => usdt(BASE, "1", name)),
        false,
      ),
    );
    expect(rows[0]!.kind === "group" && rows[0]!.view.title).toBe(
      "Checked USDT balance…",
    );
  });

  it("totals only distinct holders of one asset, empties by exact units", () => {
    const same = groupRows(
      steps([1, 2, 3].map(() => usdt(BASE, "5", "Rabby"))),
    )[0]!;
    expect(
      same.kind === "group" && same.view.chips.map((c) => c.label),
    ).toEqual(["Base", "Rabby"]);
    const sol = (chip: ReturnType<typeof amount>, name: string) =>
      balance(SOLANA, "0", "SOL", name, {
        chips: [SOLANA, chip, wallet("phantom", name)],
        ...usdtGroup,
      });
    const lamport = amount(SOLANA, "<0.00000001", "SOL", {
      units: "1",
      decimals: 9,
      label: "<0.00000001 SOL",
    });
    const mixed = groupRows(
      steps([
        sol(lamport, "Dust"),
        sol(amount(SOLANA, "0", "SOL"), "Empty"),
        sol(amount(SOLANA, "2", "SOL"), "Full"),
      ]),
    )[0]!;
    expect(
      mixed.kind === "group" && mixed.view.chips.map((c) => c.label),
    ).toEqual(["Solana", "2 SOL"]);
    // The label is rounded; the exact total rides along for the hover.
    expect(mixed.kind === "group" && mixed.view.chips[1]).toMatchObject({
      whole: "2.000000001",
    });
  });
});

describe("chips and plain rows", () => {
  it("draws the icon the host sends; a pile of tokens draws its marks, a lookalike warns", () => {
    // A count draws the host's glyph when it sends one ("1 transaction").
    const sent = { ...count(1, "transaction"), icon: "glyph:receipt" };
    expect(chipIcon(sent)).toBe("glyph:receipt");
    expect(chipIcon({ ...amount(BASE, "1", "PEPE"), vouched: false })).toBe(
      "token:pepe",
    );
    expect(chipIcon(count(3, "tokens"))).toBeUndefined();
    const claimed = {
      ...token(BASE, "aBasUSDC", "0x4e65"),
      icon: "token:generic",
      vouched: false,
    };
    expect(chipIcon(claimed)).toBe("token:generic");
    expect(
      chipIcon({ ...claimed, label: "0x4e65…c0ab", lookalike: true }),
    ).toBe("glyph:warning");
  });

  it("marks a token: a derivative's badge, and the host's ticker for the generic disc, vouched or not", () => {
    const bridged = { ...amount(BASE, "1", "USDC.e"), badge: "token:usdc-e" };
    expect(chipMark(bridged)).toEqual({
      badge: "token:usdc-e",
      symbol: "USDC.e",
    });
    // A verified token without an icon still shows its ticker, not "?".
    expect(chipMark(amount(BASE, "1", "VVV"))).toEqual({ symbol: "VVV" });
    expect(chipMark(token(BASE, "VVV", "0x4e65"))).toEqual({ symbol: "VVV" });
    expect(
      chipMark({ ...amount(BASE, "3", "aBasUSDC"), vouched: false }),
    ).toEqual({ symbol: "aBasUSDC" });
    expect(
      chipMark({ ...token(BASE, "USDC", "0x4e65"), lookalike: true }),
    ).toEqual({});
  });

  it("puts an amount's exact value on hover: whole tokens, else base units", () => {
    const chip = amount(BASE, "3", "USDC", { whole: "3.000424" });
    expect(chipTitle(chip)).toBe(`3.000424 USDC · ${chip.address}`);
    const raw = amount(BASE, "1,235 raw", "USDC", { units: "1234567" });
    expect(chipTitle(raw)).toBe(`1,234,567 raw USDC · ${raw.address}`);
  });

  it("sums only exact amounts of one vouched asset, in any order", () => {
    const both = (
      a: ReturnType<typeof amount>,
      b: ReturnType<typeof amount>,
    ) => {
      const ab = sumChips([a, b]);
      expect(sumChips([b, a])).toEqual(ab);
      return ab;
    };
    expect(
      both(amount(BASE, "1", "USDC"), amount(BASE, "2.5", "USDC")),
    ).toMatchObject({
      label: "3.5 USDC",
      symbol: "USDC",
      vouched: true,
    });
    // A count multiplies: "5 USDC ×2" + 3 USDC.
    const twice = amount(BASE, "5", "USDC", { count: 2 });
    expect(chipLabel(twice)).toBe("5 USDC ×2");
    expect(sumChips([twice, amount(BASE, "3", "USDC")])?.label).toBe("13 USDC");
    // The sum names the host's ticker, never words read off a label.
    expect(
      both(
        amount(BASE, "1", "USDC", { label: "1 USD Coin (bridged)" }),
        amount(BASE, "2", "USDC"),
      ),
    ).toMatchObject({ label: "3 USDC" });
    for (const other of [
      amount(ARBITRUM, "1", "USDC"), // USDC on two chains is two assets
      amount(BASE, "1", "USDC", { whole: undefined }), // not exact
      allowance(BASE, "USDC"), // `all` never adds
      amount(BASE, "1", "USDC", { symbol: undefined }), // no ticker
      amount(BASE, "1", "USDC", { symbol: "USDbC" }), // two tickers
      amount(BASE, "1", "USDC", { icon: "token:usdbc" }), // two logos
      amount(BASE, "1", "USDC", { direction: "in" }), // in never adds to out
    ])
      expect(both(amount(BASE, "1", "USDC"), other)).toBeUndefined();
  });

  it("keeps a moved total's sign, in its exact value too", () => {
    const out = (value: string) =>
      amount(BASE, value, "USDC", { direction: "out" });
    const paid = sumChips([out("1"), out("2.5")]);
    expect(paid).toMatchObject({ label: "−3.5 USDC", direction: "out" });
    expect(chipExact(paid!)).toBe("−3.5 USDC");
  });

  it("makes a plain row of a step without display: its name and status", () => {
    expect(
      stepView("evm_get_block", undefined, true, { error: "Rpc unavailable" }),
    ).toMatchObject({
      icon: "glyph:tool",
      title: "evm_get_block",
      chips: [],
      outcome: "failed",
    });
    // A serialized error preview (a child agent's step) is a failure too.
    expect(
      stepView("evm_get_block", undefined, true, '{"error":"unavailable"}')
        .outcome,
    ).toBe("failed");
    // Without display nothing says it succeeded.
    expect(stepView("evm_get_logs", undefined, true, { ok: 1 }).outcome).toBe(
      "unknown",
    );
  });

  it("shows the host's title as given, running then done", () => {
    const display = step("Checked", "Aave USDC position", {
      title: "Checked Aave USDC position",
      source: "model",
    });
    expect(stepView("t", display, false).title).toBe(
      "Checked Aave USDC position…",
    );
    expect(stepView("t", display, true).title).toBe(
      "Checked Aave USDC position",
    );
  });
});
