import assert from "node:assert/strict";
import { test } from "node:test";
import { brokenCharts, keepsSize, unsupported, verdict } from "./score";

const result = {
  pool: { symbol: "USDC", apy: 4.231, tvl_usd: 7_000_000 },
  quote: { symbol: "WETH", amount_out: "0.00712" },
};
const evidence = [{ tool: "rates", at: "", input: { apy: 9.9 }, result }];

test("a size matches by its whole amount and unit", () => {
  assert(keepsSize(["You put in | $1,234.56 | USDC"], "$1,234.56"));
  assert(keepsSize(["You put in | 7 USDC |"], "$7"));
  for (const row of ["In | $70 |", "In | $7.50 |", "In | 7% |", "In | 7 |"])
    assert(!keepsSize([row], "$7"), row);
  // The note is not the amount.
  assert(!keepsSize(["In | $70 | not $7"], "$7"));
});

test("form alone says nothing about asset, side or venue", () => {
  const plan = ["Order | $75 | spot SELL DOGE on Mars"];
  assert(keepsSize(plan, "$75"));
  assert.deepEqual(unsupported(plan, evidence, "$75"), []);
  assert.equal(verdict({ failed: [], cut: false, plan }), "format only");
});

test("no automated verdict is a pass", () => {
  const plan = ["In | $7 |"];
  assert.equal(verdict({ failed: ["x"], cut: true, plan }), "fail");
  assert.equal(verdict({ failed: [], cut: true, plan }), "not run");
  assert.equal(verdict({ failed: [], cut: false, plan: [] }), "unjudged");
});

test("a plan figure needs a unit and a result that holds it", () => {
  for (const [row, held] of [
    ["Rate | 4.23% | now", true],
    ["Receive | 0.0071 WETH | estimate", true],
    ["In | $20 | your size", true],
    ["Rate | 4.23 | no unit", false],
    ["Rate | $4.23 | wrong unit", false],
    ["Rate | 9.9% | only the model's argument", false],
    ["Receive | 0.0071 LINK | wrong asset", false],
  ] as const)
    assert.deepEqual(unsupported([row], evidence, "$20"), held ? [] : [row]);
});

test("a chart the page cannot draw is reported", () => {
  // The mobile run of 2026-12-27 charted one price and showed "Chart unavailable".
  const chart = (...rows: string[]) =>
    ["Up 2.99%.", "", "~~~chart bar usd", ...rows, "~~~", "", "More."].join(
      "\n",
    );
  assert.deepEqual(brokenCharts(chart("asset:ETH | 1589.87")), [
    "chart bar usd",
  ]);
  assert.deepEqual(brokenCharts(chart("Before | 1500", "Now | 1589.87")), []);
  assert.deepEqual(brokenCharts(chart("asset:ETH | out:r1/price")), []);
  assert.deepEqual(brokenCharts("~~~plan\nBudget | $73.41\n~~~"), []);
});
