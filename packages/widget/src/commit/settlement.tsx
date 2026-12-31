import { formatEther, parseEther } from "viem";
import {
  isMessageCommit,
  isTerminalCommit,
  shortAddress,
  type CommitView,
  type CommitHandle,
} from "@aomi-labs/client";
import { NetworkFeeValue } from "@/thread/reference-preview/network-fee";
import { cn } from "@/lib/cn";
import { Fact, Facts } from "@/ui/aomi/fact";
import { Network } from "@/thread/reference-preview/card";
import { ExactAmount } from "@/ui/exact-amount";
import { asRecord, shownAmount } from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import {
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { refusedSigned } from "@/sidebar/activity/presentation";
import { SignerLabel } from "@/scheduled/run-details";

/** The wallet can return before its report reaches the service. A client
 * request ID alone is allocated before the wallet is asked. */
export function walletAsked({ view, recoveryRecord: local }: CommitHandle) {
  return Boolean(
    view.wallet_attempt ||
    view.transaction_id ||
    local?.attemptId ||
    local?.callsId ||
    local?.transactionId ||
    local?.transactionIds?.length,
  );
}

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
export function confirmedMovements(batch: readonly CommitView[]) {
  const receipts = new Map<string, unknown>();
  for (const view of batch) {
    if (view.state !== "confirmed" || !view.transaction_id) continue;
    if (view.effects || !receipts.has(view.transaction_id))
      receipts.set(view.transaction_id, view.effects);
  }
  const changes: Movement[] = [];
  for (const value of receipts.values()) {
    const effects = asRecord(value);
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
  return changes;
}

/** What the wallet paid the network for a batch, each transaction once.
 * Nothing when a transaction's fee is unknown or someone else paid it. */
export function networkFee(batch: readonly CommitView[]) {
  const fees = new Map<string, CommitView["network_fee"]>();
  for (const view of batch)
    if (view.transaction_id && isTerminalCommit(view))
      fees.set(
        view.transaction_id,
        view.network_fee ?? fees.get(view.transaction_id),
      );
  if (!fees.size) return;
  let total = BigInt(0);
  for (const fee of fees.values()) {
    if (fee?.payer !== "wallet") return;
    total += parseEther(fee.amount);
  }
  return formatEther(total);
}

/** It ran on chain and was undone, which still costs its fee. */
export const reverted = (view: CommitView) =>
  view.failure_code === "commit_chain_reverted";

/** It ended without reaching the chain. A wallet that was asked may still
 * have sent it, unless its answer or the service's says otherwise. */
const neverSent = (view: CommitView) =>
  view.state === "rejected" ||
  view.failure_code === "wallet_not_submitted" ||
  view.failure_code === "commit_dependency_failed" ||
  view.failure_code === "commit_batch_stopped" ||
  !!refusedSigned(view.failure_code) ||
  (!view.transaction_id && !view.wallet_attempt);

/** Whether it is certain that a batch left every balance as it was. */
export const noTokensMoved = (batch: readonly CommitView[]) =>
  batch.every((view) => {
    if (isMessageCommit(view) || !isTerminalCommit(view)) return false;
    if (view.state === "confirmed") {
      const { balance_changes: changes, approvals } = view.effects ?? {};
      return (
        Array.isArray(changes) &&
        !changes.length &&
        Array.isArray(approvals) &&
        approvals.length > 0
      );
    }
    return reverted(view) || neverSent(view);
  });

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
    <div className="flex min-w-0 items-center gap-3 py-2">
      <Icon aria-hidden="true" className="size-5.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="type-control truncate font-medium" title={address}>
          {symbol}
        </p>
        <p className="type-meta text-aomi-muted" title={counterparty}>
          {received ? "Received" : "Sent"}
        </p>
      </div>
      <p
        className={cn(
          "type-section-page max-w-[60%] truncate text-right font-medium tabular-nums",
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

/** What a batch moved, then from which wallet, where and at what fee. */
export function Settlement({
  batch,
  chain,
  at,
  dense = false,
}: {
  batch: readonly CommitView[];
  chain: string;
  /** When it settled, for the fee's worth then. */
  at?: number;
  /** In a small popup whose transactions already name the network. */
  dense?: boolean;
}) {
  const changes = confirmedMovements(batch);
  const fee = networkFee(batch);
  return (
    <>
      {changes.length > 0 && (
        <div>
          {changes.map((change, i) => (
            <MovementRow key={i} change={change} chain={chain} />
          ))}
        </div>
      )}
      <Facts dense={dense}>
        <Fact label="Wallet">
          <SignerLabel address={batch[0]!.signer} />
        </Fact>
        {!dense && (
          <Fact label="Network">
            <Network chain={chain} />
          </Fact>
        )}
        {fee && gasToken(chain) && (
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
