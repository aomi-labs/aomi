import { describe, expect, it } from "vitest";
import type { Display } from "@aomi-labs/client";

import {
  burstHeading,
  burstLine,
  chipLabel,
  chipIcon,
  groupMembers,
  groupRows,
  resultChip,
  stepView,
  sumChips,
} from "./trace-display";
import {
  allowance,
  amount,
  ARBITRUM,
  BASE,
  count,
  ETHEREUM,
  SCENARIOS,
  shown,
  SOLANA,
  STAGED,
  status,
  wallet,
} from "@/test/trace-fixtures";

const steps = (displays: Display[], done = true) =>
  displays.map((display, index) => ({
    view: stepView(`tool_${index}`, display, done),
    groupable: true,
  }));
const line = (displays: Display[]) =>
  burstLine(groupRows(steps(displays)))?.text;
const result = (displays: Display[]) =>
  resultChip(groupRows(steps(displays)))?.label;

const withdrawal = (owner: string) =>
  shown(
    `Prepared ${owner} withdrawal`,
    { verb: "Prepared", noun: "withdrawal", owner },
    1,
    `package:aomi/${owner.toLowerCase()}`,
    [BASE, STAGED],
  );
const check = (noun: string, owner?: string, tier = 3) =>
  shown(
    `Checked ${noun}`,
    { verb: "Checked", noun, owner },
    tier,
    "glyph:wallet",
    [BASE],
  );

describe("the burst line", () => {
  it("names two or three owners of one thing, no comma before and", () => {
    expect(line([withdrawal("Morpho"), withdrawal("Aave")])).toBe(
      "Prepared Morpho and Aave withdrawals",
    );
    expect(
      line([withdrawal("Morpho"), withdrawal("Aave"), withdrawal("Spark")]),
    ).toBe("Prepared Morpho, Aave and Spark withdrawals");
  });

  it("names three owners, then +N", () => {
    expect(line(["Morpho", "Aave", "Spark", "Euler"].map(withdrawal))).toBe(
      "Prepared Morpho, Aave, Spark +1 withdrawals",
    );
  });

  it("says the verb once for different things, then +N", () => {
    const write = (noun: string) =>
      shown(`Prepared ${noun}`, { verb: "Prepared", noun }, 1, "glyph:send", [
        BASE,
      ]);
    expect(line([write("USDC transfer"), write("ETH swap")])).toBe(
      "Prepared USDC transfer and ETH swap",
    );
    expect(
      line(
        ["USDC transfer", "ETH swap", "WETH wrap", "DAI transfer"].map(write),
      ),
    ).toBe("Prepared USDC transfer, ETH swap, WETH wrap +1");
  });

  it("names three reads, then +N", () => {
    expect(
      line(
        ["USDC balance", "USDT balance", "DAI balance", "ETH balance"].map(
          (n) => check(n),
        ),
      ),
    ).toBe("Checked USDC balance, USDT balance, DAI balance +1");
  });

  it("adds a read of the same owner, in time order, naming the owner once", () => {
    expect(line([check("liquidity", "Aave", 2), withdrawal("Aave")])).toBe(
      "Checked Aave liquidity and prepared withdrawal",
    );
    // Another owner's read stays out.
    expect(line([check("liquidity", "Morpho", 2), withdrawal("Aave")])).toBe(
      "Prepared Aave withdrawal",
    );
  });

  it("joins two verbs of one tier, never a third", () => {
    const found = shown(
      "Found JUP",
      { verb: "Found", noun: "JUP" },
      3,
      "glyph:search",
      [SOLANA],
    );
    const searched = shown(
      "Searched docs",
      { verb: "Searched", noun: "docs" },
      3,
      "glyph:search",
      [SOLANA],
    );
    expect(line([check("holdings"), found, searched])).toBe(
      "Checked holdings and found JUP",
    );
  });

  it("gives up detail past 56 characters", () => {
    const long = (owner: string) =>
      shown(
        `Prepared ${owner} withdrawal`,
        { verb: "Prepared", noun: "concentrated liquidity withdrawal", owner },
        1,
        "glyph:send",
        [BASE],
      );
    expect(line([long("Uniswap"), long("Aerodrome"), long("Balancer")])).toBe(
      "Prepared Uniswap +2 concentrated liquidity withdrawals",
    );
  });

  it("never leads with a context step or an absorbed approval", () => {
    const quiet = shown(
      "Activated Swap",
      { verb: "Activated", noun: "Swap" },
      4,
      "package:aomi/swap",
      [BASE],
      {
        quiet: true,
      },
    );
    const approve = shown(
      "Approve USDT",
      { verb: "Prepared", noun: "USDT approval" },
      1,
      "glyph:approve",
      [BASE],
      { absorb: { kind: "approve", into: ["eip155:8453:0xrouter"] } },
    );
    const swap = shown(
      "Prepared USDT swap",
      { verb: "Prepared", noun: "USDT swap" },
      1,
      "package:aomi/swap",
      [BASE],
      { refs: ["call:2", "eip155:8453:0xrouter"] },
    );
    const rows = groupRows(steps([quiet, approve, swap]));
    expect(burstLine(rows)).toMatchObject({
      text: "Prepared USDT swap",
      icon: "package:aomi/swap",
    });
    expect(burstLine(groupRows(steps([quiet])))).toBeNull();
  });

  it("leads with the first lead step's icon and mutes the verbs", () => {
    const rows = groupRows(steps([withdrawal("Morpho"), withdrawal("Aave")]));
    expect(burstLine(rows)).toEqual({
      text: "Prepared Morpho and Aave withdrawals",
      segments: [
        { text: "Prepared ", quiet: true },
        { text: "Morpho and Aave withdrawals", quiet: false },
      ],
      icon: "package:aomi/morpho",
    });
  });
});

describe("the Result chip", () => {
  it("shows a problem first", () => {
    const failed = shown(
      "Checked USDC balance",
      { verb: "Checked", noun: "USDC balance" },
      3,
      "token:usdc",
      [BASE, status("failed", "Failed")],
      {
        result: { kind: "problem", chip: status("failed", "Rpc unavailable") },
      },
    );
    const moved = shown(
      "Prepared swap",
      { verb: "Prepared", noun: "swap" },
      1,
      "glyph:swap",
      [BASE],
      {
        result: { kind: "moved", chip: amount(BASE, "5", "USDC") },
      },
    );
    expect(result([moved, failed])).toBe("Rpc unavailable");
  });

  it("sums money that moves in one token, and shows none for several", () => {
    const send = (value: string, symbol: string) =>
      shown(
        "Prepared transfer",
        { verb: "Prepared", noun: "transfer" },
        1,
        "glyph:send",
        [BASE],
        {
          result: { kind: "moved", chip: amount(BASE, value, symbol) },
        },
      );
    expect(result([send("0.1", "USDC"), send("0.25", "USDC")])).toBe(
      "0.35 USDC",
    );
    expect(result([send("1", "USDC"), send("1", "USDT")])).toBeUndefined();
  });

  it("answers with what reads found when nothing moves", () => {
    const holdings = (n: number) =>
      shown(
        "Checked holdings",
        { verb: "Checked", noun: "holdings" },
        3,
        "glyph:coins",
        [BASE],
        {
          result: { kind: "answer", chip: count(n, "tokens") },
        },
      );
    expect(result([holdings(4)])).toBe("4 tokens");
    // Two holdings reads may count the same token twice: no total.
    expect(result([holdings(4), holdings(6)])).toBeUndefined();
    expect(result([check("USDC balance")])).toBeUndefined();
  });
});

describe("grouping inside the dropdown", () => {
  const group = {
    key: "g:5a1c0e9d2b7f4386",
    running: "Checking {n} USDT balances",
    done: "Checked {n} USDT balances",
  };
  const usdt = (
    on: typeof BASE,
    value: string,
    name: string,
    extra: Partial<Display> = {},
  ) =>
    shown(
      "Checked USDT balance",
      { verb: "Checked", noun: "USDT balance" },
      3,
      "token:usdt",
      [on, amount(on, value, "USDT"), wallet("rabby", name)],
      { group, ...extra },
    );

  it("folds three or more steps of one key into one row at the first's place", () => {
    const quiet = shown(
      "Checked network",
      { verb: "Checked", noun: "network" },
      4,
      "glyph:network",
      [BASE],
      {
        quiet: true,
      },
    );
    const rows = groupRows(
      steps([
        usdt(BASE, "0", "A"),
        quiet,
        usdt(ARBITRUM, "2.5", "B"),
        usdt(ETHEREUM, "0", "C"),
      ]),
    );
    expect(rows.map((row) => row.kind)).toEqual(["group", "step"]);
    const folded = rows[0]!;
    if (folded.kind !== "group") throw new Error("not a group");
    expect(folded.view.title).toBe("Checked 3 USDT balances");
    expect(folded.view.chips.map((chip) => chip.label)).toEqual([
      "3 chains",
      "2.5 USDT",
      "2 empty",
    ]);
    expect(
      groupMembers(folded.steps).map((step) => step.view.chips[2]!.label),
    ).toEqual(["B", "A", "C"]);
  });

  it("keeps two alike steps and failed steps as their own rows", () => {
    expect(
      groupRows(steps([usdt(BASE, "1", "A"), usdt(BASE, "1", "B")])).map(
        (row) => row.kind,
      ),
    ).toEqual(["step", "step"]);
    const failed = usdt(BASE, "0", "C", {
      result: { kind: "problem", chip: status("failed", "Rpc unavailable") },
    });
    expect(
      groupRows(
        steps([usdt(BASE, "1", "A"), usdt(BASE, "1", "B"), failed]),
      ).map((row) => row.kind),
    ).toEqual(["step", "step", "step"]);
  });

  it("counts up while it runs", () => {
    const rows = groupRows(
      steps(
        [usdt(BASE, "1", "A"), usdt(BASE, "1", "B"), usdt(BASE, "1", "C")],
        false,
      ),
    );
    expect(rows[0]!.kind === "group" && rows[0]!.view.title).toBe(
      "Checking 3 USDT balances",
    );
  });

  it("is one phrase of the burst line", () => {
    expect(
      line([
        usdt(BASE, "1", "A"),
        usdt(BASE, "1", "B"),
        usdt(SOLANA, "1", "C"),
      ]),
    ).toBe("Checked 3 USDT balances");
  });
});

describe("chips and plain rows", () => {
  it("shows an unvouched token with a warning, never a logo", () => {
    expect(
      chipIcon({
        ...amount(BASE, "1", "PEPE"),
        vouched: false,
        label: "1 0x6982…1933",
      }),
    ).toBe("glyph:warning");
    expect(
      chipIcon({
        kind: "address",
        chain: BASE.chain,
        address: "0x69",
        label: "0x6982…1933",
      }),
    ).toBe("glyph:warning");
    expect(chipIcon(amount(BASE, "1", "USDC"))).toBe("token:usdc");
    // Vouched without a served icon: the default coin.
    expect(chipIcon(amount(BASE, "1", "USDC", { icon: undefined }))).toBe(
      "token:default",
    );
  });

  it("sums only exact amounts of one vouched asset", () => {
    expect(
      sumChips([amount(BASE, "0.1", "USDC"), amount(BASE, "0.2", "USDC")]),
    ).toMatchObject({
      label: "0.3 USDC",
      vouched: true,
    });
    // USDC on two chains is two assets.
    expect(
      sumChips([amount(BASE, "0.1", "USDC"), amount(ARBITRUM, "0.2", "USDC")]),
    ).toBeUndefined();
    // A rounded amount the host could not state exactly does not add.
    expect(
      sumChips([
        amount(BASE, "0.1", "USDC", { whole: undefined }),
        amount(BASE, "0.2", "USDC"),
      ]),
    ).toBeUndefined();
    expect(
      sumChips([amount(BASE, "all", "USDC"), amount(BASE, "1", "USDC")]),
    ).toBeUndefined();
    // The sum names the host's ticker (`symbol`), never words read off a label.
    expect(
      sumChips([
        amount(BASE, "1", "USDC", { label: "1 USD Coin (bridged)" }),
        amount(BASE, "2", "USDC"),
      ]),
    ).toMatchObject({ label: "3 USDC", symbol: "USDC" });
    // A vouched chip without a ticker gives no sum.
    expect(
      sumChips([
        amount(BASE, "1", "USDC", { symbol: undefined }),
        amount(BASE, "2", "USDC", { symbol: undefined }),
      ]),
    ).toBeUndefined();
  });

  it("gives the same total, or none, whatever order the chips come in", () => {
    const both = (
      a: ReturnType<typeof amount>,
      b: ReturnType<typeof amount>,
    ) => [sumChips([a, b]), sumChips([b, a])];
    // One chip without a ticker: no total in either order.
    expect(
      both(
        amount(BASE, "1", "USDC"),
        amount(BASE, "1", "USDC", { symbol: undefined }),
      ),
    ).toEqual([undefined, undefined]);
    // Two tickers for one address: never one of them by position.
    expect(
      both(
        amount(BASE, "1", "USDC"),
        amount(BASE, "1", "USDC", { symbol: "USDbC" }),
      ),
    ).toEqual([undefined, undefined]);
    // Two logos for one address: the same.
    expect(
      both(
        amount(BASE, "1", "USDC"),
        amount(BASE, "1", "USDC", { icon: "token:usdbc" }),
      ),
    ).toEqual([undefined, undefined]);
    // Agreeing chips: one total, the same both ways.
    const [ab, ba] = both(
      amount(BASE, "1", "USDC"),
      amount(BASE, "2.5", "USDC"),
    );
    expect(ab).toMatchObject({ label: "3.5 USDC", symbol: "USDC" });
    expect(ba).toEqual(ab);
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
    expect(stepView("evm_get_logs", undefined, true, { ok: 1 })).toMatchObject({
      title: "evm_get_logs",
      outcome: "unknown",
    });
    expect(stepView("evm_get_block", undefined, false)).toMatchObject({
      title: "evm_get_block",
      done: false,
    });
  });

  it("titles a step running, then done", () => {
    const display = check("USDC balance");
    expect(stepView("t", display, false).title).toBe("Checked USDC balance…");
    expect(stepView("t", display, true).title).toBe("Checked USDC balance");
  });
});

describe("the playground scenarios", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const bursts = scenario.parts.flatMap((part) =>
        "steps" in part ? [part.steps] : [],
      );
      expect(
        bursts.map((burst) => (burst.length === 1 ? null : line(burst))),
      ).toEqual(scenario.lines);
      expect(
        bursts.map((burst) => (burst.length === 1 ? undefined : result(burst))),
      ).toEqual(scenario.results);
    });
  }
});

/** The cases REVIEW-RV-WIDGET reproduced, as host-shaped displays. */
describe("review scenarios", () => {
  const SEPOLIA = { ...ETHEREUM, chain: "eip155:11155111", label: "Sepolia" };
  const ethBalance = (
    on: typeof BASE,
    value: string,
    name = "Rabby",
    extra: Partial<Display> = {},
  ) =>
    shown(
      "Checked ETH balance",
      { verb: "Checked", noun: "ETH balance" },
      3,
      "token:eth",
      [on, amount(on, value, "ETH"), wallet("rabby", name)],
      {
        result: { kind: "answer", chip: amount(on, value, "ETH") },
        ...extra,
      },
    );
  const simulate = (extra: Partial<Display> = {}) =>
    shown(
      "Simulated 2 transactions",
      { verb: "Simulated", noun: "2 transactions" },
      1,
      "glyph:simulate",
      [BASE, count(2, "transactions")],
      { absorb: { kind: "simulate", into: ["call:1", "call:2"] }, ...extra },
    );
  const network = shown(
    "Checked network",
    { verb: "Checked", noun: "network" },
    4,
    "glyph:network",
    [BASE],
    { quiet: true },
  );

  it("B2: a failed absorbed simulation still shows its problem", () => {
    const failed = simulate({
      result: { kind: "problem", chip: status("failed", "Rpc unavailable") },
    });
    expect(result([ethBalance(BASE, "5"), failed])).toBe("Rpc unavailable");
  });

  it("B2: a simulation with nothing to fold into leads, context never", () => {
    expect(burstLine(groupRows(steps([network, simulate()])))).toMatchObject({
      text: "Simulated 2 transactions",
      icon: "glyph:simulate",
    });
    // An all-quiet burst gets a neutral count, not a context title.
    expect(burstHeading(groupRows(steps([network, network])))).toMatchObject({
      text: "2 steps",
      icon: "glyph:stack",
    });
  });

  it("B3: never adds balances across chains or of one wallet", () => {
    expect(
      result([ethBalance(ETHEREUM, "1"), ethBalance(SEPOLIA, "2", "Other")]),
    ).toBeUndefined();
    expect(result([1, 2, 3].map(() => ethBalance(BASE, "5")))).toBeUndefined();
    // Alike measurements (one host group key) of different wallets add up.
    const alike = {
      group: { key: "g:0d3e8b1f6a29c475", running: "", done: "" },
    };
    expect(
      result([
        ethBalance(BASE, "5", "A", alike),
        ethBalance(BASE, "5", "B", alike),
      ]),
    ).toBe("10 ETH");
  });

  it("B3: groups total only distinct holders of one asset, empties by exact units", () => {
    const g = {
      group: {
        key: "g:0d3e8b1f6a29c475",
        running: "Checking {n} ETH balances",
        done: "Checked {n} ETH balances",
      },
    };
    const same = groupRows(
      steps([1, 2, 3].map(() => ethBalance(BASE, "5", "Rabby", g))),
    )[0]!;
    expect(
      same.kind === "group" && same.view.chips.map((c) => c.label),
    ).toEqual(["Base"]);
    const lamport = shown(
      "Checked SOL balance",
      { verb: "Checked", noun: "SOL balance" },
      3,
      "token:sol",
      [
        SOLANA,
        amount(SOLANA, "<0.000001", "SOL", {
          units: "1",
          decimals: 9,
          label: "<0.000001 SOL",
        }),
        wallet("phantom", "Dust"),
      ],
      g,
    );
    const solBalance = (value: string, name: string) =>
      shown(
        "Checked SOL balance",
        { verb: "Checked", noun: "SOL balance" },
        3,
        "token:sol",
        [SOLANA, amount(SOLANA, value, "SOL"), wallet("phantom", name)],
        g,
      );
    const mixed = groupRows(
      steps([lamport, solBalance("0", "Empty"), solBalance("2", "Full")]),
    )[0]!;
    expect(
      mixed.kind === "group" && mixed.view.chips.map((c) => c.label),
    ).toEqual(["Solana", "2 SOL", "1 empty"]);
    // The label is cut to six decimals; the exact total rides along.
    expect(mixed.kind === "group" && mixed.view.chips[1]).toMatchObject({
      whole: "2.000000001",
    });
  });

  it("B4: shows how many values hold an amount, and sums with it", () => {
    const twice = amount(BASE, "5", "USDC", { count: 2 });
    expect(chipLabel(twice)).toBe("5 USDC ×2");
    expect(
      chipLabel({ kind: "unbound", amount: "5", count: 3, label: "5 raw" }),
    ).toBe("5 raw ×3");
    expect(sumChips([twice, amount(BASE, "3", "USDC")])?.label).toBe("13 USDC");
  });

  it("B5: never invents a transaction count", () => {
    const sent = (n: number) =>
      shown(
        `Sent ${n} transactions`,
        { verb: "Sent", noun: `${n} transactions` },
        0,
        "wallet:rabby",
        [BASE],
      );
    expect(line([2, 4, 6, 8].map(sent))).toBe(
      "Sent 2 transactions, 4 transactions, 6 transactions +1",
    );
    expect(line([sent(2), sent(2)])).toBe("Sent 2 transactions +1");
  });

  it("G7: never repeats an owner the phrase already says", () => {
    const prepared = (noun: string, owner: string, verb = "Prepared") =>
      shown(`${verb} ${noun}`, { verb, noun, owner }, 1, "package:x", [BASE]);
    // s1: the noun names the package; s4: the verb is the package's own.
    expect(line([prepared("0xfde4…9bb2 swap to USDC", "Swap")])).toBe(
      "Prepared 0xfde4…9bb2 swap to USDC",
    );
    expect(line([prepared("0.008628 WETH", "Bridge", "Bridged")])).toBe(
      "Bridged 0.008628 WETH",
    );
    // s5: "read SPL Token SPL Token program".
    expect(
      line([
        check("ETH balance"),
        shown(
          "Read SPL Token program",
          { verb: "Read", noun: "SPL Token program", owner: "SPL Token" },
          3,
          "package:aomi/spl-token",
          [SOLANA],
        ),
      ]),
    ).toBe("Checked ETH balance and read SPL Token program");
    // Other owners still read as before.
    expect(line([withdrawal("Aave")])).toBe("Prepared Aave withdrawal");
  });

  it("G7: an empty noun names its owner, never a stray comma", () => {
    const jupiter = shown(
      "Prepared",
      { verb: "Prepared", noun: "", owner: "Jupiter" },
      1,
      "package:aomi/jupiter",
      [SOLANA],
    );
    const stage = (noun: string) =>
      shown(`Prepared ${noun}`, { verb: "Prepared", noun }, 1, "x", [SOLANA]);
    const text = line([jupiter, stage("Prepare transaction"), jupiter]);
    expect(text).not.toMatch(/ ,|, ,|,\s*\+/);
    expect(text).toBe("Prepared Jupiter, Prepare transaction +1");
    expect(line([jupiter])).toBe("Prepared Jupiter");
    const swap = shown(
      "Prepared",
      { verb: "Prepared", noun: "", owner: "Swap" },
      1,
      "package:aomi/swap",
      [BASE],
    );
    expect(line([swap, jupiter])).toBe("Prepared Swap and Jupiter");
  });

  it("G7: adds typed transaction counts of one verb", () => {
    const discarded = (n: number) =>
      shown(
        `Discarded ${n} transactions`,
        { verb: "Discarded", noun: `${n} transactions` },
        1,
        "glyph:prohibit",
        [SOLANA, count(n, "transactions")],
      );
    expect(line([discarded(9), discarded(7)])).toBe(
      "Discarded 16 transactions",
    );
  });

  it("B5: a host phrase with “and” in it still takes a second verb", () => {
    const found = shown(
      "Found JUP",
      { verb: "Found", noun: "JUP" },
      3,
      "glyph:search",
      [SOLANA],
    );
    expect(line([check("balance and history"), found])).toBe(
      "Checked balance and history and found JUP",
    );
  });

  it("B6: never groups writes", () => {
    const write = shown(
      "Deposited",
      { verb: "Deposited", noun: "USDC" },
      1,
      "package:aomi/vault",
      [BASE, STAGED],
      {
        group: {
          key: "g:7c4f19a0e2b85d36",
          running: "Depositing ×{n}",
          done: "Deposited ×{n}",
        },
      },
    );
    expect(groupRows(steps([write, write, write])).map((r) => r.kind)).toEqual([
      "step",
      "step",
      "step",
    ]);
  });
});

describe("RV-WIDGET2", () => {
  const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
  const usdcAmount = (value: string) =>
    amount(BASE, value, "USDC", { address: usdc });
  const balanceGroup = {
    key: "g:9f2c4e1a7b3d6058",
    running: "Checking {n} USDC balances",
    done: "Checked {n} USDC balances",
  };
  const usdcBalance = (value: string, holder: string) =>
    shown(
      "Checked USDC balance",
      { verb: "Checked", noun: "USDC balance" },
      3,
      "token:usdc",
      [BASE, usdcAmount(value), wallet("user", "0x…ab", holder)],
      {
        result: { kind: "answer", chip: usdcAmount(value) },
        group: balanceGroup,
      },
    );
  const usdcAllowance = (value: string, owner: string) =>
    shown(
      "Checked USDC allowance",
      { verb: "Checked", noun: "USDC allowance" },
      3,
      "token:usdc",
      [BASE, usdcAmount(value), wallet("user", "0x…cd", owner)],
      { result: { kind: "answer", chip: usdcAmount(value) } },
    );
  const holderLower = "0x00000000000000000000000000000000000000ab";

  it("A2: an approval whose spender is its own token stays visible", () => {
    const approve = shown(
      "Approve USDC",
      { verb: "Prepared", noun: "USDC approval" },
      1,
      "glyph:approve",
      [BASE, STAGED],
      {
        absorb: { kind: "approve", into: [`eip155:8453:${usdc}`] },
        refs: ["call:1", `eip155:8453:${usdc}`],
      },
    );
    expect(line([usdcBalance("5", holderLower), approve])).toBe(
      "Prepared USDC approval",
    );
  });

  it("A3: one EVM holder spelled in two cases is one holder", () => {
    expect(
      result([
        usdcBalance("5", holderLower),
        usdcBalance("5", holderLower.toUpperCase().replace("0X", "0x")),
      ]),
    ).toBeUndefined();
    const group = groupRows(
      steps([
        usdcBalance("5", holderLower),
        usdcBalance("5", holderLower.toUpperCase().replace("0X", "0x")),
        usdcBalance("5", "0x00000000000000000000000000000000000000cd"),
      ]),
    )[0]!;
    expect(
      group.kind === "group" && group.view.chips.map((c) => c.label),
    ).toEqual(["Base"]);
  });

  it("A3: Solana holders keep their case", () => {
    const sol = (holder: string) =>
      shown(
        "Checked SOL balance",
        { verb: "Checked", noun: "SOL balance" },
        3,
        "token:sol",
        [SOLANA, amount(SOLANA, "1", "SOL"), wallet("phantom", "x", holder)],
        {
          result: { kind: "answer", chip: amount(SOLANA, "1", "SOL") },
          group: { key: "g:e91b6d07c3a2f458", running: "", done: "" },
        },
      );
    expect(result([sol("AbcD"), sol("abcd")])).toBe("2 SOL");
  });

  it("A3: a balance and another owner's allowance never add up", () => {
    expect(
      result([
        usdcBalance("5", holderLower),
        usdcAllowance("3", "0x00000000000000000000000000000000000000cd"),
      ]),
    ).toBeUndefined();
  });

  it("B1: a display from before absorb targets renders unabsorbed", () => {
    const old = (absorb: string) =>
      shown(
        "Simulated 2 transactions",
        { verb: "Simulated", noun: "2 transactions" },
        1,
        "glyph:simulate",
        [BASE],
        { absorb: absorb as unknown as Display["absorb"] },
      );
    const rows = groupRows(steps([old("simulate"), old("approve")]));
    expect(() => burstHeading(rows)).not.toThrow();
    expect(burstHeading(rows).text).toBe("Simulated 2 transactions +1");
    expect(() => resultChip(rows)).not.toThrow();
  });
});

describe("TD-HOST5 allowance chips", () => {
  it("an `all` allowance never adds; a numeric one adds like any amount", () => {
    expect(
      sumChips([allowance(BASE, "USDC"), amount(BASE, "5", "USDC")]),
    ).toBeUndefined();
    expect(
      sumChips([allowance(BASE, "USDC", "5"), amount(BASE, "2", "USDC")])
        ?.label,
    ).toBe("7 USDC");
  });
});
