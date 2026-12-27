/** What the guest page can draw from what was said and what Aomi read. */
export type Scene = {
  /** The visitor's figure or the entry price, drawn as a dashed line. */
  level?: { value: number; label: string };
  /** The price at which a leveraged trade is closed, once Aomi states it. */
  liquidation?: number;
  /** Money moving between two named networks. */
  route?: { from: string; to: string };
  /** An asset with a price history to draw. */
  asset?: string;
  /** The asset's price as the reply states it, newer than the history. */
  now?: number;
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

function routeIn(text: string): Scene["route"] {
  if (!/\b(bridge|move|send|transfer)\b/i.test(text)) return undefined;
  const named = (before: string) =>
    new RegExp(`${before}\\b(${NETWORK})\\b`).exec(text)?.[1];
  const to = named("\\b(?:to|onto) ");
  const from =
    named("\\bfrom ") ??
    text.match(new RegExp(`\\b(?:${NETWORK})\\b`, "g"))?.find((n) => n !== to);
  if (!to || !from || to === from) return undefined;
  return { from, to };
}

export function sceneOf({
  said,
  reply,
  held,
}: {
  /** The visitor's messages and answers so far, oldest first. */
  said: readonly string[];
  /** Aomi's reply on this page. */
  reply: string;
  /** The dollar value read for a token, when a wallet was read. */
  held: (symbol: string) => number | null | undefined;
}): Scene {
  const text = said.join("\n");
  const token = /\b(USDC|USDT|DAI|ETH|BTC|SOL)\b/.exec(text)?.[1];
  const figure = [...text.matchAll(/\$[\d,]+(?:\.\d+)?/g)]
    .map(([match]) => usd(match.replace(/,$/, "")))
    .findLast((value) => value);

  if (/\b(earn|yield|lend|idle|stake|staking|savings|apy)\b/i.test(text)) {
    const from = figure ?? (token && held(token)) ?? undefined;
    return {
      level: from
        ? {
            value: from,
            label: `Your ${token ?? "money"} · $${Math.round(from).toLocaleString("en-US")}`,
          }
        : undefined,
    };
  }
  const route = routeIn(text);
  if (route) return { route };

  // "Swap USDC for ETH" is about ETH, the one with a price to watch.
  const priced = /\b(ETH|BTC|SOL)\b/.exec(text)?.[1];
  const asset = priced && PRICED[priced];
  // Only a figure worded as a price is a line. "$10" on its own is a budget.
  const line = priceIn(
    text,
    /\b(?:above|below|over|under|at|tops?|hits?|reach(?:es)?)\s+(\$\d[\d,]*(?:\.\d+)?)/i,
  );
  const side = /\b(long|short)\b/i.exec(text)?.[1]?.toLowerCase();
  const entry =
    asset && side
      ? priceIn(
          reply,
          /(\$\d[\d,]*(?:\.\d+)?) (?:best )?ask\b|\bask (?:was|is|of|at) (\$\d[\d,]*(?:\.\d+)?)/i,
        )
      : undefined;
  const closed = priceIn(
    reply,
    /\bliquidation\b[^.$]{0,40}\b(?:near|roughly|about|around|at|is)\s+~?(\$\d[\d,]*(?:\.\d+)?)/i,
  );
  const price = (label: string, value: number) => ({
    value,
    label: `${label} · $${value.toLocaleString("en-US")}`,
  });
  return {
    asset,
    now: entry,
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
