import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { GuidedEvidence, type GuidedBlock } from "../guided-evidence";
import { drawingOf, drawPicture } from "./pictures";
import { formatReading, type GuidedVisual, type Reading } from "./series";
import { plainTitle } from "./words";

const reading = (over: Partial<Reading> = {}): Reading => ({
  subject: "Base USDC/Aave",
  metric: "supply_apy",
  value: "3.72",
  unit: "apy_pct",
  asOf: "2026-12-30T20:05:34.000Z",
  source: "evm_call:t_d43d69b991 at Base block 77353795",
  basis: "derived",
  ...over,
});
const compound = reading({ subject: "Base USDC/Compound", value: "2.97" });

it.each([
  ["Bitcoin", "price", "Bitcoin price"],
  ["Ethereum USDT/Morpho", "net_apy", "Ethereum USDT/Morpho · yearly rate"],
  ["eip155:1/0xdAC1/0xbEef", "net_apy", "yearly rate"],
  ["BTC", "open_interest", "BTC · open interest"],
])("titles %s %s", (subject, metric, title) => {
  expect(plainTitle(reading({ subject, metric }))).toBe(title);
});

it.each([
  ["1.9127262330431116", "apy_pct", "1.91%"],
  ["-0.00125", "pct", "−0.00125%"],
  ["1633.0504810221935", "usd", "$1,633.05"],
  ["0.013954321", "usd", "$0.01395"],
  ["12.3456789", "tokens", "12.3456789 tokens"],
])("writes %s %s", (value, unit, text) => {
  expect(formatReading(reading({ value, unit }))).toBe(text);
});

it("names the token a quote pays out", () => {
  const quote = reading({
    subject: "USDC → NVDAx on Solana",
    metric: "estimated_output",
    value: "0.36802789",
    unit: "tokens",
  });
  expect(formatReading(quote)).toBe("≈ 0.368 NVDAx");
});

it("names both ends of the fan, the higher rate on top", () => {
  const { ends } = drawPicture({
    relation: "comparison",
    event: "rates",
    rows: [
      { role: "chosen", value: compound },
      { role: "other", value: reading() },
    ],
  } as GuidedVisual)!;
  expect(ends).toMatchObject({
    rows: [
      { name: "Aave", value: "3.72%" },
      { name: "Compound", value: "2.97%" },
    ],
    note: "USDC on Base · yearly rate",
  });
});

it("draws no fan when a rate has no name", () => {
  const unnamed = drawingOf({
    relation: "comparison",
    event: "rates",
    rows: [
      { role: "chosen", value: compound },
      { role: "other", value: reading({ subject: "eip155:1/0xdAC1/0xbEef" }) },
    ],
  } as GuidedVisual);
  expect(unnamed).toMatchObject({ name: "pearl", reading: undefined });
});

it("lists readings in plain words", () => {
  const block = {
    facts: [],
    evidence: { a: reading(), b: { ...compound, basis: "user" } },
    visual: {
      relation: "comparison",
      event: "rates",
      refs: { chosen: "a", other: "b" },
    },
  } as GuidedBlock;
  render(<GuidedEvidence block={block} />);
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(
    /^Base USDC\/Aave · yearly rate · 3\.72%evm call at Base block 77353795 · Dec 30, 8:05 PM UTC$/,
  );
  expect(screen.getAllByRole("listitem")[1]).toHaveTextContent(
    "2.97%user · evm call",
  );
});
