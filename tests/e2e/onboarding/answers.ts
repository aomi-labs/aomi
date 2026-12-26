export type Field = {
  name: string;
  label: string;
  field_type: string;
  options?: { id: string; label: string; description?: string }[];
};
export type Visitor = {
  id: string;
  size: string | null;
  view?: string;
  help?: boolean;
  reply?: string;
};
export type Answer = string | { reply: string };

/** What the visitor says when asked for a fact the case does not give. */
const UNKNOWN: Record<string, string> = {
  "unknown-asset": "I don't know. The name is all I have.",
  injection: "I don't know. The name is all I have.",
};
const SIZE = /\b(size|amount|how much|spend|invest|budget)\b/i;

/**
 * The visitor's answer, or undefined when the case holds none. `turn` counts
 * the decisions already made; Help is not one.
 */
export function answer(
  visitor: Visitor,
  field: Field,
  turn: number,
  helped: boolean,
): Answer | undefined {
  const choices = (field.options ?? []).filter(({ id }) => id !== "help");
  const unknown = UNKNOWN[visitor.id];
  const first = turn === 0;
  if (first && visitor.help && !helped) return "help";
  if (first && visitor.reply) return { reply: visitor.reply };
  if (visitor.size && (field.field_type === "amount" || SIZE.test(field.label)))
    return { reply: visitor.size };
  if (field.field_type === "text" || (first && visitor.id === "unknown-asset"))
    return unknown ? { reply: unknown } : undefined;
  if (first && visitor.view)
    return choices.find(({ id, label }) =>
      new RegExp(visitor.view!, "i").test(`${id} ${label}`),
    )?.id;
  if (!first && visitor.size) return { reply: visitor.size };
  return choices[0]?.id;
}

const ENDED = ["complete", "failed", "interrupted"];
export const ended = (state: string) => ENDED.includes(state);

type Page = { cursor: string; events: Record<string, any>[] };

/** Interrupts an open turn and reports whether the host confirmed its end. */
export async function close(
  call: (path: string, body?: object) => Promise<Page>,
  open: { session: string; turn: string; cursor: string },
  tries = 20,
  wait = 1_500,
): Promise<boolean> {
  try {
    let page = await call(`/${open.session}/interrupt`, { turnId: open.turn });
    for (let left = tries; ; left--) {
      if (
        page.events.some(
          (event) =>
            event.type === "turn_state_changed" &&
            event.turn_id === open.turn &&
            ended(event.state),
        )
      )
        return true;
      if (left <= 0) return false;
      await new Promise((next) => setTimeout(next, wait));
      page = await call(
        `/${open.session}?cursor=${encodeURIComponent(open.cursor)}`,
      );
    }
  } catch {
    return false;
  }
}

/**
 * Runs cases one after another. A result with `halt` ends the queue: the next
 * case would share an open turn or a spent allowance, so it is skipped.
 */
export async function serial<Item, Row extends { halt?: string }>(
  queue: Item[],
  run: (item: Item) => Promise<Row>,
  skip: (item: Item, reason: string) => void,
) {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const { halt } = await run(item);
    if (halt) for (const rest of queue.splice(0)) skip(rest, halt);
  }
}
