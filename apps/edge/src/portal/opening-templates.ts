type Option = { id: string; label: string; context: string; ask: string };
type Story = {
  level: "new" | "everyday" | "pro";
  sector: "prediction" | "spot" | "perps";
  type: "decision" | "shock" | "rate";
  subject: string;
  source: string;
  url: string;
  at: number;
  label: string;
  context: string;
  prompt: string;
  question: string;
  options: Option[];
};

const stamp = (time: number) =>
  new Date(time).toISOString().slice(11, 16) + " UTC";
const cents = (price: number) => Number((price * 100).toFixed(2)) + "¢";
const day = 86400000;
function card(story: Story, expiresAt: string) {
  const {
    level,
    sector,
    type,
    subject,
    source,
    url,
    at,
    label,
    context,
    prompt,
    question,
    options,
  } = story;
  const id = sector + "." + level + ".v1";
  const amounts = level === "new" ? [5, 10, 25] : [25, 50, 100];
  return {
    topic:
      sector === "perps" ? "Perps" : sector === "spot" ? "Spot" : "Prediction",
    label,
    context,
    prompt,
    source: source + " · " + stamp(at),
    template: {
      id,
      level,
      sector,
      instance: [id, subject, at].join("/"),
      expiresAt,
      news: { type, source, url, at: new Date(at).toISOString() },
      thesis: { question, options },
      size: {
        question:
          sector === "perps"
            ? "How much margin at 2× isolated?"
            : sector === "prediction"
              ? "What’s your spending limit?"
              : "How much?",
        options: amounts.map((n) => ({ id: String(n), label: "$" + n })),
      },
    },
  };
}

type Row = Record<string, unknown>;
function object(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function decimal(value: unknown) {
  return typeof value === "string" &&
    /^\d+(\.\d+)?$/.test(value) &&
    Number.isFinite(Number(value))
    ? Number(value)
    : NaN;
}
function markets(feed: unknown, now: number, expiry: number) {
  if (!object(feed) || !Array.isArray(feed.markets)) return [];
  return feed.markets.filter(object).flatMap((m) => {
    if (
      m.status !== "active" ||
      typeof m.ticker !== "string" ||
      typeof m.close_time !== "string"
    )
      return [];
    const end = Date.parse(m.close_time);
    const ask = decimal(m.yes_ask_dollars);
    const volume = decimal(m.yes_ask_size_fp);
    if (
      !(
        end > expiry + 300000 &&
        end < now + 90 * day &&
        ask > 0 &&
        ask < 1 &&
        volume * ask >= 25
      )
    )
      return [];
    return [{ ticker: m.ticker, end, ask, raw: m }];
  });
}
// Ask for the next available step without assuming a guest can place an order.
const review =
  " If the terms check out, show how to continue to review. Don’t submit anything.";

function prediction(
  ticker: string,
  label: string,
  price: number,
  side = "YES",
): Option {
  return {
    id: ticker + "-" + side,
    label,
    context: side + " " + cents(price) + " · " + ticker,
    ask:
      "Preview up to {size} including fees on " +
      side +
      " for Kalshi " +
      ticker +
      " (" +
      label +
      "). Check the exact contract, available size and ask, then show cost, net gain and downside." +
      review,
  };
}
const decisions = [
  ["C26", "Cut over 25 bps"],
  ["C25", "Cut 25 bps"],
  ["H0", "Hold"],
  ["H25", "Hike 25 bps"],
  ["H26", "Hike over 25 bps"],
] as const;
function fed(feed: unknown, now: number, expiry: number): Story | undefined {
  const rows = markets(feed, now, expiry)
    .filter((r) =>
      /^KXFEDDECISION-\d\d[A-Z]{3}-(C26|C25|H0|H25|H26)$/.test(r.ticker),
    )
    .sort((a, b) => a.end - b.end);
  const first = rows[0];
  if (!first) return;
  const date = new Date(first.end);
  const month = date.toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const event =
    "KXFEDDECISION-" + date.toISOString().slice(2, 4) + month.toUpperCase();
  const options = decisions.flatMap(([suffix, label]) => {
    const matches = rows.filter(
      (r) => r.end === first.end && r.ticker === event + "-" + suffix,
    );
    return matches.length === 1
      ? [prediction(matches[0].ticker, label, matches[0].ask)]
      : [];
  });
  if (options.length !== decisions.length) return;
  const when = month + " " + date.getUTCDate();
  return {
    level: "new",
    sector: "prediction",
    type: "decision",
    subject: event,
    source: "Kalshi",
    at: now,
    url: "https://api.elections.kalshi.com/trade-api/v2/events/" + event,
    label: "The Fed meets on " + when,
    context:
      "Hold YES " + cents(rows.find((r) => r.ticker === event + "-H0")!.ask),
    prompt: "Take a position on the " + when + " Fed decision",
    question: "Cut, hold or hike?",
    options,
  };
}
function friday(feed: unknown, now: number, expiry: number): Story | undefined {
  const candidates = markets(feed, now, expiry).flatMap(
    ({ ticker, raw, end, ask }) => {
      const no = decimal(raw.no_ask_dollars);
      if (
        !/^KXSOLD-[A-Z0-9]+-T\d+(\.\d+)?$/.test(ticker) ||
        raw.strike_type !== "greater" ||
        typeof raw.yes_sub_title !== "string" ||
        !/^\$\d+(\.\d+)? or above$/.test(raw.yes_sub_title) ||
        new Date(end).getUTCDay() !== 5 ||
        end > now + 7 * day ||
        !(no > 0 && no < 1 && no * decimal(raw.yes_bid_size_fp) >= 25)
      )
        return [];
      return [{ ticker, ask, no, line: raw.yes_sub_title, end }];
    },
  );
  const pick = candidates.sort(
    (a, b) => Math.abs(a.ask - 0.5) - Math.abs(b.ask - 0.5),
  )[0];
  if (!pick) return;
  const { ticker, ask, no, line, end } = pick;
  const question = "SOL " + line + " at Friday’s settlement?";
  return {
    level: "new",
    sector: "prediction",
    type: "decision",
    subject: ticker,
    source: "Kalshi",
    at: now,
    url: "https://api.elections.kalshi.com/trade-api/v2/markets/" + ticker,
    label: question,
    context: "SOL YES " + cents(ask),
    prompt:
      "Take a side on SOL for " + new Date(end).toISOString().slice(0, 10),
    question,
    options: [
      prediction(ticker, "Yes", ask),
      prediction(ticker, "No", no, "NO"),
    ],
  };
}
function spot(feed: unknown, symbol: string, now: number): Story | undefined {
  const id = symbol === "ETH" ? "ethereum" : "solana";
  const row =
    Array.isArray(feed) &&
    feed.find((r) => r?.id === id && r.symbol === symbol.toLowerCase());
  if (!object(row) || typeof row.last_updated !== "string") return;
  const at = Date.parse(row.last_updated),
    price = row.current_price,
    pct = row.price_change_percentage_24h;
  if (
    !(
      at <= now &&
      now - at < 900000 &&
      typeof price === "number" &&
      price > 0 &&
      Number.isFinite(price) &&
      typeof pct === "number" &&
      Number.isFinite(pct) &&
      Math.abs(pct) >= 0.01
    )
  )
    return;
  const move =
    symbol +
    " " +
    (pct < 0 ? "down " : "up ") +
    Math.abs(pct).toFixed(2) +
    "% in 24h";
  const network = symbol === "ETH" ? "Ethereum" : "Solana";
  return {
    level: "everyday",
    sector: "spot",
    type: "shock",
    subject: symbol,
    source: "CoinGecko",
    at,
    url: "https://www.coingecko.com/en/coins/" + id,
    label: move,
    context: symbol + " $" + price.toFixed(2),
    prompt: "Trade " + symbol + " after today’s move",
    question: "Which way do you lean on " + symbol + "?",
    options: ["Buy", "Sell"].map((action) => ({
      id: action.toLowerCase(),
      label: action + " " + symbol,
      context: move,
      ask:
        "Preview a spot " +
        action.toLowerCase() +
        " of {size} worth of native " +
        symbol +
        (action === "Buy" ? " using" : " for") +
        " USDC on " +
        network +
        ". Check live pricing and show the amount, costs and risks for review. If a wallet is needed for a firm quote, show a public price estimate first." +
        review,
    })),
  };
}
function perpetual(
  feed: unknown,
  symbol: string,
  now: number,
): Story | undefined {
  if (
    !Array.isArray(feed) ||
    !Array.isArray(feed[0]?.universe) ||
    !Array.isArray(feed[1])
  )
    return;
  const index = feed[0].universe.findIndex(
    (a: unknown) =>
      object(a) &&
      a.name === symbol &&
      !a.isDelisted &&
      Number(a.maxLeverage) >= 2,
  );
  const data = feed[1][index];
  if (
    !object(data) ||
    typeof data.funding !== "string" ||
    !/^[-]?\d+(\.\d+)?$/.test(data.funding)
  )
    return;
  const rate = Number(data.funding),
    mark = decimal(data.markPx);
  if (!(mark > 0 && Number.isFinite(rate) && Math.abs(rate) < 1)) return;
  const funding = (rate * 100).toFixed(4) + "% funding";
  return {
    level: "pro",
    sector: "perps",
    type: "rate",
    subject: symbol,
    source: "Hyperliquid",
    at: now,
    url: "https://app.hyperliquid.xyz/trade/" + symbol,
    label: symbol + " at $" + mark.toFixed(2) + " on Hyperliquid",
    context: symbol + " " + funding,
    prompt: "Trade " + symbol + " at 2× isolated",
    question: "Long or short " + symbol + " at 2× isolated?",
    options: ["Long", "Short"].map((action) => ({
      id: action.toLowerCase(),
      label: action + " " + symbol,
      context: funding,
      ask:
        "Preview a " +
        action.toLowerCase() +
        " " +
        symbol +
        " perpetual on Hyperliquid with {size} USDC margin at 2x isolated. Check the order book and funding. Show notional, fees and downside." +
        review,
    })),
  };
}
export function opportunities(
  feeds: { fed: unknown; friday: unknown; prices: unknown; perps: unknown },
  now: number,
  expiry: number,
) {
  const expiresAt = new Date(expiry).toISOString();
  const valid = (s: Story | undefined): s is Story => s !== undefined;
  const levels = [
    [fed(feeds.fed, now, expiry), friday(feeds.friday, now, expiry)],
    ["ETH", "SOL"].map((s) => spot(feeds.prices, s, now)),
    ["SOL", "ETH"].map((s) => perpetual(feeds.perps, s, now)),
  ].map((group) => group.filter(valid));
  // Rotate complete triples only. During outages leave missing cells empty.
  const rounds = levels.every((g) => g.length > 0)
    ? Math.max(...levels.map((g) => g.length))
    : 1;
  return Array.from({ length: rounds }, (_, i) =>
    levels.flatMap((g) => (g.length ? [card(g[i % g.length], expiresAt)] : [])),
  ).flat();
}
