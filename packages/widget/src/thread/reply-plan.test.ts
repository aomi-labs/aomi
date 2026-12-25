import { expect, it } from "vitest";
import { remarkReply } from "./reply-markdown";
import { planRows } from "./reply-plan";

it("keeps plan figures when the model tags the margin currency", () => {
  const block = [
    "Margin | $50 | {{asset:USDC}}, isolated at 2x",
    "Notional | $99.94 | 1.73 SOL at the observed ask",
    "Entry fee | $0.045 | estimated taker fee, extra to margin",
  ].join("\n");
  expect(planRows(block)).toEqual([
    { label: "Margin", value: "$50", note: "USDC, isolated at 2x" },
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

it("resolves the same yield labels on a plan card and its sign-in sheet", () => {
  expect(planRows("Stake | 1 {{asset:LsETH}} | {{chain:eip155:8453}}")).toEqual([
    { label: "Stake", value: "1 LSETH", note: "Base" },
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

it("shortens long token amounts and leaves prices alone", () =>
  expect(
    planRows(
      "Receive | 498.697585 USDC\nETH | 0.033832 ETH\nEntry | $57.549",
    ).map((row) => row.value),
  ).toEqual(["498.69 USDC", "0.033832 ETH", "$57.549"]));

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
