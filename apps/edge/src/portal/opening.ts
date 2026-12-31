import type { PortalContext } from "./context";
import {
  HOUR,
  cardsFrom,
  readOf,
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
/** The dial shows the whole batch. "Try another idea" turns it by three. */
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

function serve(
  { generatedAt, ideas }: Batch,
  now: number,
  allowStale: boolean,
) {
  const freshUntil = Math.min(
    generatedAt + TTL_MS,
    ...ideas.map(({ observedAt, validUntil }) =>
      Math.min(observedAt + HOUR, validUntil),
    ),
  );
  const stale = now >= freshUntil;
  if (stale && !allowStale) return;
  const usable = ideas.filter(({ validUntil }) => validUntil > now);
  if (!usable.length) return;
  const expires = new Date(
    stale
      ? Math.min(...usable.map(({ validUntil }) => validUntil))
      : freshUntil,
  );
  return Response.json(
    {
      headline: "What’s on your mind this week?",
      suggestions: usable.map(({ card }) => card),
      generatedAt: new Date(generatedAt).toISOString(),
      expiresAt: expires.toISOString(),
    },
    {
      headers: {
        "cache-control": allowStale
          ? "no-store"
          : `public, max-age=${Math.floor((freshUntil - now) / 1000)}`,
        expires: expires.toUTCString(),
        ...(stale && { "X-Aomi-Stale": "1" }),
      },
    },
  );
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
  const allowStale =
    new URL(request.url).searchParams.get("allowStale") === "1";
  const later = (pending = false) =>
    new Response(null, {
      status: 503,
      headers: {
        "cache-control": "no-store",
        "retry-after": "20",
        ...(pending && { "X-Aomi-Pending": "1" }),
      },
    });
  const hold = (seconds: number, pendingUntil?: number) =>
    cache?.put(
      busy,
      new Response("", {
        headers: {
          "cache-control": `max-age=${seconds}`,
          ...(pendingUntil && { "X-Aomi-Pending-Until": String(pendingUntil) }),
        },
      }),
    );
  let holdUntil = 0;
  try {
    const hit = await cache?.match(key);
    if (hit) {
      const batch: Batch | { expiresAt: string } = await hit.json();
      // Legacy public responses have no per-story dates. Never extend them.
      if ("expiresAt" in batch) {
        if (Date.parse(batch.expiresAt) > ctx.now())
          return Response.json(batch, {
            headers: { "cache-control": "no-store" },
          });
      } else {
        const response = serve(batch, ctx.now(), allowStale);
        if (response) return response;
      }
    }
    const marker = await cache?.match(busy);
    // A disconnected researcher can leave the marker until cooldown ends.
    if (marker)
      return later(
        Number(marker.headers.get("X-Aomi-Pending-Until")) > ctx.now(),
      );
    // Bounds model spend when several visitors miss both entries together.
    const limit = ctx.env.OPENING_LIMIT;
    if (limit && !(await limit.limit({ key: "opening" })).success)
      return later();
    const started = ctx.now();
    holdUntil = started + HOLD_S * 1000;
    await hold(HOLD_S, started + TURN_MS);
    const { reply, reads } = await research(ctx, send);
    const now = ctx.now();
    const ideas = cardsFrom(reply, reads, now);
    if (!ideas.length) throw new Error("No idea had a current source");
    const batch = { ideas, generatedAt: now };
    const seconds = Math.ceil(
      (Math.max(...ideas.map(({ validUntil }) => validUntil)) - now) / 1000,
    );
    await cache?.put(
      key,
      Response.json(batch, {
        headers: { "cache-control": `max-age=${seconds}` },
      }),
    );
    await cache?.delete(busy);
    return serve(batch, ctx.now(), allowStale) ?? later();
  } catch (error) {
    console.warn("edge.opening.failed", { error: String(error) });
    const seconds = Math.ceil((holdUntil - ctx.now()) / 1000);
    if (seconds > 0) await hold(seconds)?.catch(() => undefined);
    return later();
  }
}
