import assert from "node:assert/strict";
import { test } from "node:test";
import type { GuidedBlock } from "../../../packages/widget/src/frame/guided-evidence";
import replayed from "./replayed-readings.json";
import {
  assess,
  blockProblem,
  brokenCharts,
  reviewReply,
  taskEvidence,
  verdict,
  type Evidence,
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
  const review = reviewReply(
    "The price is missing.\n\n{{prompt:Check again|Refresh the price}}",
    [],
    {
      facts: [{ text: "Missing price" }, { text: "Cost unknown" }],
      result: {
        status: "partial",
        headline: "Cannot verify",
        action: {
          kind: "explore",
          target: "conversation",
          label: "Explore alternatives",
          gate: "guest",
        },
      },
    },
  );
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
      result: {
        ...result,
        action: { ...action, kind: "swap", target: "USDC" },
      },
    } as const;
    const lend = {
      facts,
      result: {
        ...result,
        action: { ...action, kind: "lend", target: "pool" },
      },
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

// Real tool results, trimmed. The blocks replay them with copy written for
// tests, so they say nothing about what a model would answer.
const { aave, utilization, compound, solanaQuote } = replayed.reads;
const blocks = replayed.replayedBlocks as unknown as Record<
  "aave" | "compound" | "solana",
  GuidedBlock
>;
const NO_RATE = "missing lending target";
const NO_QUOTE = "missing swap quote";
const task = { call: "batch:1", agent: "child", truncated: false };
/** The same read with some of its result, or of its transaction, replaced. */
const changed = (read: Evidence, result: object, tx?: object): Evidence => {
  const was = read.result as { tx?: object };
  return {
    ...read,
    result: { ...was, ...(tx && { tx: { ...was.tx, ...tx } }), ...result },
  };
};
/** The block with its offer, and the reading behind it, about another subject. */
const about = (block: GuidedBlock, subject: string, source?: string) => {
  const copy = structuredClone(block);
  const was = copy.result!.action.target;
  copy.result!.action.target = subject;
  for (const row of Object.values(copy.evidence!))
    if (row.subject === was)
      Object.assign(row, { subject, ...(source && { source }) });
  return copy;
};

test("a vault rate only backs an offer for that vault", () => {
  const vault = (address: string) =>
    `eip155:1/0xdAC17F958D2ee523a2206206994597C13D831ec7/${address}`;
  const steakhouse = vault("0xbEef047a543E45807105E51A8BBEFCc5950fcfBa");
  const block = about(blocks.aave, steakhouse, "morpho_vault_overview:t_vault");
  for (const row of Object.values(block.evidence!))
    if (row.subject === steakhouse)
      Object.assign(row, { metric: "net_apy", basis: "read" });
  assert.equal(blockProblem(block, "reply"), undefined);
  block.result!.action.target = vault(
    "0xbeef003C68896c7D2c3c60d363e8d71a49Ab2bf9",
  );
  assert.equal(blockProblem(block, "reply"), NO_RATE);
});

test("a derived supply rate passes with the contract read behind it", () => {
  assert.equal(blockProblem(blocks.aave, "reply", [aave]), undefined);
  assert.equal(
    blockProblem(blocks.compound, "reply", [utilization, compound]),
    undefined,
  );
  for (const [subject, asset] of [
    ["Ethereum USDC/Aave", "a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"],
    ["Ethereum USDT/Aave", "dac17f958d2ee523a2206206994597c13d831ec7"],
  ] as const) {
    // The backend also writes the block without the network's name.
    const block = about(blocks.aave, subject, "evm_call:t_1 at block 77353795");
    const tx = {
      chain_id: 1,
      to: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
      input: `0x35ea6a75000000000000000000000000${asset}`,
    };
    assert.equal(
      blockProblem(block, "reply", [changed(aave, {}, tx)]),
      undefined,
    );
    assert.equal(blockProblem(block, "reply", [aave]), NO_RATE);
  }
});

test("a derived supply rate fails without exactly that contract read", () => {
  const word = (n: number) => n.toString(16).padStart(64, "0");
  const otherAsset = `0x35ea6a75${word(1)}`;
  const cases: [string, GuidedBlock, Evidence[]][] = [
    ["no evidence", blocks.aave, []],
    ["wrong chain", blocks.aave, [changed(aave, {}, { chain_id: 1 })]],
    [
      "wrong contract",
      blocks.aave,
      [changed(aave, {}, { to: compound.result.tx.to })],
    ],
    ["wrong asset", blocks.aave, [changed(aave, {}, { input: otherAsset })]],
    ["different block", blocks.aave, [changed(aave, { served_block: 1 })]],
    ["failed read", blocks.aave, [changed(aave, { success: false })]],
    ["error", blocks.aave, [changed(aave, { error: "reverted" })]],
    ["child read", blocks.aave, [{ ...aave, task }]],
    ["Compound reads for Aave", blocks.aave, [utilization, compound]],
    ["Aave read for Compound", blocks.compound, [aave]],
    [
      "unlisted venue",
      about(blocks.aave, "Base USDC/Morpho"),
      [aave, utilization, compound],
    ],
    [
      "another network in the source",
      about(
        blocks.aave,
        "Base USDC/Aave",
        "evm_call:t_1 at Ethereum block 77353795",
      ),
      [aave],
    ],
    ["no utilization", blocks.compound, [compound]],
    ["no supply rate", blocks.compound, [utilization]],
    [
      "utilization mismatch",
      blocks.compound,
      [changed(utilization, { result: `0x${word(1)}` }), compound],
    ],
    [
      "utilization at another block",
      blocks.compound,
      [changed(utilization, { served_block: 77353797 }), compound],
    ],
    [
      "utilization of another market",
      blocks.compound,
      [changed(utilization, {}, { to: aave.result.tx.to }), compound],
    ],
    [
      "utilization from a child",
      blocks.compound,
      [{ ...utilization, task }, compound],
    ],
  ];
  for (const [name, block, evidence] of cases)
    assert.equal(blockProblem(block, "reply", evidence), NO_RATE, name);
  // The model's own words for the call prove nothing.
  const claimed = {
    ...changed(aave, {}, { to: compound.result.tx.to }),
    input: { to: "aomi/aave.pool", arguments: ["aomi/aave.usdc"] },
  };
  assert.equal(blockProblem(blocks.aave, "reply", [claimed]), NO_RATE);
});

test("a Solana quote backs only its own verified pair", () => {
  const { input_token: usdc, output_token: nvdax } = solanaQuote.result;
  assert.equal(blockProblem(blocks.solana, "reply", [solanaQuote]), undefined);
  const target = (from: string, to: string, net = "solana:mainnet-beta") =>
    about(blocks.solana, `${net}/${from}→${to}`);
  const cases: [string, GuidedBlock, Evidence][] = [
    ...(["input_token", "output_token"] as const).map(
      (side): [string, GuidedBlock, Evidence] => [
        `unverified ${side}`,
        blocks.solana,
        changed(solanaQuote, {
          [side]: { ...solanaQuote.result[side], verified: false },
        }),
      ],
    ),
    ...["0", "00", "-1", "1.5", "", 36699294].map(
      (raw): [string, GuidedBlock, Evidence] => [
        `raw ${JSON.stringify(raw)}`,
        blocks.solana,
        changed(solanaQuote, { expected_output: { raw } }),
      ],
    ),
    ["error", blocks.solana, changed(solanaQuote, { error: "no route" })],
    ["child quote", blocks.solana, { ...solanaQuote, task }],
    ["reversed", target(nvdax.mint, usdc.mint), solanaQuote],
    [
      "another token",
      target(usdc.mint, "So11111111111111111111111111111111111111112"),
      solanaQuote,
    ],
    [
      "another cluster",
      target(usdc.mint, nvdax.mint, "solana:devnet"),
      solanaQuote,
    ],
  ];
  for (const [name, block, quote] of cases)
    assert.equal(blockProblem(block, "reply", [quote]), NO_QUOTE, name);
  assert.equal(blockProblem(blocks.solana, "reply"), NO_QUOTE);
});
