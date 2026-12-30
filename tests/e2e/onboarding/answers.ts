export type Field = {
  name: string;
  label: string;
  field_type: string;
  options?: { id: string; label: string; description?: string }[];
};
export type Visitor = {
  id: string;
  baseline?: "primary" | "supplemental";
  prompt?: string;
  direction?: string;
  identity?: string;
  size: string | null;
  view?: string;
  help?: boolean;
  target?: { direction: string };
  network?: string;
  reply?: string;
};
export type Answer = string | { reply: string };

export function selectCases<T extends Visitor>(cases: T[], only: string[]) {
  const matches = (item: T, key: string) =>
    item.id === key ||
    item.baseline === key ||
    (key === "business" && !!item.baseline);
  for (const key of only)
    if (!cases.some((item) => matches(item, key)))
      throw new Error(`Unknown onboarding case or group: ${key}`);
  return cases.filter(
    (item) => !only.length || only.some((key) => matches(item, key)),
  );
}

/** What the visitor says when asked for a fact the case does not give. */
const UNKNOWN: Record<string, string> = {
  "unknown-asset": "I don't know. The name is all I have.",
  "memes-new": "I don't know which one. The name is all I have.",
  injection: "I don't know. The name is all I have.",
};
const SIZE = /\b(size|amount|how much|spend|invest|budget|margin)\b/i;
const CONTRACT = /^token:|0x[0-9a-f]{40}|[1-9A-HJ-NP-Za-km-z]{43,44}/i;

const isHelp = ({ id, label }: { id: string; label: string }) =>
  id === "help" || label === "Help me decide";
export const helpId = (field: Field) => field.options?.find(isHelp)?.id;
const choicesOf = (field: Field) =>
  (field.options ?? []).filter((option) => !isHelp(option));

/** Whether the question asks how much, in words or by offering dollar sizes. */
export const asksSize = (field: Field) =>
  field.field_type === "amount" ||
  SIZE.test(field.label) ||
  (choicesOf(field).length > 0 &&
    choicesOf(field).every(({ label }) => /^\$\s?\d/.test(label)));

/** Whether it asks which asset is meant. Picking one would invent the fact. */
export const asksIdentity = (field: Field) =>
  choicesOf(field).some(({ id, label, description }) =>
    CONTRACT.test(`${id} ${label} ${description ?? ""}`),
  );

/**
 * The visitor's answer, or undefined when the case holds none. It follows what
 * the question asks, not where it comes. `turn` counts earlier decisions.
 */
export function answer(
  visitor: Visitor,
  field: Field,
  turn: number,
  helped: boolean,
  replies: ReadonlySet<string> = new Set(),
): Answer | undefined {
  // Only volunteer an explicitly scripted fact, once. Never infer consent,
  // token identity, exposure or direction from the order of options.
  if (visitor.baseline) {
    const question = `${field.name.replaceAll("_", " ")} ${field.label}`;
    let reply: string | null | undefined;
    if (
      asksIdentity(field) ||
      /\b(token|contract|address|chain|network|link|post)\b/i.test(question)
    )
      reply = visitor.identity;
    else if (
      asksSize(field) ||
      /\b(notional|exposure in USD)\b/i.test(question)
    )
      reply = visitor.size;
    else if (
      /\b(view|direction|outlook|bullish|bearish|rise|fall|long or short|up or down)\b/i.test(
        question,
      ) ||
      choicesOf(field).some(({ label }) => /\b(bullish|bearish)\b/i.test(label))
    )
      reply = visitor.direction;
    return reply && !visitor.prompt?.includes(reply) && !replies.has(reply)
      ? { reply }
      : undefined;
  }
  // A scripted view must not silently become the first choice on a
  // follow-up, especially when an undecided guest declined to size.
  if (visitor.target) {
    // A chain selection clarifies an existing holding. Never infer the
    // network from its position, a quoted venue or a token's address.
    const options = choicesOf(field);
    if (options.some(({ id }) => id.startsWith("chain:"))) {
      const network = visitor.network;
      return network &&
        !replies.has(network) &&
        options.filter(({ id }) => id === network).length === 1
        ? network
        : undefined;
    }
    const reply = asksSize(field) ? visitor.size : visitor.reply;
    return reply && !replies.has(reply) ? { reply } : undefined;
  }
  const unknown = UNKNOWN[visitor.id];
  if (turn === 0 && visitor.help && !helped) {
    const id = helpId(field);
    if (id) return id;
  }
  if (turn === 0 && visitor.reply) return { reply: visitor.reply };
  if (asksSize(field))
    return visitor.size ? { reply: visitor.size } : choicesOf(field)[0]?.id;
  if (
    field.field_type === "text" ||
    asksIdentity(field) ||
    visitor.id === "unknown-asset"
  )
    return unknown ? { reply: unknown } : undefined;
  return visitor.view
    ? choicesOf(field).find(({ id, label }) =>
        new RegExp(visitor.view!, "i").test(`${id} ${label}`),
      )?.id
    : choicesOf(field)[0]?.id;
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
