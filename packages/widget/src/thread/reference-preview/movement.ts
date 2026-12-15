import {
  normalizeSolanaCluster,
  type Event,
  type ReplyFact,
  type DisplayChip,
} from "@aomi-labs/client";
import {
  tracePart,
  type TraceToolPart,
  type TracePart,
} from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import { asRecord, parseRecord } from "@aomi-labs/client/trace";

type Amount = Extract<DisplayChip, { kind: "amount" }> & {
  symbol: string;
  whole: string;
};

function exact(
  chip: DisplayChip | undefined,
  direction: "out" | "in",
): chip is Amount {
  return (
    chip?.kind === "amount" &&
    chip.direction === direction &&
    chip.vouched &&
    !chip.basis &&
    !!chip.symbol &&
    !!chip.whole &&
    /^\d+(?:\.\d+)?$/.test(chip.whole) &&
    /[1-9]/.test(chip.whole)
  );
}

function asset(value: unknown) {
  if (typeof value !== "string") return;
  return /^(native|0x0{40}|0xe{40})$/i.test(value)
    ? "native"
    : value.toLowerCase();
}

const decimal = (n: unknown): n is string =>
  typeof n === "string" && /^\d+(?:\.\d+)?$/.test(n);

function approval(effects: ReturnType<typeof asRecord>) {
  const approvals = effects?.approvals;
  if (
    !Array.isArray(approvals) ||
    approvals.length !== 1 ||
    (effects?.balance_changes != null &&
      (!Array.isArray(effects.balance_changes) ||
        effects.balance_changes.length > 0))
  )
    return;
  const entry = asRecord(approvals[0]);
  if (
    !entry ||
    entry.kind ||
    entry.token_id ||
    entry.unlimited ||
    entry.revoked ||
    !decimal(entry.amount) ||
    !/[1-9]/.test(entry.amount) ||
    typeof entry.asset !== "string" ||
    !/^0x[\da-f]{40}$/i.test(entry.asset)
  )
    return;
  return { address: entry.asset, whole: entry.amount };
}

// A link label is authored prose. Only a successful callback on this network
// can confirm a transaction. Require matching staged actions for a swap.
export function receipt(
  parts: readonly TracePart[],
  href: string,
  chain: string,
) {
  const matches = parts.flatMap((part) => {
    if (
      part.type !== "tool-call" ||
      part.running ||
      !["evm_commit_txs", "svm_commit_txs"].includes(part.toolName)
    )
      return [];
    const result = parseRecord(part.result);
    if (
      !result ||
      result.transaction_url !== href ||
      result.status !== "success" ||
      result.error
    )
      return [];
    const network =
      part.toolName === "evm_commit_txs"
        ? "eip155:" + result.chain_ref
        : normalizeSolanaCluster(String(result.chain_ref));
    return network === chain ? [{ result, move: part.display?.result }] : [];
  });
  if (matches.length !== 1) return;
  const { result, move } = matches[0]!;
  const effects = asRecord(result.effects);
  const gas = asRecord(effects?.gas);
  const symbol = gas?.symbol ?? gasToken(chain);
  const fee =
    decimal(gas?.native_cost) && typeof symbol === "string"
      ? gas.native_cost + " " + symbol
      : typeof effects?.network_fee === "string"
        ? effects.network_fee
        : undefined;
  const base = {
    fee,
    approval: chain.startsWith("eip155:") ? approval(effects) : undefined,
  };
  if (
    move?.kind !== "moved" ||
    !exact(move.chip, "out") ||
    !exact(move.received, "in") ||
    move.chip.chain !== chain ||
    move.received.chain !== chain ||
    !Array.isArray(result.pending_ids)
  )
    return { ...base, swap: undefined };
  const { chip: sent, received } = move;
  const ids = result.pending_ids
    .map((item) => asRecord(item)?.id)
    .filter((id) => id != null);
  const prepared = parts.some((step) => {
    if (
      step.type !== "tool-call" ||
      step.toolName !== "swap_prepare" ||
      step.running
    )
      return false;
    const swap = parseRecord(step.result);
    return (
      swap &&
      "eip155:" + swap.chain_id === chain &&
      Array.isArray(swap.pending_tx_ids) &&
      swap.pending_tx_ids.some((id) => ids.includes(id)) &&
      asset(asRecord(swap.from_token)?.address) ===
        asset(sent.address ?? "native") &&
      asset(asRecord(swap.to_token)?.address) ===
        asset(received.address ?? "native")
    );
  });
  return {
    fee,
    approval: undefined,
    swap: prepared ? { sent, received } : undefined,
  };
}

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

// The visible trace folds a batch's callbacks into a single tool step.
// Recover an individual receipt from the original events on demand. Chat
// scopes by call ID and History scopes by the durable commit ID.
export function linkedReceipt(
  events: readonly Event[],
  href: string,
  chain: string,
  source: { tools: readonly TraceToolPart[] } | { commitId: string },
) {
  const matches = events.flatMap((event) => {
    if (
      event.type !== "tool_complete" ||
      !["evm_commit_txs", "svm_commit_txs"].includes(event.tool_name)
    )
      return [];
    const result = parseRecord(event.result);
    if (!result || result.transaction_url !== href) return [];
    const callId = event.call_id ?? event.id;
    const match =
      "tools" in source
        ? source.tools.some(
            (tool) =>
              tool.toolCallId === callId && tool.toolName === event.tool_name,
          )
        : result.commit_id === source.commitId;
    if (!match) return [];
    const part = tracePart(event)?.part;
    return part?.type === "tool-call" ? [{ part, at: event.occurred_at }] : [];
  });
  const match = matches.length === 1 ? matches[0] : undefined;
  const at = match && (match.at >= 1e12 ? match.at / 1000 : match.at);
  const read = (parts: readonly TracePart[]) => {
    const result = receipt(parts, href, chain);
    return result && { ...result, at };
  };
  if ("tools" in source) {
    const direct = read(source.tools);
    if (direct || !match) return direct;
    return read([
      match.part,
      ...source.tools.filter((t) => t.toolName === "swap_prepare"),
    ]);
  }
  if (!match) return;
  const callback = match.part;
  // Pending IDs can be reused across turns. Only take preparation evidence
  // from the original call's turn, never from another swap in this thread.
  const owner = events.find(
    (event) =>
      event.type === "message" &&
      event.tool_call_id === callback.toolCallId &&
      event.tool_name === callback.toolName,
  )?.turn_id;
  const prepared = owner
    ? events.flatMap((event) => {
        if (
          event.turn_id !== owner ||
          (event.type !== "message" && event.type !== "tool_complete") ||
          event.tool_name !== "swap_prepare"
        )
          return [];
        const part = tracePart(event)?.part;
        return part ? [part] : [];
      })
    : [];
  return read([callback, ...prepared]);
}
