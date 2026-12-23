import { formatEther, parseEther } from "viem";
import { shortAddress, type CommitView } from "@aomi-labs/client";
import { NetworkFeeValue } from "@/thread/reference-preview/network-fee";
import { cn } from "@/lib/cn";
import { Fact } from "@/ui/aomi/fact";
import { Network } from "@/thread/reference-preview/card";
import { ExactAmount } from "@/ui/exact-amount";
import { asRecord, shownAmount } from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import {
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { Facts } from "./dialog";
import { SignerLabel } from "./run-details";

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
    <div className="flex min-w-0 items-center gap-3 py-2.5">
      <Icon aria-hidden="true" className="size-7 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={address}>
          {symbol}
        </p>
        <p className="text-aomi-muted truncate" title={counterparty}>
          {received ? "Received" : "Sent"}
          {counterparty &&
            (received ? " from " : " to ") + shortAddress(counterparty)}
        </p>
      </div>
      <p
        className={cn(
          "max-w-[60%] truncate text-right font-mono font-medium tabular-nums",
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

/** What a batch moved, then where, from which wallet and at what fee. */
export function Settlement({
  batch,
  chain,
  signer,
  at,
}: {
  batch: readonly CommitView[];
  at: number;
  chain: string;
  signer: string;
}) {
  const { changes, fee } = confirmedEffects(batch);
  return (
    <>
      {changes.length > 0 && (
        <div>
          {changes.map((change, i) => (
            <MovementRow key={i} change={change} chain={chain} />
          ))}
        </div>
      )}
      <Facts>
        <Fact label="Wallet">
          <SignerLabel address={signer} />
        </Fact>
        <Fact label="Network">
          <Network chain={chain} />
        </Fact>
        {fee !== undefined && gasToken(chain) && (
          <Fact label="Network fee">
            <NetworkFeeValue
              fee={fee + " " + gasToken(chain)}
              chain={chain}
              at={at}
            />
          </Fact>
        )}
      </Facts>
    </>
  );
}
