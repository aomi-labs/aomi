"use client";

import type { ReactNode } from "react";
import {
  shortAddress,
  type WalletTransaction,
  type WalletTransactionApproval,
  type WalletTransactionKind,
  type WalletTransactionMove,
} from "@aomi-labs/client";
import {
  shownAmount,
  walletTitle,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { formatDate, formatTime, formatUsd, formatWorth } from "@/lib/format";
import {
  ArrowDownLeftIcon,
  ArrowSquareOutIcon,
  ArrowUpRightIcon,
  ArrowsLeftRightIcon,
  CheckCircleIcon,
  ClockIcon,
  FileCodeIcon,
  HandCoinsIcon,
  KeyIcon,
  TrayArrowDownIcon,
  TrayArrowUpIcon,
  XCircleIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { traceIcon } from "@/thread/trace-icons";
import { AomiMark } from "@/ui/aomi-mark";
import { ExactAmount } from "@/ui/exact-amount";
import { ChainLabel, WalletLabel } from "./parts";

const KIND_ICON: Record<WalletTransactionKind, IconComponent> = {
  swap: ArrowsLeftRightIcon,
  wrap: ArrowsLeftRightIcon,
  bridge: ArrowsLeftRightIcon,
  deposit: TrayArrowDownIcon,
  repay: TrayArrowDownIcon,
  withdraw: TrayArrowUpIcon,
  borrow: TrayArrowUpIcon,
  claim: HandCoinsIcon,
  send: ArrowUpRightIcon,
  receive: ArrowDownLeftIcon,
  approve: KeyIcon,
  call: FileCodeIcon,
};

/** The app's own mark, else a glyph for what the transaction did. */
export function TransactionMark({
  tx,
  className,
}: {
  tx: WalletTransaction;
  className?: string;
}) {
  const Icon = tx.app?.package
    ? traceIcon("package:" + tx.app.package)
    : KIND_ICON[tx.kind];
  return <Icon aria-hidden className={className} />;
}

const STATUS = {
  confirmed: ["Confirmed", CheckCircleIcon, "text-aomi-success"],
  failed: ["Failed", XCircleIcon, "text-aomi-danger"],
  pending: ["Pending", ClockIcon, "text-aomi-muted"],
} as const;

export function TransactionStatus({ tx }: { tx: WalletTransaction }) {
  const [label, Icon, tone] = STATUS[tx.status];
  return (
    <span className={cn("inline-flex items-center gap-1", tone)}>
      <Icon aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

/** A ticker, or a contract nobody vouches for as its short address. */
export const assetName = (item: {
  symbol?: string | null;
  token?: string | null;
}) =>
  item.symbol && item.symbol !== item.token
    ? item.symbol
    : item.token
      ? shortAddress(item.token)
      : "Native coin";

/** Moves nobody asked for stay out of a transaction the wallet did ask for. */
export const wantedMoves = (tx: WalletTransaction) => {
  const wanted = (tx.moves ?? []).filter((item) => !item.spam);
  return wanted.length ? wanted : (tx.moves ?? []);
};

/** A debt token is worth less than nothing: more of it is owed, not gained. */
export const owed = (item: WalletTransactionMove) => (item.usd ?? 0) < 0;
const gained = (item: WalletTransactionMove) =>
  (item.direction === "in") !== owed(item);

const amountOf = (item: WalletTransactionMove) =>
  item.token_id ? `#${item.token_id}` : shownAmount(item.amount);

export function MoveMark({
  item,
  className,
}: {
  item: Pick<WalletTransactionMove, "icon" | "symbol" | "badge">;
  className?: string;
}) {
  const Icon = traceIcon(item.icon ?? "token:generic", undefined, {
    symbol: item.symbol ?? undefined,
    badge: item.badge ?? undefined,
  });
  return <Icon aria-hidden className={className} />;
}

/** One move on one line, for a ledger. */
export function MoveLine({ item }: { item: WalletTransactionMove }) {
  const inbound = item.direction === "in";
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-1.5 whitespace-nowrap tabular-nums",
        gained(item) ? "text-aomi-success" : "text-aomi-fg",
      )}
    >
      <MoveMark item={item} className="size-3.5 shrink-0" />
      <span className="truncate">
        {inbound ? "+" : "−"}
        {amountOf(item)} {assetName(item)}
      </span>
    </span>
  );
}

export const approvalAmount = (approval: WalletTransactionApproval) =>
  approval.revoked
    ? "Revoked"
    : approval.unlimited
      ? "Unlimited"
      : approval.amount
        ? shownAmount(approval.amount)
        : "One item";

const row = "flex min-h-12 min-w-0 items-center gap-3 py-1.5";

function Asset({
  mark,
  name,
  detail,
  children,
}: {
  mark: ReactNode;
  name: string;
  detail?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={row}>
      <span className="relative flex size-6 shrink-0">{mark}</span>
      <div className="min-w-0 flex-1">
        <p className="type-control truncate font-medium" title={name}>
          {name}
        </p>
        {detail && (
          <p className="type-meta text-aomi-muted truncate">{detail}</p>
        )}
      </div>
      <div className="shrink-0 text-right">{children}</div>
    </div>
  );
}

/** What moved and what was permitted: the body of the hover card and of the
 * opened transaction. */
export function Moved({ tx }: { tx: WalletTransaction }) {
  const moves = wantedMoves(tx);
  const approvals = tx.approvals ?? [];
  const nothing =
    tx.status === "failed"
      ? tx.signed
        ? "Nothing left the wallet except the network fee."
        : "Nothing moved."
      : tx.status === "pending"
        ? "Waiting for its network to confirm it."
        : "No tokens moved.";
  return (
    <>
      {moves.map((item, index) => {
        const inbound = item.direction === "in";
        const name = assetName(item);
        return (
          <Asset
            key={index}
            mark={<MoveMark item={item} className="size-6" />}
            name={name}
            detail={
              owed(item)
                ? "Debt"
                : item.name && item.name !== name
                  ? item.name
                  : undefined
            }
          >
            <p
              className={cn(
                "type-section-page font-medium tabular-nums",
                gained(item) ? "text-aomi-success" : "text-aomi-danger",
              )}
            >
              <ExactAmount
                shown={amountOf(item)}
                exact={item.token_id ? undefined : item.amount}
                sign={inbound ? "+" : "−"}
              />
            </p>
            {item.usd != null && (
              <p className="type-meta text-aomi-muted tabular-nums">
                {formatUsd(Math.abs(item.usd))}
              </p>
            )}
          </Asset>
        );
      })}
      {approvals.map((approval, index) => (
        <Asset
          key={"approval" + index}
          mark={
            <>
              <MoveMark item={approval} className="size-6" />
              <span className="bg-aomi-raised ring-aomi-raised absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full ring-1">
                <KeyIcon aria-hidden className="size-2.5" />
              </span>
            </>
          }
          name={assetName(approval)}
          detail={
            (approval.spender_name ?? shortAddress(approval.spender)) +
            (approval.revoked ? " can no longer spend it" : " can spend up to")
          }
        >
          <p className="type-section-page font-medium tabular-nums">
            {approvalAmount(approval)}
          </p>
        </Asset>
      ))}
      {!moves.length && !approvals.length && (
        <p className="type-meta text-aomi-muted py-1.5">{nothing}</p>
      )}
      {tx.error && (
        <p className="type-meta text-aomi-muted wrap-anywhere">
          Reason: {tx.error}
        </p>
      )}
      {(tx.unknown ?? []).includes("native") && (
        <p className="type-meta text-aomi-muted">
          The wallet sent several transactions in this block, so a native coin
          paid back by a contract may be missing here.
        </p>
      )}
    </>
  );
}

/** The other side of a plain transfer. */
export function transferParty(tx: WalletTransaction) {
  if (tx.kind !== "send" && tx.kind !== "receive") return;
  const address = wantedMoves(tx).find(
    (item) => item.counterparty,
  )?.counterparty;
  return address
    ? { label: tx.kind === "send" ? "To" : "From", address }
    : undefined;
}

/** What the fee was worth then; the coin amount shows on tap. */
export function TransactionFee({ tx }: { tx: WalletTransaction }) {
  const fee = tx.fee;
  if (!fee) return null;
  if (!fee.by_wallet) return <>Paid by sender</>;
  const exact = `${fee.amount} ${fee.symbol ?? ""}`.trim();
  return (
    <ExactAmount
      shown={
        fee.usd
          ? formatWorth(fee.usd)
          : `${shownAmount(fee.amount)} ${fee.symbol ?? ""}`.trim()
      }
      exact={exact}
    />
  );
}

export const transactionTime = (tx: WalletTransaction) =>
  tx.time ? `${formatDate(tx.time)}, ${formatTime(tx.time)}` : "Not yet";

export const transactionWallet = (
  tx: WalletTransaction,
  wallets: readonly PortfolioWalletInfo[],
): PortfolioWalletInfo =>
  wallets.find((wallet) =>
    wallet.addresses.some(
      (address) => address.toLowerCase() === tx.wallet.toLowerCase(),
    ),
  ) ?? { id: tx.wallet, addresses: [tx.wallet] };

export const transactionWalletName = (
  tx: WalletTransaction,
  wallets: readonly PortfolioWalletInfo[],
) => walletTitle(transactionWallet(tx, wallets));

/** "Made in" and its chat, or nothing for a transaction made elsewhere. */
export function MadeInAomi({
  tx,
  className,
}: {
  tx: WalletTransaction;
  className?: string;
}) {
  if (!tx.aomi) return null;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <AomiMark size={12} className="shrink-0" />
      <span className="truncate">{tx.aomi.chat ?? "Aomi chat"}</span>
    </span>
  );
}

/** The hover card on a transaction link. */
export function TransactionCard({
  tx,
  wallets,
}: {
  tx: WalletTransaction;
  wallets: readonly PortfolioWalletInfo[];
}) {
  const party = transferParty(tx);
  const facts: [string, ReactNode][] = [
    ...(party
      ? [
          [
            party.label,
            <span className="type-address" key="party" title={party.address}>
              {shortAddress(party.address)}
            </span>,
          ] as [string, ReactNode],
        ]
      : []),
    ["Network", <ChainLabel key="chain" chain={tx.chain} />],
    [
      "Wallet",
      <WalletLabel key="wallet" wallet={transactionWallet(tx, wallets)} />,
    ],
    ...(tx.fee
      ? [
          ["Network fee", <TransactionFee key="fee" tx={tx} />] as [
            string,
            ReactNode,
          ],
        ]
      : []),
    ["Time", transactionTime(tx)],
  ];
  return (
    <div data-testid="transaction-card">
      <div className="flex items-center gap-2">
        <TransactionMark tx={tx} className="size-5 shrink-0" />
        <span className="type-row min-w-0 flex-1 truncate" title={tx.title}>
          {tx.title}
        </span>
        <span className="shrink-0">
          <TransactionStatus tx={tx} />
        </span>
      </div>
      <div className="mt-2">
        <Moved tx={tx} />
      </div>
      <div className="border-aomi-border mt-2 space-y-1.5 border-t pt-2.5">
        {facts.map(([label, value]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-2"
          >
            <span className="text-aomi-muted shrink-0">{label}</span>
            <span className="min-w-0 text-right font-medium tabular-nums">
              {value}
            </span>
          </div>
        ))}
      </div>
      <div className="border-aomi-border mt-3 flex items-center justify-between gap-3 border-t pt-2.5">
        {tx.aomi ? (
          <MadeInAomi tx={tx} />
        ) : (
          <span className="text-aomi-muted">Not made in Aomi</span>
        )}
        {tx.url && (
          <a
            href={tx.url}
            target="_blank"
            rel="noreferrer"
            className="text-aomi-accent-strong type-address inline-flex shrink-0 items-center gap-1 hover:underline"
          >
            {shortAddress(tx.hash)}
            <ArrowSquareOutIcon aria-hidden className="size-3" />
          </a>
        )}
      </div>
    </div>
  );
}
