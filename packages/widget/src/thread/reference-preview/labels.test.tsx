import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { replyFacts, type DisplayChip } from "@aomi-labs/client";
import type { TraceToolPart } from "@aomi-labs/client/trace";
import { BASE, SOLANA, contract, step, token } from "@/test/trace-fixtures";
import { ReplyLabel } from "../reply";
import { Reply } from "./labels";

const first = "0x" + "ab".repeat(20);
const second = "0x" + "cd".repeat(20);
const share = { ...token(BASE, "vA", first), name: "Example A" };

function call(
  id: string,
  address: string,
  name: string,
  chips: DisplayChip[],
  chain = BASE,
): TraceToolPart {
  const chip = { ...contract(chain, "aomi/example", "Example", address), name };
  return {
    type: "tool-call",
    toolName: "search_tokens",
    toolCallId: id,
    display: step("Checked", "tokens", {
      chips,
      references: { [id]: { chip } },
    }),
  };
}

function show(tools: TraceToolPart[], ...ids: string[]) {
  return render(
    <Reply.Provider value={{ tools, facts: replyFacts(tools) }}>
      {ids.map((id) => (
        <ReplyLabel id={id} key={id} />
      ))}
    </Reply.Provider>,
  );
}

const a = "out:one/x0";
const b = "out:two/x0";
it("names two shares of one issuer and retains the contract preview", () => {
  const other = { ...token(BASE, "vB", second), name: "Example B" };
  const tools = [
    call(a, first, share.name, [{ ...share, address: "0x" + "Ab".repeat(20) }]),
    call(b, second, other.name, [other]),
  ];
  const { getByText } = show(tools, a, b);
  expect(getByText("vB")).toBeTruthy();
  fireEvent.click(getByText("vA"));
  expect(getByText("Example A")).toBeTruthy();
  expect(tools[0]?.display?.references?.[a]?.chip?.label).toBe("Example");
});

it("names an additional token in the same lookup's details", () => {
  const other = { ...token(BASE, "vB", second), name: "Example B" };
  const lookup = call(a, first, share.name, [share]);
  const extra = call(b, second, other.name, [other]);
  const display = lookup.display!;
  display.references = { ...display.references, ...extra.display!.references };
  display.details = [
    { label: "Token", chip: { ...share } },
    { label: "Also", chip: other },
  ];
  const firstView = show([lookup], a, b);
  expect(firstView.getByText("vA")).toBeTruthy();
  expect(firstView.getByText("vB")).toBeTruthy();
  firstView.unmount();
  display.details.push({ label: "Token", chip: { ...share, vouched: false } });
  display.details.push({
    label: "Also",
    chip: { ...other, label: "conflict" },
  });
  expect(show([lookup], a, b).getAllByText("Example")).toHaveLength(2);
});

const cases: DisplayChip[][] = [
  [{ ...share, chain: "eip155:1" }],
  [{ ...share, address: second }],
  [{ ...share, vouched: false }],
  [{ ...share, lookalike: true }],
  [{ ...share, name: "Other" }],
  [share, { ...share, label: "other" }],
  [],
];
it.each(cases.map((chips) => ({ chips })))(
  "ignores unmatched or conflicting evidence %#",
  ({ chips }) => {
    const direct = call(a, first, share.name, chips);
    const mirror = {
      ...call(a, first, share.name, [share]),
      codeCallId: "code",
    };
    const unrelated = call(b, first, share.name, [share]);
    const view = show([mirror, direct, unrelated], a);
    expect(view.getByText("Example")).toBeTruthy();
  },
);

it("keeps mint case and duplicate handles separate", () => {
  const mint = "Ab".repeat(16);
  const asset = token(SOLANA, "vA", mint);
  const source = call(a, mint, asset.name, [asset], SOLANA);
  const other = call(b, mint.toLowerCase(), asset.name, [asset], SOLANA);
  const view = show([source, other], a, b);
  expect(view.getByText("vA")).toBeTruthy();
  expect(view.getByText("Example")).toBeTruthy();
  view.unmount();
  const duplicate = show([source, source], a);
  expect(duplicate.getByText("Reference unavailable")).toBeTruthy();
});
