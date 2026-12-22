import { expect, it } from "vitest";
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
