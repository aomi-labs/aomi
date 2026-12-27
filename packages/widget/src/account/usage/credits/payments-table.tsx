"use client";

import type { CreditLedgerEntry } from "@aomi-labs/client";
import {
  ArrowSquareOutIcon,
  CreditCardIcon,
  ReceiptIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { dataTable } from "@/ui/aomi/data-table";
import { StatusPill } from "@/ui/aomi/status-pill";
import { formatDate, formatUsd } from "@/lib/format";

const NETWORKS: Record<string, { name: string; explorer: string }> = {
  "eip155:1": { name: "Ethereum", explorer: "https://etherscan.io" },
  "eip155:10": {
    name: "Optimism",
    explorer: "https://optimistic.etherscan.io",
  },
  "eip155:8453": { name: "Base", explorer: "https://basescan.org" },
  "eip155:84532": {
    name: "Base Sepolia",
    explorer: "https://sepolia.basescan.org",
  },
  "eip155:42161": { name: "Arbitrum", explorer: "https://arbiscan.io" },
};

// Six columns from 560px; below that each row stacks into two lines:
// description and amount, then date · method and status.
const COLS =
  "@[560px]:grid-cols-[60px_minmax(0,1fr)_minmax(0,112px)_72px_92px_20px] gap-x-3";

/** Top-ups, refunds and balance usage, newest first, in a scrolling table. */
export function PaymentsTable({
  entries,
  maxHeight = 254,
}: {
  entries: CreditLedgerEntry[];
  maxHeight?: number;
}) {
  return (
    <div className={cn(dataTable.frame, "@container overflow-hidden")}>
      <div className="overflow-y-auto" style={{ maxHeight }}>
        <div role="table" aria-label="Payments">
          <div
            role="row"
            className={cn(
              dataTable.head,
              "border-aomi-border sticky top-0 hidden h-9 items-center border-b px-4 @[560px]:grid",
              COLS,
            )}
          >
            <span role="columnheader" aria-colindex={1}>
              Date
            </span>
            <span role="columnheader" aria-colindex={2}>
              Description
            </span>
            <span role="columnheader" aria-colindex={3}>
              Method
            </span>
            <span role="columnheader" aria-colindex={4} className="text-right">
              Amount
            </span>
            <span
              role="columnheader"
              aria-colindex={5}
              className="@[560px]:pl-3"
            >
              Status
            </span>
            <span role="columnheader" aria-colindex={6} aria-label="Link" />
          </div>
          <div className="divide-aomi-border divide-y">
            {entries.map((entry) => (
              <PaymentRow entry={entry} key={entry.id} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function PaymentRow({ entry }: { entry: CreditLedgerEntry }) {
  const network = paymentNetwork(entry);
  const txUrl = transactionUrl(entry, network);
  const added = entry.amount_microusd > 0;
  const refunded = entry.entry_kind === "refund";
  const Icon =
    entry.payment_method === "wallet"
      ? WalletIcon
      : entry.payment_method === "card"
        ? CreditCardIcon
        : ReceiptIcon;
  return (
    <div
      role="row"
      className={cn(
        "type-meta grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-0.5 px-4 py-2.5 @[560px]:h-11 @[560px]:py-0",
        COLS,
      )}
    >
      <span role="cell" aria-colindex={2} className="truncate @[560px]:order-2">
        {description(entry.entry_kind)}
      </span>
      <span
        role="cell"
        aria-colindex={4}
        className={cn(
          "text-right font-medium tabular-nums @[560px]:order-4",
          refunded && "text-aomi-muted",
        )}
      >
        {added ? "" : "−"}
        {formatUsd(Math.abs(entry.amount_microusd) / 1_000_000)}
      </span>
      <span className="text-aomi-muted type-meta @[560px]:type-meta flex min-w-0 items-center gap-1.5 @[560px]:contents">
        <span
          role="cell"
          aria-colindex={1}
          className="shrink-0 tabular-nums @[560px]:order-1"
        >
          {formatDate(entry.created_at)}
        </span>
        <span aria-hidden className="@[560px]:hidden">
          ·
        </span>
        <span
          role="cell"
          aria-colindex={3}
          className="flex min-w-0 items-center gap-1.5 @[560px]:order-3"
        >
          <Icon
            size={14}
            className="hidden shrink-0 @[560px]:block"
            aria-hidden
          />
          <span className="truncate">
            {entry.payment_method === "wallet"
              ? `USDC${network ? ` · ${network.name}` : ""}`
              : entry.payment_method === "card"
                ? "Card"
                : "From balance"}
          </span>
        </span>
      </span>
      <span className="flex items-center justify-end gap-1 @[560px]:contents">
        <span
          role="cell"
          aria-colindex={5}
          className="@[560px]:order-5 @[560px]:pl-3"
        >
          <StatusPill
            tone={entry.entry_kind === "purchase" ? "success" : "neutral"}
          >
            {status(entry.entry_kind)}
          </StatusPill>
        </span>
        {txUrl ? (
          <a
            href={txUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="View transaction"
            className="text-aomi-muted hover:text-aomi-fg rounded-chip flex size-6 items-center justify-center transition-colors @[560px]:order-6 @[560px]:size-5"
          >
            <ArrowSquareOutIcon size={14} />
          </a>
        ) : (
          <span className="hidden @[560px]:order-6 @[560px]:block" />
        )}
      </span>
    </div>
  );
}

function description(kind: string): string {
  if (kind === "purchase") return "Added funds";
  if (kind === "usage_debit") return "Used past allowance";
  if (kind === "builder_charge") return "Builder charge";
  if (kind === "refund") return "Refund";
  if (kind === "dispute") return "Dispute";
  if (kind === "reinstatement") return "Reinstatement";
  return "Adjustment";
}

function status(kind: string): string {
  if (kind === "purchase") return "Paid";
  if (kind === "refund") return "Refunded";
  if (kind === "dispute") return "Disputed";
  return "Usage";
}

function paymentNetwork(entry: CreditLedgerEntry) {
  const network = entry.metadata?.payment_network;
  return typeof network === "string" ? NETWORKS[network] : undefined;
}

function transactionUrl(
  entry: CreditLedgerEntry,
  network: (typeof NETWORKS)[string] | undefined,
): string | null {
  const transaction = entry.metadata?.transaction;
  if (
    entry.payment_method !== "wallet" ||
    !network ||
    typeof transaction !== "string" ||
    !/^0x[0-9a-f]{64}$/i.test(transaction)
  ) {
    return null;
  }
  return `${network.explorer}/tx/${transaction}`;
}
