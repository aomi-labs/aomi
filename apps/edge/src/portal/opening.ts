import type { PortalContext } from "./context";
import { cardsFrom, readOf, type Read, type ToolEvent } from "./opening-cards";
import { storedFigures } from "./opening-figures";

const KEY = "opening:v1";
/** The cron runs three times an hour. A younger batch makes a run do nothing,
 * so one succeeds about hourly and a failed one is tried again in 20 minutes. */
const REFRESH_MS = 50 * 60_000;
const TURN_MS = 240_000;
const POLL_MS = 1_500;
/** The dial shows the whole batch. "Back to home" turns it by three. */
const IDEAS = 6;

/** What a visitor with no history would ask. It names no asset, venue or trade. */
const REQUEST = `Find ${IDEAS} market stories from today that a visitor could form a view on, for the cards on Aomi's home page.

Work quickly: a few web_search calls for today's news, then one read per story with an installed package's own tool for a current figure about the same asset. Call that tool directly, not in run_code. The stories should differ in kind (a scheduled decision, a report, a price move, a protocol event, a trending token, a rate change) and in how someone could act on them (hold, spot, yield, perps, tokenized stocks), with no more than two of either kind alike. Order them newcomer, regular, expert, and repeat. Leave a story out when no package has a current figure for it.

Reply with only this block, a JSON array with one object per story:
~~~ideas
[{"prompt":"","asset":"","tool":"","metric":"","url":"","askView":true}]
~~~
askView: set true only for a neutral question about the asset's price direction that a visitor can answer Bullish, Bearish or Uncertain. Omit for all other questions, including rates, comparisons and yes/no events. Never choose for the visitor.
prompt: a short neutral question about how the story turns out, up to 100 characters, naming the asset, ending in a question mark, with no answer, direction, network or trade implied and no price or percentage. The page shows the story's own headline above it. asset: the asset's name exactly as the tool result writes it, also used in prompt and found in the headline or its snippet. tool: the package tool you called. metric: the name of the field in its result that holds the figure the story turns on, such as price_usd, change_pct or apy, from a result that gives its own time. The page prints that field itself. url: the web_search result that reports the story, dated within two days: an article in English about that one event, whose headline names what happened. Never a rolling page, such as a latest-news, price, analysis or outlook page for an asset. Skip a story whose headline or snippet gives a figure that conflicts with the field. Plain text only.`;

type Send = (request: Request) => Promise<Response>;
type AgentEvent = ToolEvent & {
  sender?: string;
  content?: string;
  state?: string;
};
type Page = {
  session_id: string;
  cursor: string;
  events: AgentEvent[];
  has_more: boolean;
};

/** One turn of the ordinary guest agent, through the routes a visitor uses. */
async function research(ctx: PortalContext, send: Send) {
  const { headers } = await ctx.auth().api.signInAnonymous({
    headers: new Headers({ origin: ctx.portalOrigin }),
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((line: string) => line.split(";", 1)[0])
    .join("; ");
  const call = async (path: string, body?: object): Promise<Page> => {
    const response = await send(
      new Request(new URL(`/v1/agent/chat${path}`, ctx.portalOrigin), {
        method: body ? "POST" : "GET",
        headers: {
          cookie,
          origin: ctx.portalOrigin,
          accept: "application/json",
          ...(body && {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
          }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    if (!response.ok) throw new Error(`Ideas turn failed: ${response.status}`);
    return response.json();
  };

  const deadline = ctx.now() + TURN_MS;
  const reads: Read[] = [];
  let reply = "";
  let page = await call("", { message: REQUEST });
  for (;;) {
    for (const event of page.events) {
      if (event.type === "message" && event.sender === "agent" && event.content)
        reply = event.content;
      const read = readOf(event);
      if (read) reads.push(read);
      if (event.type !== "turn_state_changed") continue;
      if (event.state === "complete") return { reply, reads };
      if (event.state !== "processing")
        throw new Error(`Ideas turn ended ${event.state}`);
    }
    if (ctx.now() > deadline) throw new Error("Ideas turn timed out");
    if (!page.has_more) await ctx.wait(POLL_MS);
    const { session_id, cursor } = page;
    page = await call(
      `/${encodeURIComponent(session_id)}?cursor=${encodeURIComponent(cursor)}`,
    );
  }
}

type Batch = { generatedAt: number; ideas: ReturnType<typeof cardsFrom> };

async function stored(ctx: PortalContext): Promise<Batch | null> {
  return JSON.parse((await ctx.env.EDGE_CACHE?.get(KEY)) ?? "null");
}

/**
 * The cron's side: today's ideas, researched by the guest agent and stored once
 * for everyone. A failure throws and leaves the stored batch as it is.
 */
export async function refreshOpening(ctx: PortalContext, send: Send) {
  const cache = ctx.env.EDGE_CACHE;
  if (!cache) throw new Error("EDGE_CACHE is not bound");
  const last = await stored(ctx);
  if (last && ctx.now() - last.generatedAt < REFRESH_MS) return;
  const { reply, reads } = await research(ctx, send);
  const generatedAt = ctx.now();
  const ideas = cardsFrom(reply, reads, generatedAt);
  if (!ideas.length) throw new Error("No idea had a current source");
  const end = Math.max(...ideas.map(({ validUntil }) => validUntil));
  await cache.put(KEY, JSON.stringify({ generatedAt, ideas } satisfies Batch), {
    // KV keeps an entry for at least a minute.
    expirationTtl: Math.max(60, Math.ceil((end - generatedAt) / 1000)),
  });
}

/** The visitor's side: the stored ideas and figures that still hold. It starts
 * no research. The figures go under the Portal's own questions, so they are of
 * use without a single idea. */
export async function opening(request: Request, ctx: PortalContext) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const headers = { "cache-control": "no-store" };
  const [batch, figures] = await Promise.all([
    stored(ctx).catch(() => null),
    storedFigures(ctx).catch(() => ({})),
  ]);
  const usable = (batch?.ideas ?? []).filter(
    ({ validUntil }) => validUntil > ctx.now(),
  );
  const lines = Object.keys(figures).length ? { figures } : undefined;
  if (!batch || !usable.length)
    return lines
      ? Response.json({ suggestions: [], ...lines }, { headers })
      : new Response(null, { status: 503, headers });
  const end = Math.min(...usable.map(({ validUntil }) => validUntil));
  return Response.json(
    {
      headline: "What’s on your mind this week?",
      suggestions: usable.map(({ card }) => card),
      generatedAt: new Date(batch.generatedAt).toISOString(),
      expiresAt: new Date(end).toISOString(),
      ...lines,
    },
    { headers },
  );
}
