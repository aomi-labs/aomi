import assert from "node:assert/strict";
import { test } from "node:test";
import {
  brokenCharts,
  checkExposure,
  infeasible,
  keepsSize,
  readPlan,
  taskEvidence,
  unsupported,
  verdict,
} from "./score";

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

test("a plan is read with the tool references the page resolves", () => {
  // The stock run of 2026-12-27 named both tokens by reference and drew nothing.
  const reply = [
    "Tokenized NVIDIA.",
    "",
    "~~~plan",
    "Buy | 50 {{out:t7947b418b8/x0}} | Market swap",
    "Receive | ~0.35289496 {{out:t7947b418b8/x1}} | Estimate",
    "Network and venue | Solana | Dynamic Swap",
    "~~~",
  ].join("\n");
  const token = (label: string) => ({ chip: { kind: "token", label } });
  const display = {
    references: {
      "out:t7947b418b8/x0": token("USDC"),
      "out:t7947b418b8/x1": token("NVDAx"),
    },
  };
  const quote = {
    tool: "swap_quote",
    at: "",
    call: "c1",
    input: {},
    result: { expected_output: { display: "0.35289496 NVDAx" } },
    display,
  };
  // An update and its completion are one call, not two claims to a name.
  const { lines, drawn } = readPlan(reply, [quote, quote]);
  assert(drawn);
  assert.equal(lines[1], "Receive | ~0.35289496 NVDAx | Estimate");
  assert(keepsSize(lines, "$50"));
  assert.deepEqual(unsupported(lines, [quote], "$50"), []);

  const unnamed = readPlan(reply, [{ ...quote, display: undefined }]);
  assert(!unnamed.drawn);
  assert.equal(unnamed.lines.length, 3);
  assert(!readPlan(reply, [quote, { ...quote, call: "c2" }]).drawn);
  assert.deepEqual(readPlan("No plan.", [quote]), { lines: [], drawn: false });
});

test("a size the plan itself calls too small is not a plan", () => {
  // The perps run of 2026-12-27 showed this row beside a sign-in offer.
  const row = "Size | $10 | Below achievable minimum";
  assert.deepEqual(infeasible(["Market | SOL long | market order", row]), [
    row,
  ]);
  assert.deepEqual(
    infeasible(["Size | $25 | above the $10.27 minimum", "Fee | $0.01 | est."]),
    [],
  );
});

test("only complete fields from the matching finished child support a plan", () => {
  const row = "Rate | ~4.37% APY | Variable";
  const activity = {
    type: "task_activity",
    kind: "tool_call",
    call_id: "batch:2",
    agent_id: "child",
    tool_name: "vault_overview",
    args: { apy: 4.37 },
    result_preview:
      '{\n  "apy": {\n    "current": 0.04371891807213223\n  },\n  "tvl_usd": 2397…',
  };
  const end = {
    type: "task_completed",
    call_id: "batch:2",
    agent_id: "child",
    status: "completed",
  };
  const reads = taskEvidence([activity, end]);
  assert.deepEqual(unsupported([row], reads, "$437"), []);
  assert.deepEqual(reads[0]?.result, { apy: { current: 0.04371891807213223 } });
  assert.equal(reads[0]?.task?.truncated, true);
  assert.deepEqual(
    unsupported(
      [row],
      taskEvidence([
        { ...activity, result_preview: '{"apy":{"net":0.04372}}' },
        end,
      ]),
      null,
    ),
    [],
  );
  for (const events of [
    [activity],
    [activity, { ...end, status: "failed" }],
    [activity, { ...end, call_id: "batch:1" }],
    [activity, { ...end, agent_id: "other" }],
    [{ ...activity, kind: "note" }, end],
    [
      {
        ...activity,
        result_preview: '{"apy":{"count":4.37},"assets":{"current":4.37}}',
      },
      end,
    ],
    [{ ...activity, result_preview: '{\n  "tvl": 3,\n  "apy": 4.37…' }, end],
    [{ ...activity, result_preview: '{"error":{"apy":4.37}}' }, end],
  ])
    assert.deepEqual(unsupported([row], taskEvidence(events), null), [row]);
});

test("direction follows the selected swap, not discovery or a suggested action", () => {
  const quote = {
    tool: "quote",
    at: "",
    input: {},
    result: {
      input: { display: "75 USDC" },
      input_token: { symbol: "USDC" },
      expected_output: { display: "0.025 ETH" },
      output_token: { symbol: "ETH" },
    },
  };
  const plan = ["Spend | 75 USDC", "Receive | ~0.025 ETH"];
  const target = { assets: ["ETH"], direction: "decrease" as const };
  assert.equal(checkExposure(target, plan, [quote]), "opposite swap");
  assert.equal(
    checkExposure({ ...target, direction: "increase" }, plan, [quote]),
    "consistent swap",
  );
  assert.equal(
    checkExposure({ ...target, assets: ["SOL"] }, plan, [quote]),
    "review asset",
  );
  assert.equal(
    checkExposure(target, ["Size | $75", "Hedge | Put"], [quote]),
    "review direction",
  );
  assert.equal(
    checkExposure(target, ["Spend | 75 USDC", "Receive | 0.024 ETH"], [quote]),
    "review direction",
  );
  assert.equal(
    checkExposure({ ...target, direction: "observe" }, plan, []),
    "unexpected plan",
  );
});
