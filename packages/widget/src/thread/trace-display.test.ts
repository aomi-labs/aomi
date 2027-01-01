import { describe, expect, it } from "vitest";
import type { CommitView, Display } from "@aomi-labs/client";

import {
  chipExact,
  chipLabel,
  chipRank,
  chipTitle,
  groupMembers,
  groupRows,
  placeMoves,
  showToolStep,
  sumChips,
  withoutRepeats,
} from "@aomi-labs/client/trace";
import { activityRows } from "./trace-burst";
import {
  activityItems,
  chipIcon,
  chipMark,
  stepView,
  withCommitState,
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

it("folds only matched successful pages and groups consecutive child reads within a note boundary", () => {
  const read = {
    kind: "tool_call" as const,
    childSeq: 1,
    toolName: "evm_call",
    toolCallId: "origin",
    args: {},
    display: step("Checked", "balance", { group: { key: "balance" } }),
    resultPreview: "ok",
  };
  const page = {
    ...read,
    toolName: "read_tool_output",
    toolCallId: "page",
    sourceCallId: "origin",
    childSeq: 2,
    resultPreview: "clipped…",
  };
  const again = { ...read, childSeq: 3, toolCallId: "second" };
  const { rows, steps } = activityRows(
    activityItems([
      read,
      page,
      again,
      { kind: "note", text: "Next", childSeq: 4 },
      { ...read, childSeq: 5, toolCallId: "last" },
    ]),
    [],
    "run",
  );
  expect(rows).toMatchObject([
    { row: { kind: "group" } },
    { text: "Next" },
    { row: { kind: "step" } },
  ]);
  expect(steps).toHaveLength(3);
  expect(activityItems([page])).toMatchObject([{ kind: "read" }]);
  expect(
    activityItems([read, { ...page, resultPreview: '{"error":"expired"}' }]),
  ).toMatchObject([{ kind: "tool" }, { kind: "read" }]);
});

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

it("keeps activation and rejection visible but skips an already-active package", () => {
  const first = step("Activated", "package");
  const repeat = { ...first, quiet: true };
  expect(showToolStep("activate_package", first, {})).toBe(true);
  expect(showToolStep("activate_package", repeat, {})).toBe(false);
  expect(showToolStep("activate_package", repeat, { error: "denied" })).toBe(
    true,
  );
  expect(showToolStep("evm_call", repeat, {})).toBe(true);
});

describe("a simulation's moves", () => {
  const usdcOut = amount(BASE, "0.1", "USDC", {
    direction: "out",
    label: "−0.1 USDC",
  });
  const aTokenIn = amount(BASE, "0.1", "aBasUSDC", {
    direction: "in",
    label: "+0.1 aBasUSDC",
  });
  const simulated = (
    extra: Partial<Pick<Display, "absorb" | "chips" | "moves">> = {},
  ) =>
    step("Simulated", "2 transactions", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, count(2, "transactions")],
      ...extra,
    });
  const approval = step("Prepared", "USDC approval", {
    tier: 1,
    icon: "glyph:approve",
    chips: [BASE, allowance(BASE, "USDC", "0.1")],
    refs: ["call:1", "eip155:8453:0xusdc"],
    absorb: { kind: "approve", into: ["eip155:8453:0xpool"] },
  });
  const supply = write("Aave USDC supply", {
    chips: [BASE, amount(BASE, "0.1", "USDC"), STAGED],
    refs: ["call:2", "eip155:8453:0xpool"],
  });
  const labels = (displays: Display[]) =>
    placeMoves(steps(displays)).map((s) =>
      s.view.chips.map((chip) => chip.label),
    );

  it("places workflow movements like chat without moving notes or guessing missing stages", () => {
    const simulation = simulated({
      moves: [{ into: ["call:2"], chips: [usdcOut, aTokenIn] }],
    });
    const trace = [approval, supply, simulation];
    const render = (displays: (Display | undefined)[]) =>
      activityRows(
        activityItems(
          displays.map((display, childSeq) =>
            display
              ? {
                  kind: "tool_call",
                  toolName: "evm_call",
                  args: undefined,
                  display,
                  resultPreview: "",
                  childSeq,
                }
              : { kind: "note", text: "Note", childSeq },
          ),
        ),
        [],
        "run",
      );
    const { steps, rows } = render([approval, undefined, supply, simulation]);
    expect(rows[1]).toMatchObject({ text: "Note" });
    expect(steps.map(({ view }) => view.chips.map((c) => c.label))).toEqual(
      labels(trace),
    );
    expect(render([simulation]).steps[0]?.view.chips).toContainEqual(aTokenIn);
  });

  it("go on the step that staged each transaction; the approval keeps its limit, the simulation its row", () => {
    expect(
      labels([
        approval,
        supply,
        simulated({
          moves: [{ into: ["call:2"], chips: [usdcOut, aTokenIn] }],
        }),
      ]),
    ).toEqual([
      ["Base", "0.1 USDC"],
      // After the step's own amount, before its status.
      ["Base", "0.1 USDC", "−0.1 USDC", "+0.1 aBasUSDC", "Staged"],
      ["Base", "−0.1 USDC", "+0.1 aBasUSDC", "2 transactions"],
    ]);
  });

  it("nets intermediate tokens using exact amounts, keeping residuals and ignoring approvals", () => {
    const withdraw = write("Withdraw", { refs: ["call:1"] });
    const deposit = write("Deposit", { refs: ["call:3"] });
    const receive = amount(BASE, "0.5", "USDC", {
      direction: "in",
      label: "+0.5 USDC",
      units: "500038",
      decimals: 6,
    });
    const batch = (units: string) =>
      simulated({
        chips: [BASE, count(3, "transactions")],
        moves: [
          {
            into: ["call:1"],
            chips: [
              amount(BASE, "0.5", "aBasUSDC", {
                direction: "out",
                label: "−0.5 aBasUSDC",
              }),
              receive,
            ],
          },
          {
            into: ["call:3"],
            chips: [
              { ...receive, units, direction: "out", label: "−0.5 USDC" },
              amount(BASE, "0.4357", "fUSDC", {
                direction: "in",
                label: "+0.4357 fUSDC",
              }),
            ],
          },
        ],
      });
    const approve = { ...approval, refs: ["call:2"] };
    expect(labels([withdraw, approve, deposit, batch("500036")])).toEqual([
      ["Base", "−0.5 aBasUSDC", "+0.5 USDC", "Staged"],
      ["Base", "0.1 USDC"],
      ["Base", "−0.5 USDC", "+0.4357 fUSDC", "Staged"],
      ["Base", "−0.5 aBasUSDC", "+0.4357 fUSDC", "+0.000002 USDC"],
    ]);
    expect(labels([batch("500038")])[0]).toEqual([
      "Base",
      "−0.5 aBasUSDC",
      "+0.4357 fUSDC",
      "3 transactions",
    ]);
    expect(labels([batch("500040")])[0]).toContain("−0.000002 USDC");
  });

  it("never nets unrelated assets or different simulation attempts", () => {
    const incoming = amount(BASE, "0.1", "USDC", {
      direction: "in",
      label: "+0.1 USDC",
    });
    for (const other of [
      { ...incoming, chain: ARBITRUM.chain },
      { ...incoming, address: "another" },
      { ...incoming, vouched: false },
      { ...incoming, whole: undefined },
    ]) {
      const row = simulated({
        moves: [{ into: ["call:1"], chips: [usdcOut, other] }],
      });
      expect(labels([row])[0]).toEqual([
        "Base",
        "−0.1 USDC",
        "+0.1 USDC",
        "2 transactions",
      ]);
    }
    const leg = (chip: typeof incoming) =>
      simulated({ moves: [{ into: ["call:1"], chips: [chip] }] });
    expect(labels([leg(usdcOut), leg(incoming)])).toEqual([
      ["Base", "−0.1 USDC", "2 transactions"],
      ["Base", "+0.1 USDC", "2 transactions"],
    ]);
  });

  it("includes overflow movements in the total and puts excess assets in details", () => {
    const sent = ["USDC", "ETH", "DAI", "WETH"].map((symbol) =>
      amount(BASE, "1", symbol, { direction: "out", label: "−1 " + symbol }),
    );
    const incoming = amount(BASE, "1", "USDC", {
      direction: "in",
      label: "+1 USDC",
    });
    const [row] = placeMoves(
      steps([
        simulated({
          moves: [
            {
              into: ["call:1"],
              chips: sent,
              details: [
                { label: "Received", chip: incoming },
                { label: "Received", chip: aTokenIn },
              ],
            },
          ],
        }),
      ]),
    );
    expect(row!.view.chips.map((c) => c.label)).toEqual([
      "Base",
      "−1 ETH",
      "−1 DAI",
      "−1 WETH",
    ]);
    expect(row!.view.display?.details).toEqual([
      { label: "Received", chip: aTokenIn },
    ]);
  });

  it("keeps both sides of a swap when the prepared row already has four chips", () => {
    const spent = amount(BASE, "0.000072", "ETH", {
      direction: "out",
      label: "−0.000072 ETH",
    });
    const got = amount(BASE, "0.103714", "USDC", {
      direction: "in",
      label: "+0.1037 USDC",
    });
    const swap = write("Base ETH swap", {
      refs: ["call:1"],
      chips: [
        BASE,
        text("package:aomi/swap", "Swap"),
        wallet("rabby", "Rabby"),
        spent,
      ],
    });
    const [row] = placeMoves(
      steps([
        swap,
        simulated({ moves: [{ into: ["call:1"], chips: [spent, got] }] }),
      ]),
    );
    expect(row!.view.chips).toEqual([...swap.chips, got]);
  });

  it("give each of two prepares its own, with their details", () => {
    const withdraw = write("Aave withdrawal", { refs: ["call:3"] });
    const swap = write("USDC to USDT swap", {
      refs: ["call:5"],
      details: [{ label: "Route", value: "Uniswap" }],
    });
    const sent = { label: "Sent", chip: usdcOut };
    // Stored before 8 Dec with `absorb`, which no longer folds the row.
    const rows = placeMoves(
      steps([
        withdraw,
        swap,
        simulated({
          absorb: { kind: "simulate", into: ["call:3", "call:5"] },
          moves: [
            { into: ["call:3"], chips: [aTokenIn] },
            { into: ["call:5"], chips: [usdcOut], details: [sent] },
          ],
        }),
      ]),
    );
    expect(rows.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base", "+0.1 aBasUSDC", "Staged"],
      ["Base", "−0.1 USDC", "Staged"],
      ["Base", "−0.2 USDC", "+0.1 aBasUSDC", "2 transactions"],
    ]);
    expect(rows[0]!.view.display?.details).toBeUndefined();
    expect(rows[1]!.view.display?.details).toEqual([
      { label: "Route", value: "Uniswap" },
      sent,
    ]);
    expect(rows[2]!.view.display?.details).toBeUndefined();
  });

  it("keep the row's lines within twelve, in order, the rest counted", () => {
    const own = Array.from({ length: 11 }, (_, i) => ({
      label: `n${i}`,
      value: "1",
    }));
    const swap = write("USDC to USDT swap", { refs: ["call:5"], details: own });
    const sent = { label: "Sent", chip: usdcOut };
    const got = { label: "Received", chip: aTokenIn };
    const [row] = placeMoves(
      steps([
        swap,
        simulated({
          absorb: { kind: "simulate", into: ["call:5"] },
          moves: [{ into: ["call:5"], chips: [usdcOut], details: [sent, got] }],
        }),
      ]),
    );
    expect(row!.view.display?.details).toEqual([...own, { label: "+2 more" }]);
  });

  it("stay on the simulation row when no step holds them, which then stays", () => {
    const sent = { label: "Sent", chip: usdcOut };
    const rows = placeMoves(
      steps([
        supply,
        simulated({
          absorb: { kind: "simulate", into: ["call:2", "call:9"] },
          moves: [
            { into: ["call:2"], chips: [aTokenIn] },
            { into: ["call:9"], chips: [usdcOut], details: [sent] },
          ],
        }),
      ]),
    );
    expect(rows.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base", "0.1 USDC", "+0.1 aBasUSDC", "Staged"],
      ["Base", "−0.2 USDC", "+0.1 aBasUSDC", "2 transactions"],
    ]);
    expect(rows[1]!.view.display?.details).toBeUndefined();
  });

  it("still place without `absorb`, and the row keeps the changes no transaction ran", () => {
    const unplaced = amount(BASE, "1", "USDC", {
      direction: "out",
      label: "−1 USDC",
    });
    expect(
      labels([
        supply,
        simulated({
          chips: [BASE, unplaced, count(2, "transactions")],
          moves: [{ into: ["call:2"], chips: [aTokenIn] }],
        }),
      ]),
    ).toEqual([
      ["Base", "0.1 USDC", "+0.1 aBasUSDC", "Staged"],
      ["Base", "−1 USDC", "+0.1 aBasUSDC", "2 transactions"],
    ]);
  });
});

describe("a simulation stored before `moves`", () => {
  const out = amount(BASE, "5", "USDC", { direction: "out", label: "−5 USDC" });
  const received = amount(BASE, "4.99", "USDT", {
    direction: "in",
    label: "+4.99 USDT",
  });
  // Its amounts were its own chips too, and its `result`.
  const simulated = (into: string[], chip = out, extra = { received }) =>
    step("Simulated", "transactions", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, chip, extra.received],
      absorb: { kind: "simulate", into },
      result: { kind: "moved", chip, ...extra },
    });

  it("keeps the original amounts and places a copy on the one matching preparation", () => {
    const approval = step("Staged", "USDC approval", {
      tier: 1,
      refs: ["call:1", "eip155:8453:0xusdc"],
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    const swap = write("swap", { refs: ["call:1", "call:2"] });
    const rows = placeMoves(
      steps([approval, swap, simulated(["call:1", "call:2"])]),
    );
    expect(rows.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base"],
      ["Base", "−5 USDC", "+4.99 USDT", "Staged"],
      ["Base", "−5 USDC", "+4.99 USDT"],
    ]);
  });

  it("stays on the simulation when its calls are several steps' or none's", () => {
    const withdraw = write("Morpho vault withdrawal", { refs: ["tx-1"] });
    const swap = write("USDT to USDC swap", { refs: ["tx-2"] });
    const labels = (displays: Display[]) =>
      placeMoves(steps(displays)).map((s) =>
        s.view.chips.map((chip) => chip.label),
      );
    const both = simulated(["tx-1", "tx-2"]);
    const kept = ["Base", "−5 USDC", "+4.99 USDT"];
    expect(labels([withdraw, swap, both])).toEqual([
      ["Base", "Staged"],
      ["Base", "Staged"],
      kept,
    ]);
    expect(labels([swap, both])).toEqual([["Base", "Staged"], kept]);
    // An approval staged apart is another step's call too.
    const approval = step("Staged", "USDC approval", {
      tier: 1,
      refs: ["tx-1"],
      absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] },
    });
    expect(labels([approval, swap, both])).toEqual([
      ["Base"],
      ["Base", "Staged"],
      kept,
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
    const rows = placeMoves(steps([withdraw, several]));
    expect(rows.map((s) => s.view.chips.map((chip) => chip.label))).toEqual([
      ["Base", "−5 USDC", "−3 USDT", "+4.99 USDT", "Staged"],
      ["Base", "−5 USDC", "−3 USDT", "+4.99 USDT"],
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
    const [row] = placeMoves(steps([swap, simulated(["tx-1"])]));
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

  it("never totals quotes: two routes' quotes fold without a sum", () => {
    const quote = (route: string, value: string) =>
      step("Quoted", "USDC", {
        chips: [
          BASE,
          text("glyph:search", route),
          amount(BASE, value, "USDC", {
            basis: "quoted",
            label: `≈ ${value} USDC`,
          }),
        ],
        ...group("g:0b1c2d3e4f5a6b7c"),
      });
    const [folded] = groupRows(
      steps([quote("Route A", "10"), quote("Route B", "11")]),
    );
    expect(folded!.kind).toBe("group");
    expect(
      folded!.kind === "group" && folded!.view.chips.map((c) => c.label),
    ).toEqual(["Base"]);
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
    const debt = amount(BASE, "0.5", "GHO debt", {
      icon: "token:gho",
      badge: "package:aomi/aave",
      direction: "in",
    });
    expect(both(debt, debt)).toMatchObject({
      label: "+1 GHO debt",
      icon: "token:gho",
      badge: "package:aomi/aave",
    });
    expect(both(debt, { ...debt, badge: undefined })).toBeUndefined();
    // Separate legs with the same amount both contribute to the total.
    const five = amount(BASE, "5", "USDC");
    expect(sumChips([five, five, amount(BASE, "3", "USDC")])?.label).toBe(
      "13 USDC",
    );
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
      amount(BASE, "1", "USDC", { basis: "quoted" }), // a quote never adds
      amount(BASE, "1", "USDC", { basis: "reported" }), // nor a reported fill
    ])
      expect(both(amount(BASE, "1", "USDC"), other)).toBeUndefined();
  });

  it("keeps a package's quote or fill marker in the exact value", () => {
    const quote = amount(BASE, "10", "USDC", {
      basis: "quoted",
      label: "≈ 10 USDC",
      whole: "10.000001",
    });
    expect(chipExact(quote)).toBe("≈ 10.000001 USDC");
    expect(chipExact({ ...quote, basis: "reported" })).toBe(
      "10.000001 USDC reported",
    );
    const loose = {
      kind: "unbound" as const,
      amount: "1.235M",
      label: "≈ 1.235M ZZZ",
      whole: "1234567.5",
      symbol: "ZZZ",
      basis: "quoted" as const,
    };
    expect(chipExact(loose)).toBe("≈ 1,234,567.5 ZZZ");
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

describe("a step that asked Aomi to sign", () => {
  const view = (status: string, label: string, outcome: StepView["outcome"]) =>
    ({
      icon: "glyph:sign",
      title: "Supplied USDC",
      quiet: false,
      done: true,
      outcome,
      chips: [{ kind: "status", status, label }],
    }) as StepView;
  const commit = (extra: Partial<CommitView>) =>
    ({ commit_id: "c1", signing_mode: "auto", ...extra }) as CommitView;
  const result = JSON.stringify({ commits: [{ commit_id: "c1" }] });
  const failure_code = "commit_send_insufficient_funds";

  it("doesn't wait for anybody while Aomi sends it", () => {
    const asked = view("awaiting_signature", "Awaiting signature", "waiting");
    const at = (extra: Partial<CommitView>) =>
      withCommitState(asked, result, [commit(extra)]);
    expect(at({ state: "needs_signature" })).toMatchObject({
      outcome: "success",
      chips: [{ status: "pending", label: "Signing…" }],
    });
    expect(at({ state: "awaiting_broadcast", failure_code })).toMatchObject({
      chips: [{ status: "pending", label: "Trying again" }],
    });
    // The person's own signature, and somebody else's commit.
    expect(at({ state: "needs_signature", signing_mode: undefined })).toBe(
      asked,
    );
    expect(at({ commit_id: "c2", state: "needs_signature" })).toBe(asked);
  });

  it("says Not sent for one that never went out, and Reverted for one that did", () => {
    const over = view("failed", "Reverted", "failed");
    const at = (code: string) =>
      withCommitState(over, result, [
        commit({ state: "failed", transaction_id: "0xa", failure_code: code }),
      ]);
    expect(at(failure_code).chips).toEqual([
      expect.objectContaining({ status: "failed", label: "Not sent" }),
    ]);
    expect(at("commit_chain_reverted")).toBe(over);
  });
});
