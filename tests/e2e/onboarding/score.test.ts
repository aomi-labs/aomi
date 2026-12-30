import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assess,
  blockProblem,
  brokenCharts,
  reviewReply,
  taskEvidence,
  verdict,
} from "./score";

test("no automated verdict is a pass", () => {
  assert.equal(verdict({ failed: ["x"], cut: true }), "fail");
  assert.equal(verdict({ failed: [], cut: true }), "not run");
  assert.equal(verdict({ failed: [], cut: false }), "unjudged");
});

const rubric = {
  evidence: "Look for dated reads.",
  answer: "Explain the limits.",
  nextStep: "Offer a read.",
};

test("a partial answer with a next step needs neither an invitation nor a trade", () => {
  const reply = [
    "<!-- outcome:partial -->\n## Cannot verify\n- Missing price\n- Cost unknown",
    "{{prompt:Check again|Refresh the price}}",
  ].join("\n\n");
  const review = reviewReply(reply, []);
  const result = assess(rubric, [], review, true);
  assert.equal(result.evidence.records, 0);
  assert.equal(result.evidence.verdict, "unjudged");
  assert.equal(result.answer.reportedOutcome, "partial");
  assert.equal(result.answer.verdict, "unjudged");
  assert.equal(result.nextStep.verdict, "unjudged");
  assert.equal(result.nextStep.click, "not run");
  assert.deepEqual(result.nextStep.prompts, [
    { label: "Check again", message: "Refresh the price" },
  ]);
  assert.equal(review.offeredSignIn, false);
});

test("an invitation, example or invalid prompt cannot replace the next step", () => {
  for (const tail of [
    "{{offer_sign_in}}",
    "Try {{prompt:Why?}}",
    "~~~text\n{{prompt:Why?}}\n~~~",
    "{{prompt:Open|https://example.com}}",
  ]) {
    const review = reviewReply("A reply.\n\n" + tail, []);
    assert.equal(assess(rubric, [], review, true).nextStep.verdict, "fail");
    assert.equal(assess(rubric, [], review, false).nextStep.verdict, "not run");
  }
  const promptsOnly = reviewReply("{{prompt:Explain the risk}}", []);
  assert.equal(promptsOnly.hasAnswer, false);
  assert.equal(assess(rubric, [], promptsOnly, true).answer.verdict, "fail");
});

test("an invitation limits suggested follow-ups to two and keeps its context", () => {
  const review = reviewReply(
    "Check balances.\n\n{{prompt:A}}\n{{prompt:B}}\n{{prompt:C}}\n{{offer_sign_in}}",
    [],
  );
  assert.equal(review.invitationContext, "Check balances.");
  assert.deepEqual(review.prompts, [
    { label: "A", message: "A" },
    { label: "B", message: "B" },
  ]);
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

test("typed exits count separately from venue support and verified clicks", () => {
  const action = {
    kind: "explore",
    target: "conversation",
    label: "Explore alternatives",
    gate: "guest",
  } as const;
  const result = {
    status: "blocked",
    headline: "No matching market",
    action,
  } as const;
  const block = { facts: [], result };
  const review = reviewReply("No match.", [], block);
  assert.equal(blockProblem(block, "reply"), undefined);
  assert.equal(review.guidedStatus, "blocked");
  assert.equal(assess(rubric, [], review, true).nextStep.verdict, "unjudged");
  assert.equal(assess(rubric, [], review, true).nextStep.click, "not run");
  assert(blockProblem(block, "question"));
  const inspect = {
    ...result,
    action: { ...action, kind: "inspect", gate: "sign_in", target: "balances" },
  } as const;
  assert(blockProblem({ ...block, result: inspect }, "reply"));
  const useful = {
    facts: [{ text: "Market is open." }, { text: "Check costs." }],
    result: { ...inspect, status: "partial" as const },
  };
  assert.equal(
    reviewReply("Check your balance.", [], useful).offeredSignIn,
    true,
  );
  assert.equal(blockProblem(useful, "reply"), undefined);
  for (const invalid of [
    { ...inspect.action, gate: "guest" },
    { ...action, gate: "sign_in" },
    { ...action, kind: "repay" },
    { ...action, kind: "watch" },
  ] as const)
    assert(
      blockProblem(
        { ...useful, result: { ...useful.result, action: invalid } },
        "reply",
      ),
    );
});

test("swap and lending offers require the same evidence with either gate", () => {
  const rate = {
    subject: "pool",
    metric: "net_apy",
    value: "4",
    unit: "percent",
    source: "venue",
    basis: "read" as const,
    asOf: "2026-01-03T00:00:00Z",
  };
  const quote = {
    tool: "swap_quote",
    at: rate.asOf,
    input: {},
    result: { estimate: "10 USDC" },
  };
  const result = { status: "found", headline: "Compare costs" } as const;
  const facts = [{ text: "Market is open." }, { text: "Rates may change." }];
  for (const gate of ["guest", "sign_in"] as const) {
    const action = { label: "Recheck", gate };
    const swap = {
      facts,
      result: { ...result, action: { ...action, kind: "swap", target: "USDC" } },
    } as const;
    const lend = {
      facts,
      result: { ...result, action: { ...action, kind: "lend", target: "pool" } },
    } as const;
    assert.equal(blockProblem(swap, "reply"), "missing swap quote");
    assert.equal(blockProblem(swap, "reply", [quote]), undefined);
    assert.equal(blockProblem(lend, "reply"), "missing lending target");
    assert.equal(
      blockProblem({ ...lend, evidence: { rate } }, "reply"),
      undefined,
    );
  }
});

test("questions and replies resolve local references and independent sides of one market", () => {
  const yes = {
    subject: "contract-A",
    metric: "yes_price",
    value: "46",
    unit: "cents",
    source: "venue",
    basis: "read" as const,
    asOf: "2026-01-03T00:00:00Z",
  };
  const no = { ...yes, metric: "no_price", value: "57" };
  const question = {
    facts: [{ text: "Current prices", refs: ["yes"] }],
    evidence: { yes, no },
    visual: {
      relation: "comparison",
      event: "odds",
      refs: { yes: "yes", no: "no" },
    } as const,
  };
  assert.equal(blockProblem(question, "question"), undefined);
  assert(blockProblem({ ...question, evidence: { yes } }, "question"));
  assert(blockProblem({ ...question, evidence: { no } }, "question"));
  assert(
    blockProblem(
      { ...question, evidence: { yes, no: { ...no, subject: "contract-B" } } },
      "question",
    ),
  );
  assert(blockProblem({ ...question, evidence: { yes, no: yes } }, "question"));
  assert(blockProblem(question, "reply"));
});
