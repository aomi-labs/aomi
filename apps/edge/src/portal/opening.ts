import type { PortalContext } from "./context";
import {
  ACTIONS,
  HOUR,
  cardsFrom,
  readOf,
  type Card,
  type Read,
  type ToolEvent,
} from "./opening-cards";

/** At most. A batch ends sooner when one of its figures would turn an hour old. */
const TTL_MS = 30 * 60_000;
const TURN_MS = 240_000;
const POLL_MS = 1_500;
/** How long a started or failed batch holds the next one off. A page's retries
 * (`use-onboarding.ts`) outlast it. */
const HOLD_S = (TURN_MS / 1000) * 1.2;
/** One page shows three. "New ideas" rotates to the other three. */
const IDEAS = 6;

/** What a visitor with no history would ask. It names no asset, venue or trade. */
const REQUEST = `Find ${IDEAS} market stories from today that a visitor could form a view on, for the cards on Aomi's home page.

Work quickly: a few web_search calls for today's news, then one read per story with an installed package's own tool for a current figure about the same asset. Call that tool directly, not in run_code. The stories should differ in kind (a scheduled decision, a report, a price move, a protocol event, a trending token, a rate change) and in how someone could act on them (hold, spot, yield, perps, tokenized stocks), with no more than two of either kind alike. Order them newcomer, regular, expert, and repeat. Leave a story out when no package has a current figure for it.

Reply with only this block, a JSON array with one object per story:
~~~ideas
[{"prompt":"","asset":"","tool":"","metric":"","url":"","candidateActions":[{"intent":"","action":""}]}]
~~~
candidateActions: propose 2 to 4 different guest intents for this asset and story, each with one possible action to research. Choose pairs from ${JSON.stringify(ACTIONS)}. Include opposing views where applicable. Use income only for yield or lending reads and event_yes/event_no only for event market reads. Other market data cannot confirm those routes. These are possibilities, never user decisions or claims of execution. Leave the field out if fewer than two fit. Keep the question neutral.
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

type Opening = {
  headline: string;
  suggestions: Card[];
  generatedAt: string;
  expiresAt: string;
};

async function generate(ctx: PortalContext, send: Send): Promise<Opening> {
  const { reply, reads } = await research(ctx, send);
  const now = ctx.now();
  const ideas = cardsFrom(reply, reads, now);
  if (!ideas.length) throw new Error("No idea had a current source");
  // The batch ends before its oldest figure turns an hour old.
  const oldest = Math.min(...ideas.map(({ observedAt }) => observedAt));
  return {
    headline: "What’s on your mind this week?",
    suggestions: ideas.map(({ card }) => card),
    generatedAt: new Date(now).toISOString(),
    expiresAt: new Date(Math.min(now + TTL_MS, oldest + HOUR)).toISOString(),
  };
}

/**
 * Today's ideas, researched once by the guest agent and shared by everyone.
 * One visitor's request does the research. Later ones are told to come back, and
 * a failed batch holds the next attempt off until its marker expires. The marker
 * is not a lock: visitors in the same instant can each start, up to the limit.
 */
export async function opening(
  request: Request,
  ctx: PortalContext,
  send: Send,
) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const cache = (
    globalThis.caches as (CacheStorage & { default?: Cache }) | undefined
  )?.default;
  const key = new Request(new URL("/api/onboarding", ctx.portalOrigin));
  const busy = new Request(new URL("/api/onboarding/busy", ctx.portalOrigin));
  const later = () =>
    new Response(null, {
      status: 503,
      headers: { "cache-control": "no-store", "retry-after": "20" },
    });
  try {
    const hit = await cache?.match(key);
    if (hit && Date.parse(hit.headers.get("expires") ?? "") > ctx.now())
      return hit;
    if (await cache?.match(busy)) return later();
    // Bounds model spend when several visitors miss both entries together.
    const limit = ctx.env.OPENING_LIMIT;
    if (limit && !(await limit.limit({ key: "opening" })).success)
      return later();
    await cache?.put(
      busy,
      new Response("", {
        headers: { "cache-control": `max-age=${HOLD_S}` },
      }),
    );
    const body = await generate(ctx, send);
    const expires = Date.parse(body.expiresAt);
    const seconds = Math.floor((expires - ctx.now()) / 1000);
    const response = Response.json(body, {
      headers: {
        "cache-control": `public, max-age=${seconds}`,
        expires: new Date(expires).toUTCString(),
      },
    });
    await cache?.put(key, response.clone());
    await cache?.delete(busy);
    return response;
  } catch (error) {
    console.warn("edge.opening.failed", { error: String(error) });
    return later();
  }
}
