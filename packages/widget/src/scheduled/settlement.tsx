import { formatEther, parseEther } from "viem";
import { shortAddress, type CommitView } from "@aomi-labs/client";
import { NetworkFeeValue } from "@/thread/reference-preview/network-fee";
import { ExactAmount } from "@/ui/exact-amount";
import { asRecord, shownAmount } from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import {
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { Pair } from "./launch-review";

const decimal = (n: unknown): n is string =>
  typeof n === "string" && /^\d+(?:\.\d+)?$/.test(n);

type Movement = {
  direction: "in" | "out";
  amount: string;
  address: string;
  symbol?: string;
  counterparty?: string;
};

// An atomic wallet batch may carry the same receipt on every member. A
// simulation, even a successful one, is never evidence of a balance change.
export function confirmedEffects(batch: readonly CommitView[]) {
  const receipts = new Map<string, unknown>();
  for (const view of batch) {
    if (view.state !== "confirmed" || !view.transaction_id) continue;
    const effects = "effects" in view && view.effects;
    if (effects || !receipts.has(view.transaction_id))
      receipts.set(view.transaction_id, effects);
  }
  const changes: Movement[] = [];
  let fee: bigint | undefined = receipts.size ? BigInt(0) : undefined;
  for (const value of receipts.values()) {
    const effects = asRecord(value);
    const cost = asRecord(effects?.gas)?.native_cost;
    if (
      fee !== undefined &&
      decimal(cost) &&
      (cost.split(".")[1]?.length ?? 0) <= 18
    )
      fee += parseEther(cost);
    else fee = undefined;
    if (!Array.isArray(effects?.balance_changes)) continue;
    for (const entry of effects.balance_changes) {
      const row = asRecord(entry);
      if (
        !row ||
        row.token_id != null ||
        !decimal(row.amount) ||
        (row.direction !== "out" && row.direction !== "in") ||
        typeof row.asset !== "string" ||
        !/^(?:native|0x[\da-f]{40})$/i.test(row.asset)
      )
        continue;
      changes.push({
        address: row.asset.toLowerCase(),
        amount: row.amount,
        direction: row.direction,
        counterparty:
          typeof row.counterparty === "string" &&
          /^0x[\da-f]{40}$/i.test(row.counterparty) &&
          !/^0x0{40}$/i.test(row.counterparty)
            ? row.counterparty
            : undefined,
        symbol:
          typeof row.symbol === "string" && !row.symbol.startsWith("0x")
            ? row.symbol
            : undefined,
      });
    }
  }
  return { changes, fee: fee === undefined ? undefined : formatEther(fee) };
}

function MovementRow({ change, chain }: { change: Movement; chain: string }) {
  const { address, amount, direction, counterparty } = change;
  const token = useRegistryToken("", { chain, address });
  const symbol =
    token?.symbol ??
    (address === "native"
      ? (gasToken(chain) ?? "Native")
      : (change.symbol ?? shortAddress(address)));
  const Icon = tokenMark(token?.icon ?? null, symbol);
  return (
    <Pair
      name={
        <>
          {direction === "in" ? "Received" : "Sent"}
          {counterparty && (
            <span className="type-meta block" title={counterparty}>
              {direction === "in" ? "from" : "to"} {shortAddress(counterparty)}
            </span>
          )}
        </>
      }
      value={
        <span
          title={address}
          className="inline-flex items-center gap-1.5 tabular-nums"
        >
          <Icon className="size-4" />
          <ExactAmount shown={shownAmount(amount)} exact={amount} /> {symbol}
        </span>
      }
    />
  );
}

export function Settlement({
  batch,
  chain,
  at,
}: {
  batch: readonly CommitView[];
  at: number;
  chain: string;
}) {
  const { changes, fee } = confirmedEffects(batch);
  return (
    <>
      {changes.map((change, i) => (
        <MovementRow key={i} change={change} chain={chain} />
      ))}
      {fee !== undefined && gasToken(chain) && (
        <Pair
          name="Network fee"
          value={
            <NetworkFeeValue
              fee={fee + " " + gasToken(chain)}
              chain={chain}
              at={at}
            />
          }
        />
      )}
    </>
  );
}
