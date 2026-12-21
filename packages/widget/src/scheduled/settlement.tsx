import { formatEther, parseEther } from "viem";
import { shortAddress, type CommitView } from "@aomi-labs/client";
import { NetworkFeeValue } from "@/thread/reference-preview/network-fee";
import { cn } from "@/lib/cn";
import { Fact } from "@/ui/aomi/fact";
import { ExactAmount } from "@/ui/exact-amount";
import { asRecord, shownAmount } from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import {
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";

const decimal = (n: unknown): n is string =>
  typeof n === "string" && /^\d+(?:\.\d+)?$/.test(n);

// Base58 is case sensitive. Only an EVM address folds.
const address = (value: string) =>
  /^(?:native|0x[\da-f]{40})$/i.test(value)
    ? value.toLowerCase()
    : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)
      ? value
      : undefined;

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
        !address(row.asset)
      )
        continue;
      changes.push({
        address: address(row.asset)!,
        amount: row.amount,
        direction: row.direction,
        counterparty:
          typeof row.counterparty === "string" &&
          !/^0x0{40}$/i.test(row.counterparty)
            ? address(row.counterparty)
            : undefined,
        symbol:
          typeof row.symbol === "string" && !address(row.symbol)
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
  const received = direction === "in";
  return (
    <div className="flex min-w-0 items-center gap-3 px-1 py-3">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center"
      >
        <Icon className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="type-control truncate font-medium" title={address}>
          {symbol}
        </p>
        <p
          className="type-meta text-aomi-muted mt-0.5 truncate"
          title={counterparty}
        >
          {received ? "Received" : "Sent"}
          {counterparty &&
            (received ? " from " : " to ") + shortAddress(counterparty)}
        </p>
      </div>
      <p
        className={cn(
          "type-meta max-w-[60%] truncate text-right font-medium tabular-nums",
          received ? "text-aomi-success" : "text-aomi-danger",
        )}
      >
        <ExactAmount
          sign={received ? "+" : "−"}
          shown={shownAmount(amount)}
          exact={amount}
        />
      </p>
    </div>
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
    <div>
      {changes.map((change, i) => (
        <MovementRow key={i} change={change} chain={chain} />
      ))}
      {fee !== undefined && gasToken(chain) && (
        <div className="px-1">
          <Fact label="Network fee">
            <NetworkFeeValue
              fee={fee + " " + gasToken(chain)}
              chain={chain}
              at={at}
            />
          </Fact>
        </div>
      )}
    </div>
  );
}
