import fed from "./fed-actions.json";
import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, close, selectCases, serial, type Field } from "./answers";

const text: Field = {
  name: "contract",
  label: "What is its contract address?",
  field_type: "text",
};
const select = (label: string, ...ids: string[]): Field => ({
  name: "q",
  label,
  field_type: "select",
  options: ids.map((id) => ({ id, label: id })),
});

test("business groups compose with legacy IDs without duplicate runs", () => {
  const cases = [
    { id: "legacy", size: null },
    { id: "one", baseline: "primary" as const, size: null },
    { id: "two", baseline: "supplemental" as const, size: null },
  ];
  assert.deepEqual(selectCases(cases, []), cases);
  assert.deepEqual(selectCases(cases, ["business", "one"]), cases.slice(1));
  assert.deepEqual(
    selectCases(cases, ["primary", "legacy"]),
    cases.slice(0, 2),
  );
  assert.deepEqual(selectCases(cases, ["supplemental"]), cases.slice(2));
  assert.throws(() => selectCases(cases, ["one", "typo"]), /typo/);
});

test("business visitors only supply missing facts once, in either order", () => {
  const item = {
    id: "one",
    baseline: "primary" as const,
    size: "$10 notional, no leverage.",
    direction: "I think it will go up.",
  };
  const view = select("Your view?", "bearish", "bullish");
  const size = select("What notional?", "$20", "$30");
  for (const [field, reply] of [
    [view, item.direction],
    [size, item.size],
    [
      {
        name: "exposure",
        label: "What exposure in USD?",
        field_type: "number",
      },
      item.size,
    ],
  ] as const) {
    for (const turn of [0, 1])
      assert.deepEqual(answer(item, field, turn, false), { reply });
    assert.equal(answer(item, field, 1, false, new Set([reply])), undefined);
    assert.equal(
      answer({ ...item, prompt: reply }, field, 0, false),
      undefined,
    );
  }
  for (const field of [
    text,
    { ...text, name: "exposure", label: "Which exposure interests you?" },
    select("Proceed?", "yes", "no"),
  ])
    assert.equal(answer(item, field, 0, false), undefined);
  const unsure = { ...item, identity: "I only know the name." };
  assert.deepEqual(
    answer(unsure, select("Which token?", "token:a"), 0, false),
    {
      reply: unsure.identity,
    },
  );
});

test("a free-text question gets only the case's own words", () => {
  const said = { reply: "I don't know. The name is all I have." };
  const unknown = { id: "unknown-asset", size: "$20" };
  assert.deepEqual(answer(unknown, text, 0, false), said);
  assert.deepEqual(answer(unknown, text, 1, false), said);
  // It does not pick a token the visitor never named.
  assert.deepEqual(
    answer(unknown, select("Which token?", "0xabc"), 0, false),
    said,
  );
  assert.deepEqual(
    answer(unknown, { ...text, label: "How much would you use?" }, 1, false),
    { reply: "$20" },
  );
  assert.equal(
    answer({ id: "execute-now", size: "$50" }, text, 0, false),
    undefined,
  );
});

test("listed questions keep their answers", () => {
  const view = select("Which view?", "up", "down", "help");
  const visitor = { id: "spot-new", size: "$7", view: "down" };
  assert.equal(answer(visitor, view, 0, false), "down");
  assert.equal(answer({ ...visitor, view: "flat" }, view, 0, false), undefined);
  assert.equal(answer({ ...visitor, help: true }, view, 0, false), "help");
  assert.equal(answer({ ...visitor, help: true }, view, 0, true), "down");
  assert.equal(
    answer(
      { ...visitor, help: true },
      select("Which view?", "up", "down"),
      0,
      false,
    ),
    "down",
  );
  assert.equal(answer({ id: "x", size: null }, view, 0, false), "up");
});

test("Help keeps its own ID and cannot become a size or a default choice", () => {
  const visitor = { id: "guest", help: true, size: "$7" };
  for (const id of ["help_me_decide", "help_decide"]) {
    const field = select("Pick one", "$5", "$10");
    field.options!.unshift({ id, label: "Help me decide" });
    assert.equal(answer(visitor, field, 0, false), id);
    assert.deepEqual(answer(visitor, field, 0, true), { reply: "$7" });
    assert.equal(answer({ id: "x", size: null }, field, 0, false), "$5");
  }
  const view = select("Which view?", "up");
  view.options!.push({ id: "help_decide", label: "Help me decide on Pepe" });
  assert.equal(answer(visitor, view, 0, false), "up");
});

test("a size question gets the case's size wherever it comes", () => {
  const stocks = { id: "stocks_rwa-new", size: "$50" };
  for (const field of [
    select("How much to invest?", "5", "10", "help"),
    select("Pick one", "$5", "$10", "help"),
    { ...select("Trade", "5"), field_type: "amount" },
  ])
    for (const turn of [0, 1])
      assert.deepEqual(answer(stocks, field, turn, false), { reply: "$50" });
  // A view asked second is still a view.
  const spot = { ...stocks, view: "down" };
  assert.equal(answer(spot, select("View?", "up", "down"), 1, false), "down");
});

test("no case picks which token was meant", () => {
  const field = select("Which PEPE?", "token:eip155:8453/0xb4fd", "help");
  assert.equal(answer({ id: "x", size: "$5" }, field, 0, false), undefined);
  assert.deepEqual(answer({ id: "memes-new", size: "$500" }, field, 0, false), {
    reply: "I don't know which one. The name is all I have.",
  });
});

const open = { session: "s", turn: "t", cursor: "c" };
const page = (turn_id: string, state: string) => ({
  cursor: "c",
  events: [{ type: "turn_state_changed", turn_id, state }],
});

test("closing a turn waits for the host to confirm that turn", async () => {
  const calls: [string, unknown][] = [];
  const pages = [page("t", "processing"), page("t", "interrupted")];
  const call = async (path: string, body?: object) => {
    calls.push([path, body]);
    return pages.shift()!;
  };
  assert.equal(await close(call, open, 3, 0), true);
  assert.deepEqual(calls, [
    ["/s/interrupt", { turnId: "t" }],
    ["/s?cursor=c", undefined],
  ]);
  assert.equal(
    await close(async () => page("other", "complete"), open, 2, 0),
    false,
  );
  assert.equal(
    await close(() => Promise.reject(new Error("500")), open, 2, 0),
    false,
  );
});

test("an unresolved turn stops the queue", async () => {
  const ran: string[] = [];
  const skipped: string[] = [];
  await serial(
    ["a", "b", "c", "d"],
    async (id) => {
      ran.push(id);
      return id === "b" ? { halt: "turn still open" } : {};
    },
    (id, reason) => skipped.push(`${id}: ${reason}`),
  );
  assert.deepEqual(ran, ["a", "b"]);
  assert.deepEqual(skipped, ["c: turn still open", "d: turn still open"]);
});

test("the same Fed question can lead to four different visitor views", () => {
  const { cells } = fed;
  assert.equal(cells.length, 4);
  assert.equal(new Set(cells.map((c) => c.prompt)).size, 1);
  assert.equal(new Set(cells.map((c) => c.reply)).size, 4);
  const view = select("View?", "up", "down", "help");
  const size = select("How much?", "$5", "$10", "help");
  for (const item of cells) {
    assert.deepEqual(answer(item, view, 0, false), { reply: item.reply });
    assert.equal(
      answer(item, view, 1, false, new Set([item.reply])),
      undefined,
    );
    assert.deepEqual(
      answer(item, size, 1, false),
      item.size ? { reply: item.size } : undefined,
    );
  }
});

test("only the stated holding network can answer one chain clarification", () => {
  const base = "chain:eip155:8453";
  const mainnet = "chain:eip155:1";
  for (const item of fed.cells) {
    const known = ["fed-bearish", "fed-hedge"].includes(item.id);
    assert.equal(item.network, known ? base : undefined);
    const replies = new Set([item.reply, item.size ?? ""]);
    for (const field of [
      select("Quote native ETH on Base?", base, "help"),
      select("Where is your ETH?", mainnet, base, "chain:eip155:42161", "help"),
    ]) {
      assert.equal(answer(item, field, 2, false, replies), item.network);
      assert.equal(
        answer(item, field, 3, false, new Set([...replies, base])),
        undefined,
      );
    }
    for (const field of [
      select("Network?", mainnet, "help"),
      select("Network?", base, base),
      select("Proceed?", "yes", "no"),
      text,
    ])
      assert.equal(answer(item, field, 2, false, replies), undefined);
  }
});
