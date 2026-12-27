import { describe, expect, it } from "vitest";
import { parseAomiReference, replyFacts } from "@aomi-labs/client";
import { remarkReply } from "./reply-markdown";

describe("answer references", () => {
  it("preserves the venue, network, side and owner on position mentions", () => {
    const owner = "0x" + "cd".repeat(20);
    const key = "service:aomi:hyperliquid:testnet/0/42:short:xyz:NVDA/" + owner;
    expect(parseAomiReference("position:" + key)).toEqual({
      kind: "position",
      value: key,
    });
    expect(parseAomiReference("pnl:-12.25USD")).toEqual({
      kind: "pnl",
      value: "-12.25USD",
    });
  });
  it("keeps a ticker, deployment and owner separate", () => {
    const address = "0x" + "Ab".repeat(20);
    expect(parseAomiReference("token:USDC")).toEqual({
      kind: "asset",
      value: "USDC",
    });
    expect(parseAomiReference("holding:w_1/base/" + address)).toMatchObject({
      kind: "holding",
      owner: "w_1",
      chain: "eip155:8453",
      address: address.toLowerCase(),
    });
    expect(parseAomiReference("token:eip155:8453/USDC")).toBeUndefined();
    expect(parseAomiReference("token:" + address)).toBeUndefined();
    const mint = "So11111111111111111111111111111111111111112";
    expect(
      parseAomiReference("token:solana:mainnet-beta/" + mint),
    ).toMatchObject({ address: mint });
  });
  it("rejects duplicate handles and never scans arbitrary data for facts", () => {
    const id = "out:abc/x0";
    const display = { references: { [id]: { entity: "asset:ETH" } } };
    const part = { type: "tool-call", display };
    expect(replyFacts([part]).get(id)).toEqual({ entity: "asset:ETH" });
    expect(replyFacts([part, part]).get(id)).toBeUndefined();
    const activity = { ...part, codeCallId: "read" };
    expect(replyFacts([activity, part]).get(id)).toEqual({
      entity: "asset:ETH",
    });
    expect(replyFacts([activity]).size).toBe(0);
    expect(replyFacts([{ type: "tool-call", result: display }]).size).toBe(0);
  });
  it("preserves unclosed chart source after an interrupted stream", () => {
    const value = "~~~chart bar usd\nETH | 1\nBTC | 2";
    const child = {
      type: "code",
      value: "ETH | 1\nBTC | 2",
      lang: "chart",
      meta: "bar usd",
      position: { start: { offset: 0 }, end: { offset: value.length } },
    };
    const tree = { type: "root", children: [child] };
    remarkReply()(tree, { value });
    expect(tree.children[0]).toBe(child);
  });
  it("allows signed performance only, with no arbitrary style or remote icon", () => {
    for (const id of [
      "pnl:BUY",
      "pnl:1%",
      "asset:https://example.com",
      "package:aomi/../../foo",
      "icon:coin",
    ])
      expect(parseAomiReference(id)).toBeUndefined();
  });
});

it("recognizes pinned private workflows, schedules and run receipts", () => {
  const value = "{{workflow:wf_01@2}} {{schedule:job-1@1}} {{run:job-1}}";
  const tree = { type: "root", children: [{ type: "text", value }] };
  remarkReply()(tree, { value });
  expect(
    tree.children.filter((child) => child.type === "replyLabel"),
  ).toHaveLength(3);
  expect(parseAomiReference("workflow:wf_01")).toBeUndefined();
  expect(parseAomiReference("run:../../other")).toBeUndefined();
});

it("falls back to plain display labels after 64 rich references", () => {
  const value =
    "{{asset:ETH}} ".repeat(64) + "{{asset:LsETH}} on {{chain:eip155:8453}}";
  const tree = { type: "root", children: [{ type: "text", value }] };
  remarkReply()(tree, { value });
  expect(tree.children.at(-1)?.value).toBe(" LSETH on Base");
});
