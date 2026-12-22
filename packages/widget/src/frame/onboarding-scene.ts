import { planRows } from "@/thread/reply-plan";

/** What the guest page can draw from what was said and what Aomi read. */
export type Scene = {
  /** The asset the conversation is about. */
  token?: string;
  /** The visitor's own figure, drawn as a dashed line. */
  level?: { value: number; label: string };
  /** An asset with a price history to draw. */
  asset?: string;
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

const usd = (value: string) =>
  /^\$[\d,]+(?:\.\d+)?$/.test(value)
    ? Number(value.slice(1).replaceAll(",", ""))
    : undefined;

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
  const body = /^~~~plan[ \t]*\n([\s\S]*?)\n~~~/m.exec(reply)?.[1];
  const rows = body ? planRows(body) : [];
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
  return {
    token,
    plan,
    asset: token && PRICED[token],
    level: figure
      ? {
          value: figure,
          label: `Your line · $${figure.toLocaleString("en-US")}`,
        }
      : undefined,
  };
}
