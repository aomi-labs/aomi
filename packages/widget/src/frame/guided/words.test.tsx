import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { GuidedEvidence, type GuidedBlock } from "../guided-evidence";
import { drawPicture } from "./pictures";
import { formatReading, type GuidedVisual, type Reading } from "./series";
import { plainMetric, plainSource, plainSubject } from "./words";

const VAULT = "0xbEef047a543E45807105E51A8BBEFCc5950fcfBa";
const OTHER = "0xbeef003C68896c7D2c3c60d363e8d71a49Ab2bf9";
const USDT = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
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
const vault = (address: string, value: string) =>
  reading({
    subject: `eip155:1/${USDT}/${address}`,
    metric: "net_apy",
    value,
    source: "morpho_vault_overview:t_aa",
    basis: "read",
  });
const endsOf = (chosen: Reading, other: Reading) =>
  drawPicture({
    relation: "comparison",
    event: "rates",
    rows: [
      { role: "chosen", value: chosen },
      { role: "other", value: other },
    ],
  } as GuidedVisual)!.ends!;

it("has words for a metric, and leaves an unknown one readable", () => {
  expect(plainMetric("net_apy")).toBe("yearly rate");
  expect(plainMetric("change_24h")).toBe("change over 24h");
  expect(plainMetric("open_interest")).toBe("open interest");
  expect(plainMetric("constructor")).toBe("constructor");
});

it.each([
  [reading().source, "Aave contract, Base block 77353795"],
  ["evm_call:t_1 at block 5", "Aave contract, Base block 5"],
  ["hyperliquid_funding:t_149ba69207", "Hyperliquid"],
  ["price_history:t_1", "Price history"],
  ["https://example.com/a", "https://example.com/a"],
  ["CoinGecko", "CoinGecko"],
])("names the source %s", (source, words) => {
  expect(plainSource(reading({ source }))).toBe(words);
});

it.each([
  ["Base USDC/Aave", "Aave, USDC on Base"],
  ["token:eip155:8453/native", "Network coin on Base"],
  [`token:ethereum/${USDT}`, "Token 0xdAC1…1ec7 on Ethereum"],
  [
    "token:solana:mainnet-beta/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    "Token Xsc9qv…9qEh on Solana",
  ],
  ["coingecko:usd-coin", "Usd Coin"],
  ["kalshi:FED-26", "Kalshi market FED-26"],
  ["USDC → NVDAx on Solana", "USDC → NVDAx on Solana"],
  ["BTC", "BTC"],
])("names the subject %s", (subject, words) => {
  expect(plainSubject(reading({ subject }))).toBe(words);
});

it("rounds yearly rates and estimates, and no other reading", () => {
  const rate = (value: string) => formatReading(reading({ value }));
  expect(rate("1.913877836163398")).toBe("1.91%");
  expect(rate("5.60")).toBe("5.6%");
  expect(rate("-0.5")).toBe("−0.5%");
  expect(rate("0.0004")).toBe("0.0004%");
  const quote = (value: string, subject = "USDC → NVDAx on Solana") =>
    formatReading(
      reading({ value, subject, metric: "estimated_output", unit: "tokens" }),
    );
  expect(quote("0.36802789")).toBe("≈ 0.368 NVDAx");
  expect(quote("123456.789")).toBe("≈ 123,457 NVDAx");
  expect(quote("0.0000123456")).toBe("≈ 0.0000123 NVDAx");
  expect(quote("100")).toBe("≈ 100 NVDAx");
  expect(quote("2", "A swap")).toBe("≈ 2 tokens");
  expect(
    formatReading(
      reading({ metric: "funding_rate", unit: "pct", value: "-0.00221" }),
    ),
  ).toBe("−0.00221%");
});

it("puts the higher rate on top, whichever was chosen", () => {
  const compound = reading({
    subject: "Base USDC/Compound",
    value: "2.97",
    asOf: "2026-12-30T20:05:30.000Z",
  });
  const rows = [
    { name: "Aave", value: "3.72%" },
    { name: "Compound", value: "2.97%" },
  ];
  expect(endsOf(reading(), compound)).toMatchObject({
    rows,
    note: "USDC on Base · yearly rate",
    asOf: compound.asOf,
  });
  expect(endsOf(compound, reading()).rows).toEqual(rows);
});

it("names a vault by its venue, and two of one venue apart", () => {
  const aave = reading({ subject: "Ethereum USDT/Aave", value: "3.18" });
  const ends = endsOf(vault(VAULT, "1.913"), aave);
  expect(ends.rows.map(({ name }) => name)).toEqual(["Aave", "Morpho"]);
  expect(ends.note).toBe("USDT on Ethereum · yearly rate");
  expect(
    endsOf(vault(VAULT, "2"), vault(OTHER, "1")).rows.map(({ name }) => name),
  ).toEqual(["Morpho 0xbEef…cfBa", "Morpho 0xbeef…2bf9"]);
});

it("lists readings without ids, underscores or machine times", () => {
  const block = {
    facts: [],
    evidence: {
      a: reading(),
      b: reading({ subject: "Base USDC/Compound", value: "2.97" }),
    },
    visual: {
      relation: "comparison",
      event: "rates",
      refs: { chosen: "a", other: "b" },
    },
  } as GuidedBlock;
  render(<GuidedEvidence block={block} />);
  const [first] = screen.getAllByRole("listitem");
  expect(first).toHaveTextContent(
    "Aave, USDC on Base · yearly rate · 3.72%Aave contract, Base block 77353795 · Dec 30, 8:05 PM UTC",
  );
  expect(screen.getByRole("list").textContent).not.toMatch(
    /chosen|other|t_|_|T20/,
  );
});
