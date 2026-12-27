import {
  planRows,
  type PlanRow,
  type ReplyFacts,
} from "@aomi-labs/client/trace";

/** What the guest page can draw from what was said and what Aomi read. */
export type Scene = {
  /** The asset the conversation is about. */
  token?: string;
  /** The visitor's figure or the entry price, drawn as a dashed line. */
  level?: { value: number; label: string };
  /** The price at which a leveraged trade is closed, once Aomi states it. */
  liquidation?: number;
  /** What a bet pays or costs, from the plan. */
  outcome?: { win: number; lose: number; side?: "YES" | "NO" };
  /** Money moving between two named networks. */
  route?: { from: string; to: string; receive?: string };
  /** An asset with a price history to draw. */
  asset?: string;
  /** The asset's price as the reply states it, newer than the history. */
  now?: number;
  /** A balance growing at the plan's yearly rate. */
  growth?: { from: number; apy: number };
  /** The reply on this page carries a plan. */
  plan: boolean;
};

const PRICED: Record<string, string> = {
  ETH: "eip155:1/native",
  SOL: "solana:mainnet-beta/native",
  BTC: "eip155:1/0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
};

const NETWORK =
  "Ethereum|Base|Arbitrum|Optimism|Polygon|Solana|Avalanche|BNB Chain";

const usd = (value: string) =>
  /^\$[\d,]+(?:\.\d+)?$/.test(value)
    ? Number(value.slice(1).replaceAll(",", ""))
    : undefined;

/** The first dollar figure a pattern captures. */
const priceIn = (text: string, pattern: RegExp) => {
  const found = pattern.exec(text)?.slice(1).find(Boolean);
  return found ? usd(found.replace(/,$/, "")) : undefined;
};

/** The dollar figure of the plan row a label pattern names. */
const rowIn = (rows: PlanRow[], label: RegExp) => {
  const row = rows.find((row) => label.test(row.label));
  return row && usd(row.value.replace(/^[~+\-−]+/, ""));
};

function routeIn(text: string, rows: PlanRow[]): Scene["route"] {
  if (!/\b(bridge|move|send|transfer)\b/i.test(text)) return undefined;
  const named = (before: string) =>
    new RegExp(`${before}\\b(${NETWORK})\\b`).exec(text)?.[1];
  const to = named("\\b(?:to|onto) ");
  const from =
    named("\\bfrom ") ??
    text.match(new RegExp(`\\b(?:${NETWORK})\\b`, "g"))?.find((n) => n !== to);
  if (!to || !from || to === from) return undefined;
  return {
    from,
    to,
    receive: rows.find(({ label }) => /receive|arrive/i.test(label))?.value,
  };
}

/** A bet's two endings. Both must be in the plan. */
function outcomeIn(text: string, rows: PlanRow[]): Scene["outcome"] {
  const side = /\b(YES|NO)\b/.exec(text)?.[1] as "YES" | "NO" | undefined;
  if (!side && !/\b(bet|odds|prediction)\b/i.test(text)) return undefined;
  const win = rowIn(rows, /\b(gain|profit|win)\b/i);
  const lose = rowIn(rows, /\b(loss|lose|downside)\b/i);
  return win && lose ? { win, lose, side } : undefined;
}

export function sceneOf({
  said,
  reply,
  facts,
  held,
}: {
  /** The visitor's messages and answers so far, oldest first. */
  said: readonly string[];
  /** Aomi's reply on this page. */
  reply: string;
  /** What that reply's tools named. */
  facts?: ReplyFacts;
  /** The dollar value read for a token, when a wallet was read. */
  held: (symbol: string) => number | null | undefined;
}): Scene {
  const text = said.join("\n");
  const token = /\b(USDC|USDT|DAI|ETH|BTC|SOL)\b/.exec(text)?.[1];
  const body = /^~~~plan[ \t]*\n([\s\S]*?)\n~~~/m.exec(reply)?.[1];
  const rows = body ? planRows(body, facts) : [];
  const plan = rows.length > 0;
  const figure = [...text.matchAll(/\$[\d,]+(?:\.\d+)?/g)]
    .map(([match]) => usd(match.replace(/,$/, "")))
    .findLast((value) => value);

  if (/\b(earn|yield|lend|idle|stake|staking|savings|apy)\b/i.test(text)) {
    const planned = rows.map((row) => usd(row.value)).find((value) => value);
    const rate = rows
      .map(({ label, value, note }) =>
        /\b(apy|apr|pays?|rate|yield|earns?)\b/i.test(label + " " + note)
          ? /^~?(\d+(?:\.\d+)?)%$/.exec(value)?.[1]
          : undefined,
      )
      .find(Boolean);
    const from = planned ?? figure ?? (token && held(token)) ?? undefined;
    return {
      token,
      plan,
      level: from
        ? {
            value: from,
            label: `Your ${token ?? "money"} · $${Math.round(from).toLocaleString("en-US")}`,
          }
        : undefined,
      growth:
        planned && rate ? { from: planned, apy: Number(rate) } : undefined,
    };
  }
  const route = routeIn(text, rows);
  if (route) return { token, plan, route };

  // "Swap USDC for ETH" is about ETH, the one with a price to watch.
  const priced = /\b(ETH|BTC|SOL)\b/.exec(text)?.[1];
  const asset = priced && PRICED[priced];
  // Only a figure worded as a price is a line. "$10" on its own is a budget.
  const line = priceIn(
    text,
    /\b(?:above|below|over|under|at|tops?|hits?|reach(?:es)?)\s+(\$\d[\d,]*(?:\.\d+)?)/i,
  );
  const outcome = outcomeIn(text, rows);
  if (outcome && !(asset && line))
    return { token: priced ?? outcome.side, plan, outcome };

  const side = /\b(long|short)\b/i.exec(text)?.[1]?.toLowerCase();
  const entry =
    asset && side
      ? priceIn(
          reply,
          /(\$\d[\d,]*(?:\.\d+)?) (?:best )?ask\b|\bask (?:was|is|of|at) (\$\d[\d,]*(?:\.\d+)?)/i,
        )
      : undefined;
  const closed =
    rowIn(rows, /\bliquidation\b/i) ??
    priceIn(
      reply,
      /\bliquidation\b[^.$]{0,40}\b(?:near|roughly|about|around|at|is)\s+~?(\$\d[\d,]*(?:\.\d+)?)/i,
    );
  const price = (label: string, value: number) => ({
    value,
    label: `${label} · $${value.toLocaleString("en-US")}`,
  });
  return {
    token: priced ?? token ?? /\b(YES|NO)\b/.exec(text)?.[1],
    plan,
    asset,
    now: entry ?? rowIn(rows, /^(?!.*liquidation).*\bprice\b/i),
    level:
      asset && line
        ? price("Your line", line)
        : entry
          ? price("Entry", entry)
          : undefined,
    // A long closes below its entry and a short above it.
    liquidation:
      entry && closed && (side === "long" ? closed < entry : closed > entry)
        ? closed
        : undefined,
  };
}
