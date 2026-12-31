import { CHAIN_NAMES, shortAddress } from "@aomi-labs/client";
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
  /** Tells two pools of one venue apart. */
  id?: string;
  asset?: string;
  network?: string;
};
const networkOf = (chain: string) =>
  chain.startsWith("solana")
    ? "Solana"
    : (CHAIN_NAMES[Number(chain.replace(/^eip155:/, ""))] ??
      chain[0]!.toUpperCase() + chain.slice(1));

/** The two ways the backend names a lending market: "Base USDC/Aave", or
 * "eip155:1/<asset>/<vault or pool>". */
function marketOf({ subject, source }: Reading): Market | undefined {
  const [, network, asset, venue] =
    /^([A-Z]\w+) ([^\s/]+)\/([^/]+)$/.exec(subject) ?? [];
  if (venue) return { venue, asset, network };
  const [, chain, id] = /^(eip155:\d+)\/[^/]+\/([^/]+)$/.exec(subject) ?? [];
  if (!chain) return;
  return {
    venue: source.startsWith("morpho_") ? "Morpho" : "Lending pool",
    id: shortAddress(id!),
    network: networkOf(chain),
  };
}
const whereOf = ({ asset, network }: Market) =>
  asset ? `${asset} on ${network}` : network;

/** What a reading is about, without the ids the backend uses for it. */
export function plainSubject(reading: Reading) {
  const market = marketOf(reading);
  if (market)
    return `${[market.venue, market.id].filter(Boolean).join(" ")}, ${whereOf(market)}`;
  const [, kind, name] =
    /^(coingecko|kalshi):(.+)$/.exec(reading.subject) ?? [];
  if (kind === "kalshi") return `Kalshi market ${name}`;
  if (name)
    return name.replace(
      /(^|-)(\w)/g,
      (_, dash: string, letter: string) => (dash && " ") + letter.toUpperCase(),
    );
  const [, chain, token] =
    /^(?:token:)?([\w-]+(?::[\w-]+)?)[/:](native|0x[0-9a-f]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/i.exec(
      reading.subject,
    ) ?? [];
  if (!token) return reading.subject;
  return `${token === "native" ? "Network coin" : `Token ${shortAddress(token)}`} on ${networkOf(chain!)}`;
}

/** Two lending markets side by side: a name for each, and what they share. */
export function plainPair(readings: readonly [Reading, Reading]) {
  const markets = readings.map(marketOf);
  const same = markets[0]?.venue === markets[1]?.venue;
  const names = readings.map((reading, i) => {
    const market = markets[i];
    if (!market) return plainSubject(reading);
    return same && market.id ? `${market.venue} ${market.id}` : market.venue;
  });
  const shared = markets.find((market) => market?.asset) ?? markets[0];
  return { names, where: shared && whereOf(shared) };
}
