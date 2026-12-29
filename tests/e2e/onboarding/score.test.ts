import assert from "node:assert/strict";
import { test } from "node:test";
import { brokenCharts, reviewReply, taskEvidence, verdict } from "./score";

test("no automated verdict is a pass", () => {
  assert.equal(verdict({ failed: ["x"], cut: true }), "fail");
  assert.equal(verdict({ failed: [], cut: true }), "not run");
  assert.equal(verdict({ failed: [], cut: false }), "unjudged");
});

test("records an optional invitation with the benefit actually stated", () => {
  const answer = "Compare the withdrawal terms.";
  const context = "Sign in to check the network holding your USDC.";
  assert.deepEqual(reviewReply(answer, []).offeredSignIn, false);
  assert.equal(
    reviewReply("Mention {{offer_sign_in}} in prose.", []).offeredSignIn,
    false,
  );
  assert.equal(
    reviewReply("~~~text\n{{offer_sign_in}}\n~~~", []).offeredSignIn,
    false,
  );
  const { offeredSignIn, invitationContext } = reviewReply(
    [answer, "", context, "", "{{prompt:Why?}}", "{{offer_sign_in}}"].join(
      "\n",
    ),
    [],
  );
  assert(offeredSignIn);
  assert.equal(invitationContext, context);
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
});

test("keeps the original units and precision in prose and charts for review", () => {
  const reply = [
    "Spend 50 {{out:t7947b418b8/x0}}.",
    "Receive ~0.35289496 {{out:t7947b418b8/x1}}.",
    "~~~chart bar usd",
    "Before | 1500",
    "Now | 1589.87",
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
  assert.deepEqual(reviewReply(reply, [quote, quote]).figures, [
    "Spend 50 USDC.",
    "Receive ~0.35289496 NVDAx.",
    "Before | 1500",
    "Now | 1589.87",
  ]);
  assert.match(
    reviewReply(reply, [quote, { ...quote, call: "c2" }]).figures[0]!,
    /out:/,
  );
});

test("only complete fields from the matching finished child count as evidence", () => {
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
  assert.deepEqual(reads[0]?.result, { apy: { current: 0.04371891807213223 } });
  assert.equal(reads[0]?.task?.truncated, true);
  const cut = { ...activity, result_preview: '{\n  "tvl": 3,\n  "apy": 4.37…' };
  assert.deepEqual(taskEvidence([cut, end])[0]?.result, { tvl: 3 });
  for (const events of [
    [activity],
    [activity, { ...end, status: "failed" }],
    [activity, { ...end, call_id: "batch:1" }],
    [activity, { ...end, agent_id: "other" }],
    [{ ...activity, kind: "note" }, end],

    [{ ...activity, result_preview: '{"error":{"apy":4.37}}' }, end],
  ])
    assert.deepEqual(taskEvidence(events), []);
});

test("reports the status only when the widget can draw the result", () => {
  const result =
    "<!-- outcome:partial -->\n## Check exposure\n- $5 budget\n- No match\n\nSign in to check holdings.\n\n{{offer_sign_in}}";
  assert.equal(reviewReply(result, []).guidedStatus, "partial");
  assert.equal(
    reviewReply(result.replace("No match", "{{out:t1/r0}}"), []).guidedStatus,
    undefined,
  );
});
