import type { Reading } from "./series";

/** Metrics whose own name is not plain enough for a guest. */
const METRICS: Record<string, string> = {
  supply_apy: "yearly rate",
  net_apy: "yearly rate",
  reward_apy: "yearly rate from bonus coins",
  estimated_output: "what you’d get",
  mid_price: "price",
  best_bid: "best price to sell at",
  best_ask: "best price to buy at",
  yes_price: "price of Yes",
  no_price: "price of No",
  top_ten_holders: "held by the ten largest wallets",
  total_share: "all the coins",
};
export const plainMetric = (metric: string) =>
  METRICS[metric] ?? metric.replaceAll("_", " ");

/** The backend names the subject. A raw id is not a name, so it is left out. */
const isId = (subject: string) => /:|0x/.test(subject);

/** What was read: "Bitcoin price", or "Base USDC/Aave · yearly rate". */
export function plainTitle({ subject, metric }: Reading) {
  const words = plainMetric(metric);
  if (isId(subject)) return words;
  return `${subject}${words === "price" ? " " : " · "}${words}`;
}

/** Splits "Base USDC/Aave" into the venue and "USDC on Base". */
export function venueOf({ subject }: Reading) {
  if (isId(subject)) return { name: "" };
  const [, network, asset, name] = /^(.+) (\S+)\/(.+)$/.exec(subject) ?? [];
  return name ? { name, where: `${asset} on ${network}` } : { name: subject };
}

/** A source without the id of its call. */
export const plainSource = (source: string) =>
  source.replace(/:t_\w+/, "").replaceAll("_", " ");
