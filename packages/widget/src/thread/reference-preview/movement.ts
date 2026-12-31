import type { DisplayChip, ReplyFact } from "@aomi-labs/client";

type Amount = Extract<DisplayChip, { kind: "amount" }> & {
  symbol: string;
  whole: string;
};

const decimal = (n: unknown): n is string =>
  typeof n === "string" && /^\d+(?:\.\d+)?$/.test(n);

type Facts = ReadonlyMap<string, ReplyFact | undefined>;
function endpoint(fact?: ReplyFact) {
  const chip = fact?.chip;
  if (
    chip?.kind !== "token" ||
    chip.vouched === false ||
    chip.chain !== fact?.chain ||
    !decimal(fact.amount)
  )
    return;
  return {
    symbol: chip.label,
    whole: fact.amount,
    chain: chip.chain,
    icon: chip.icon,
    badge: chip.badge,
  };
}

// Follow the host's route handles only. A mention of USDC elsewhere in
// the message never inherits a quote just because it has the same ticker.
export function quote(facts: Facts, id: string) {
  if (!/^out:[\w-]+\/(?:in|out|mid\d+)$/.test(id)) return;
  const base = id.slice(0, id.indexOf("/") + 1);
  const route = facts.get(base + "route");
  // Only /in and /out are host-issued endpoints. Intermediate stops
  // can show a pair only when the host also supplied their path.
  if (
    id !== base + "in" &&
    id !== base + "out" &&
    !route?.edges?.some((e) => e.to === id)
  )
    return;
  const sent = endpoint(facts.get(base + "in"));
  const output = facts.get(base + "out");
  const received = endpoint(output);
  if (sent && received)
    return { sent, received, minimum: route?.minimum ?? output?.minimum };
}

type Side = Pick<Amount, "chain" | "whole" | "symbol" | "icon" | "badge">;
export type Pair = { sent: Side; received: Side };
