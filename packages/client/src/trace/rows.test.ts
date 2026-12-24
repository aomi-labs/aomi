import { describe, expect, it } from "vitest";

import { chipRank, placeMoves, type StepView } from "./rows";
import type { Display, DisplayChip } from "./types";

type Amount = Extract<DisplayChip, { kind: "amount" }>;
const solana = {
  kind: "chain",
  chain: "solana:mainnet-beta",
  icon: "chain:solana",
  label: "Solana",
} as const;
const planned: Amount = {
  kind: "amount",
  symbol: "USDC",
  icon: "token:usdc",
  chain: solana.chain,
  address: "TokenMint",
  amount: "7.25",
  label: "7.25 USDC",
  units: "7250000",
  decimals: 6,
  vouched: true,
};
const debit: Amount = { ...planned, direction: "out", label: "−7.25 USDC" };
const fee: Amount = {
  ...debit,
  symbol: "SOL",
  icon: "token:sol",
  address: undefined,
  units: "5000",
  decimals: 9,
  amount: "0.000005",
  label: "−0.000005 SOL",
};

function step(extra: Partial<Display>): { view: StepView } {
  const display: Display = {
    icon: "glyph:prepare",
    title: { running: "Working", done: "Done", source: "host" },
    tier: 1,
    chips: [],
    ...extra,
  };
  return {
    view: {
      icon: display.icon,
      title: display.title.done,
      chips: display.chips,
      quiet: false,
      done: true,
      outcome: "success",
      display,
    },
  };
}
const prepare = (chips: DisplayChip[], extra?: Partial<Display>) =>
  step({ refs: ["ix:1", "target"], chips, ...extra });
const simulate = (chips: Amount[], into = ["ix:1"]) =>
  step({ icon: "glyph:simulate", chips: [solana], moves: [{ into, chips }] });

describe("staged amounts", () => {
  it("replaces a matching nominal amount with the exact debit and keeps the fee", () => {
    const stage = prepare([solana, planned]);
    expect(placeMoves([stage])[0]).toBe(stage);
    const [row] = placeMoves([stage, simulate([fee, debit])]);
    expect(row!.view.chips).toEqual([solana, debit, fee]);
    expect(row!.view.display?.chips).toEqual([solana, planned]);
  });

  it("matches EVM addresses regardless of case", () => {
    const chain = "eip155:42161";
    const address = "0x" + "Aa".repeat(20);
    const sent = { ...debit, chain, address: address.toLowerCase() };
    const [row] = placeMoves([
      prepare([{ ...planned, chain, address }]),
      simulate([sent]),
    ]);
    expect(row!.view.chips).toEqual([sent]);
  });

  it("keeps distinct, uncertain, quoted and inexact amounts", () => {
    const variants: Partial<Amount>[] = [
      { address: "OtherMint" },
      { address: "tokenMint" },
      { chain: "solana:devnet" },
      { units: "7250001" },
      { decimals: 7 },
      { units: undefined, whole: "7.25" },
      { vouched: false },
      { all: true },
      { basis: "quoted" },
      { basis: "reported" },
    ];
    for (const variant of variants) {
      const other = { ...planned, ...variant };
      const [row] = placeMoves([prepare([other]), simulate([debit])]);
      expect(row!.view.chips).toEqual([other, debit]);
    }
  });

  it("keeps an allowance, a bridge input and an ambiguous batch separate", () => {
    const route = { ...solana, to: "eip155:8453" };
    const refs = ["ix:1", "ix:2"];
    for (const [stage, simulation] of [
      [prepare([planned], { icon: "glyph:approve" }), simulate([debit])],
      [prepare([route, planned]), simulate([debit])],
      [prepare([planned], { refs }), simulate([debit], refs)],
    ]) {
      const [row] = placeMoves([stage, simulation]);
      expect(row!.view.chips).toEqual([...stage.view.chips, debit]);
    }
    const stage = prepare([planned]);
    const other = prepare([planned]);
    const rows = placeMoves([stage, other, simulate([debit])]);
    expect(rows.slice(0, 2)).toEqual([stage, other]);
  });

  it("does not substitute a credit or choose among repeated debits", () => {
    const credit: Amount = { ...planned, direction: "in", label: "+7.25 USDC" };
    for (const moves of [[credit], [debit, debit]]) {
      const [row] = placeMoves([prepare([planned]), simulate(moves)]);
      expect(row!.view.chips).toEqual([planned, ...moves]);
    }
  });
});

it("keeps the first debit and credit together only on the simulation", () => {
  const shares = {
    ...debit,
    symbol: "jlUSDC",
    address: "Shares",
    amount: "139.7",
    units: "139680899",
    label: "−139.7 jlUSDC",
  };
  const credit: Amount = {
    ...planned,
    direction: "in",
    amount: "150",
    units: "150000359",
    label: "+150 USDC",
  };
  for (const [first, second] of [
    [fee, shares],
    [shares, fee],
  ]) {
    const chips = [first, second, credit];
    const read = step({ icon: "glyph:coins", tier: 3, chips });
    const [context, stage, simulation] = placeMoves([
      read,
      prepare([]),
      simulate(chips),
    ]);
    expect(context).toBe(read);
    expect(stage!.view.chips).toEqual(chips);
    expect(simulation!.view.chips).toEqual([solana, first, credit, second]);
    expect(simulation!.view.chips[2]).toBe(credit);
  }
  expect(chipRank(credit)).toBe(chipRank(fee));
});
