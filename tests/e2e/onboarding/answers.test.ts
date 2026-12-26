import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, close, serial, type Field } from "./answers";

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
  assert.deepEqual(answer(visitor, select("Pick", "5", "help"), 1, false), {
    reply: "$7",
  });
  assert.equal(answer({ id: "x", size: null }, view, 0, false), "up");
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
