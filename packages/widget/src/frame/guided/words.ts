import { CHAIN_NAMES } from "@aomi-labs/client";
import type { Reading } from "./series";

/** What a guest reads for each metric the backend sends. */
const METRICS: Record<string, string> = {
  supply_apy: "yearly rate",
  net_apy: "yearly rate",
  reward_apy: "yearly rate from bonus coins",
  estimated_output: "what you’d get",
  balance: "balance",
  price: "price",
  mid_price: "price",
  best_bid: "best price to sell at",
  best_ask: "best price to buy at",
  yes_price: "price of Yes",
  no_price: "price of No",
  funding_rate: "funding rate",
  top_ten_holders: "held by the ten largest wallets",
  total_share: "all the coins",
};

/** A metric without words of its own keeps its name, without underscores. */
export const plainMetric = (metric: string) =>
  Object.hasOwn(METRICS, metric)
    ? METRICS[metric]!
    : metric.replace(/^change_(?=\d)/, "change over ").replaceAll("_", " ");

const SOURCES: [string, string][] = [
  ["hyperliquid_", "Hyperliquid"],
  ["defillama_", "DefiLlama"],
  ["morpho_", "Morpho"],
  ["kalshi_", "Kalshi"],
  ["gmgn_", "GMGN"],
  ["portfolio_", "Wallet balance check"],
];

/** A tool's name without the id of its call. Any other source stays as it is. */
export function plainSource(reading: Reading) {
  const [, tool, network, block] =
    /^([a-z]\w*):t_\w+(?: at (?:(\w+) )?block (\d+))?$/.exec(reading.source) ??
    [];
  if (!tool) return reading.source;
  if (tool !== "evm_call")
    return (
      SOURCES.find(([start]) => tool.startsWith(start))?.[1] ??
      tool[0]!.toUpperCase() + tool.slice(1).replaceAll("_", " ")
    );
  const { venue, network: chain = network } = marketOf(reading) ?? {};
  const contract = venue ? `${venue} contract` : "Contract";
  return block
    ? `${contract}, ${chain ? `${chain} block` : "block"} ${block}`
    : contract;
}

type Market = {
  venue: string;
  asset?: string;
  network?: string;
};
const networkOf = (chain: string) =>
  chain.startsWith("solana")
    ? "Solana"
    : (CHAIN_NAMES[Number(chain.replace(/^eip155:/, ""))] ??
      (chain.includes(":")
        ? undefined
        : chain[0]!.toUpperCase() + chain.slice(1)));
const on = (name: string, network?: string) =>
  network ? `${name} on ${network}` : name;

/** The token in a subject that has only ids: "token:<chain>/<address>", or the
 * asset of "eip155:<chain>/<asset>/<vault or pool>". */
export function tokenIn(subject: string) {
  const [, chain, address] = /^token:([^/]+)\/([^/]+)$/.exec(subject) ?? [];
  if (chain) return { chain, address: address!, lent: false };
  const [, network, asset] =
    /^(eip155:\d+)\/([^/]+)\/[^/]+$/.exec(subject) ?? [];
  return network ? { chain: network, address: asset!, lent: true } : undefined;
}

const venueOf = ({ source }: Reading) =>
  source.startsWith("morpho_") ? "Morpho" : "Lending pool";

/** The same reading, with the token's symbol in place of its ids. */
export function withSymbol(reading: Reading, symbol?: string): Reading {
  const token = tokenIn(reading.subject);
  if (!token || !symbol || /[\s/]/.test(symbol)) return reading;
  const network = networkOf(token.chain);
  if (token.lent && !network) return reading;
  return {
    ...reading,
    subject: token.lent
      ? `${network} ${symbol}/${venueOf(reading)}`
      : plainMetric(reading.metric) === "price"
        ? symbol
        : on(symbol, network),
  };
}

/** The two ways the backend names a lending market: "Base USDC/Aave", or by
 * its ids. */
function marketOf(reading: Reading): Market | undefined {
  const { subject } = reading;
  const [, network, asset, venue] =
    /^([A-Z][\w ]*) ([^\s/]+)\/([^/]+)$/.exec(subject) ?? [];
  if (venue) return { venue, asset, network };
  const token = tokenIn(subject);
  return token?.lent
    ? { venue: venueOf(reading), network: networkOf(token.chain) }
    : undefined;
}
const whereOf = ({ asset, network }: Market) =>
  asset ? on(asset, network) : network;

/** "wrapped-bitcoin" reads as a name. "usd-coin" and "avalanche-2" do not. */
const isName = (slug: string) =>
  slug.split("-").every((word) => /^(?:[a-z]{4,}|the|of|and)$/.test(word));

/** What a reading is about, without the ids the backend uses for it. An id we
 * have no name for becomes a neutral phrase. */
export function plainSubject(reading: Reading) {
  const { subject } = reading;
  const market = marketOf(reading);
  if (market)
    return market.asset
      ? `${market.venue}, ${whereOf(market)}`
      : on(market.venue, market.network);
  const [, kind, name] = /^(coingecko|kalshi):(.+)$/.exec(subject) ?? [];
  if (kind === "kalshi") return `Kalshi market ${name}`;
  if (name)
    return isName(name)
      ? name.replace(
          /(^|-)(\w)/g,
          (_, dash: string, letter: string) =>
            (dash && " ") + letter.toUpperCase(),
        )
      : "Coin";
  const token = tokenIn(subject);
  if (!token) return subject;
  return on(
    token.address === "native" ? "Network coin" : "Token",
    networkOf(token.chain),
  );
}

/** What was read: "Bitcoin price", or "Aave, USDC on Base · yearly rate". Under
 * a picture the network is left out: "USDC on Aave · yearly rate". */
export function plainTitle(reading: Reading, short = false) {
  const market = short ? marketOf(reading) : undefined;
  const subject = market?.asset
    ? `${market.asset} on ${market.venue}`
    : plainSubject(reading);
  const metric = plainMetric(reading.metric);
  return `${subject}${metric === "price" && !/ on |:/.test(subject) ? " " : " · "}${metric}`;
}

/** Two lending markets side by side: a name for each, and what they share. */
export function plainPair(readings: readonly [Reading, Reading]) {
  const markets = readings.map(marketOf);
  const same = markets[0]?.venue === markets[1]?.venue;
  const names = readings.map((reading, i) => {
    const market = markets[i];
    if (!market) return plainSubject(reading);
    return same ? `${market.venue} ${i + 1}` : market.venue;
  });
  const shared = markets.find((market) => market?.asset) ?? markets[0];
  return { names, where: shared && whereOf(shared) };
}
