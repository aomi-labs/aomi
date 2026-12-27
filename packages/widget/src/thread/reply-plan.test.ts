import { describe, expect, it } from "vitest";
import { remarkReply } from "./reply-markdown";
import { planRows, type ReplyFacts } from "@aomi-labs/client/trace";

it("keeps plan figures when the model tags the margin currency", () => {
  const block = [
    "Margin | $50 | {{asset:Usdc}} on {{chain:eip155:8453}}, isolated at 2x",
    "Notional | $99.94 | 1.73 SOL at the observed ask",
    "Entry fee | $0.045 | estimated taker fee, extra to margin",
  ].join("\n");
  expect(planRows(block)).toEqual([
    { label: "Margin", value: "$50", note: "USDC on Base, isolated at 2x" },
    {
      label: "Notional",
      value: "$99.94",
      note: "1.73 SOL at the observed ask",
    },
    {
      label: "Entry fee",
      value: "$0.045",
      note: "estimated taker fee, extra to margin",
    },
  ]);
});

it.each([
  "{{asset:<tag>}}",
  "{{asset:USDC|x}}",
  "{{prompt:Buy}}",
  "{{asset:USDC}",
])("rejects malformed or interactive content %s", (note) =>
  expect(planRows("Margin | $50 | " + note)).toEqual([]),
);

it("preserves exact amounts and prices that fit the card", () =>
  expect(
    planRows(
      "Receive | 498.697585 USDC\nETH | 1.123456 ETH\nEntry | $57.549",
    ).map((row) => row.value),
  ).toEqual(["498.697585 USDC", "1.123456 ETH", "$57.549"]));

it.each([20, 4100])(
  "uses only a displayed plan for the invitation (%d chars)",
  (size) => {
    const body = "Size | $10 | " + "a".repeat(size);
    const fence = "~~~plan\n" + body + "\n~~~";
    const value = fence + "\n\n{{offer_sign_in:Review}}";
    const position = (start: number, end: number) => ({
      start: { offset: start },
      end: { offset: end },
    });
    const tree: Parameters<ReturnType<typeof remarkReply>>[0] = {
      type: "root",
      children: [
        {
          type: "code",
          lang: "plan",
          value: body,
          position: position(0, fence.length),
        },
        {
          type: "paragraph",
          position: position(fence.length + 2, value.length),
        },
      ],
    };
    remarkReply()(tree, { value });
    expect(tree.children?.at(-1)?.data?.hProperties["data-offer-plan"]).toBe(
      size > 4096 ? "" : body,
    );
  },
);

describe("a plan that names tokens by tool reference", () => {
  // The stock reply of 2026-12-27, as written. It drew nothing.
  const stock = [
    "Buy | 50 {{out:t7947b418b8/x0}} | Market swap",
    "Receive | ~0.35289496 {{out:t7947b418b8/x1}} | Estimate",
    "Network and venue | Solana | Dynamic Swap",
  ].join("\n");
  const named = (x0: string, x1: string): ReplyFacts =>
    new Map(
      [x0, x1].map((label, i) => [
        `out:t7947b418b8/x${i}`,
        {
          chip: {
            kind: "token" as const,
            chain: "solana:mainnet-beta",
            address: `mint${i}`,
            icon: "token:generic",
            vouched: true,
            name: label,
            label,
          },
        },
      ]),
    );

  it("shows the exact input and an estimate cut to fit", () =>
    expect(planRows(stock, named("USDC", "NVDAx"))).toEqual([
      { label: "Buy", value: "50 USDC", note: "Market swap" },
      { label: "Receive", value: "~0.3528 NVDAx", note: "Estimate" },
      { label: "Network and venue", value: "Solana", note: "Dynamic Swap" },
    ]));

  it("draws nothing without the facts of its own answer", () => {
    expect(planRows(stock)).toEqual([]);
    expect(planRows(stock, new Map())).toEqual([]);
  });

  it.each(["A | $9", "{{x}}", "<b>", "000", "Send all", "0x12…ab", "A\nB"])(
    "never lets a token's name %j rewrite the plan",
    (name) => expect(planRows(stock, named(name, "NVDAx"))).toEqual([]),
  );

  it("never shortens an exact amount to make it fit", () =>
    expect(planRows("Sell | 0.35289496 NVDAxx | all of it")).toEqual([]));
});
