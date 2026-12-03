import { describe, expect, it } from "vitest";
import type { Display } from "@aomi-labs/client";

import {
  burstLine,
  chipIcon,
  groupMembers,
  groupRows,
  resultChip,
  stepView,
  sumChips,
} from "./trace-display";
import {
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

  it("counts four owners or more", () => {
    expect(line(["Morpho", "Aave", "Spark", "Euler"].map(withdrawal))).toBe(
      "Prepared 4 withdrawals",
    );
  });

  it("says the verb once for different things, then counts writes", () => {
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
    ).toBe("Prepared 4 transactions");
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
      "Prepared 3 concentrated liquidity withdrawals",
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
      { absorb: "approve" },
    );
    const swap = shown(
      "Prepared USDT swap",
      { verb: "Prepared", noun: "USDT swap" },
      1,
      "package:aomi/swap",
      [BASE],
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
    expect(result([holdings(4), holdings(6)])).toBe("10 tokens");
    expect(result([check("USDC balance")])).toBeUndefined();
  });
});

describe("grouping inside the dropdown", () => {
  const group = {
    key: "balance:usdt",
    running: "Checking USDT in {n} wallets",
    done: "Checked USDT in {n} wallets",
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
    expect(folded.view.title).toBe("Checked USDT in 3 wallets");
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
      "Checking USDT in 3 wallets",
    );
  });

  it("is one phrase of the burst line", () => {
    expect(
      line([
        usdt(BASE, "1", "A"),
        usdt(BASE, "1", "B"),
        usdt(SOLANA, "1", "C"),
      ]),
    ).toBe("Checked USDT in 3 wallets");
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
  });

  it("sums only one vouched ticker", () => {
    expect(
      sumChips([amount(BASE, "0.1", "USDC"), amount(ARBITRUM, "0.2", "USDC")]),
    ).toMatchObject({
      label: "0.3 USDC",
      vouched: true,
    });
    expect(
      sumChips([amount(BASE, "all", "USDC"), amount(BASE, "1", "USDC")]),
    ).toBeUndefined();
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
    expect(stepView("evm_get_block", undefined, false)).toMatchObject({
      title: "evm_get_block",
      done: false,
      outcome: "success",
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
