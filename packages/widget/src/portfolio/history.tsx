"use client";

import { useEffect, useMemo, useState } from "react";
import {
  shortAddress,
  tokenChainLabel,
  type WalletTransaction,
  type WalletTransactionKind,
} from "@aomi-labs/client";
import {
  plural,
  walletTitle,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { cn } from "@/lib/cn";
import { formatDate, formatTime } from "@/lib/format";
import {
  CaretRightIcon,
  ClockCounterClockwiseIcon,
  EyeSlashIcon,
  KeyIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import { Menu, menuTriggerClass } from "@/ui/aomi/menu";
import { AomiMark } from "@/ui/aomi-mark";
import { focusRing } from "@/sidebar/activity/presentation";
import { usePortfolio } from "./portfolio-context";
import { BrandMark } from "@/account/account-management/controls";
import { chainMark, ChainLabel, WalletLabel } from "./parts";
import {
  approvalAmount,
  assetName,
  MadeInAomi,
  MoveLine,
  transactionWallet,
  TransactionMark,
  transferParty,
  wantedMoves,
} from "./transaction";
import { TransactionSheet } from "./transaction-sheet";
import { transactionKey, useHistory, type HistoryFilter } from "./use-history";

const KINDS: { id: WalletTransactionKind; label: string }[] = [
  { id: "swap", label: "Swaps" },
  { id: "deposit", label: "Deposits" },
  { id: "withdraw", label: "Withdrawals" },
  { id: "claim", label: "Claims" },
  { id: "bridge", label: "Bridges" },
  { id: "send", label: "Sent" },
  { id: "receive", label: "Received" },
  { id: "approve", label: "Permissions" },
  { id: "borrow", label: "Borrows" },
  { id: "repay", label: "Repayments" },
  { id: "wrap", label: "Wraps" },
  { id: "call", label: "Contract calls" },
];

export type HistoryChoices = {
  kind: "all" | WalletTransactionKind;
  aomi: boolean;
};
export const allHistory: HistoryChoices = { kind: "all", aomi: false };

/** History's filters. Wallet and network are the page's own choice, so they
 * hold when the section changes. */
export function HistoryTools({
  value,
  onChange,
  account,
  wallets,
  chains,
  place,
  onPlace,
}: {
  value: HistoryChoices;
  onChange: (value: HistoryChoices) => void;
  wallets: readonly PortfolioWalletInfo[];
  /** CAIP-2. */
  chains: readonly string[];
  place: { wallet: string; chain: string };
  onPlace: (place: Partial<{ wallet: string; chain: string }>) => void;
  /** Signed in: only then does Aomi know what it made. */
  account: boolean;
}) {
  return (
    <>
      {wallets.length > 1 && (
        <Menu
          label="Wallet"
          align="end"
          value={place.wallet}
          options={[
            { id: "all", label: "All wallets" },
            ...wallets.map((wallet) => ({
              id: wallet.id,
              label: walletTitle(wallet),
              leading: (
                <BrandMark
                  brand={wallet.brand ?? "Wallet"}
                  size={15}
                  box={16}
                />
              ),
            })),
          ]}
          onChange={(wallet) => onPlace({ wallet })}
        />
      )}
      <Menu
        label="Network"
        align="end"
        search="networks"
        value={place.chain}
        options={[
          { id: "all", label: "All networks" },
          ...chains.map((chain) => ({
            id: chain,
            label: tokenChainLabel(chain),
            leading: chainMark(chain),
          })),
        ]}
        onChange={(chain) => onPlace({ chain })}
      />
      <Menu
        label="Transaction type"
        align="end"
        value={value.kind}
        groups={[
          { options: [{ id: "all", label: "All types" }] },
          { options: KINDS },
        ]}
        onChange={(kind) =>
          onChange({ ...value, kind: kind as HistoryChoices["kind"] })
        }
      />
      {account && (
        <button
          type="button"
          aria-pressed={value.aomi}
          onClick={() => onChange({ ...value, aomi: !value.aomi })}
          className={cn(
            menuTriggerClass(),
            focusRing,
            value.aomi &&
              "bg-aomi-action-tonal text-aomi-action-tonal-ink hover:bg-aomi-action-tonal-hover",
          )}
        >
          <AomiMark size={13} />
          Made in Aomi
        </button>
      )}
    </>
  );
}

function dayOf(time: number | null | undefined, now = new Date()) {
  if (!time) return "Pending";
  const date = new Date(time * 1000);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.ceil((start.getTime() - date.getTime()) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : formatDate(time);
}

/** What a row says moved. A deposit and its receipt token are one thing. */
function headline(tx: WalletTransaction) {
  const moves = wantedMoves(tx);
  const one =
    tx.kind === "deposit" || tx.kind === "repay"
      ? moves.filter((item) => item.direction === "out")
      : tx.kind === "withdraw" || tx.kind === "claim" || tx.kind === "borrow"
        ? moves.filter((item) => item.direction === "in")
        : [];
  return one.length ? one : moves;
}
/** Lines one row shows; the rest is a count. */
const LINES = 2;

function What({ tx }: { tx: WalletTransaction }) {
  const moves = headline(tx);
  const approvals = moves.length ? [] : (tx.approvals ?? []);
  const rest = moves.length + approvals.length - LINES;
  return (
    <span className="flex min-w-0 flex-col items-end gap-1 @[36rem]:items-start">
      {moves.slice(0, LINES).map((item, index) => (
        <MoveLine key={index} item={item} />
      ))}
      {approvals.slice(0, LINES).map((approval, index) => (
        <span
          key={index}
          className="flex min-w-0 items-center gap-1.5 whitespace-nowrap tabular-nums"
        >
          <KeyIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">
            {approvalAmount(approval)} {assetName(approval)}
          </span>
        </span>
      ))}
      {rest > 0 && <span>{plural(rest, "more asset")}</span>}
      {!moves.length && !approvals.length && <span>Nothing moved</span>}
    </span>
  );
}

function Row({
  tx,
  wallets,
  columns,
  manyWallets,
  onOpen,
}: {
  tx: WalletTransaction;
  wallets: readonly PortfolioWalletInfo[];
  columns: string;
  manyWallets: boolean;
  onOpen: () => void;
}) {
  const party = transferParty(tx);
  const time = tx.time ? formatTime(tx.time) : "";
  return (
    <button
      type="button"
      data-testid="history-row"
      aria-label={"Open " + tx.title}
      onClick={onOpen}
      className={cn(columns, ledgerTable.row)}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="text-aomi-fg flex size-7 shrink-0 items-center justify-center">
          <TransactionMark tx={tx} className="size-6" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="type-row text-aomi-fg truncate">{tx.title}</span>
          <span className="flex min-w-0 items-center gap-1">
            {tx.status === "failed" && (
              <span className="text-aomi-danger shrink-0">Failed</span>
            )}
            {tx.status === "failed" && tx.aomi && <span aria-hidden>·</span>}
            {tx.aomi ? (
              <MadeInAomi tx={tx} />
            ) : tx.status === "failed" ? null : (
              <span className="truncate">
                {party
                  ? `${party.label} ${shortAddress(party.address)}`
                  : shortAddress(tx.hash)}
              </span>
            )}
            <span className="shrink-0 tabular-nums @[36rem]:hidden">
              · {time}
            </span>
          </span>
        </span>
      </span>
      <What tx={tx} />
      <span className="hidden min-w-0 @[36rem]:flex">
        <ChainLabel chain={tx.chain} />
      </span>
      {manyWallets && (
        <span className="hidden min-w-0 @[47rem]:flex">
          <WalletLabel wallet={transactionWallet(tx, wallets)} />
        </span>
      )}
      <span className="hidden w-18 items-center justify-end gap-2 whitespace-nowrap tabular-nums @[36rem]:flex">
        {time}
        <CaretRightIcon size={14} aria-hidden className="shrink-0" />
      </span>
    </button>
  );
}

export function History({
  wallets,
  chain,
  choices,
  query,
  narrowed,
  onClear,
}: {
  /** The wallets in view. */
  wallets: PortfolioWalletInfo[];
  /** CAIP-2, or `all`. */
  chain: string;
  choices: HistoryChoices;
  query: string;
  narrowed: boolean;
  onClear: () => void;
}) {
  const portfolio = usePortfolio();
  const runtime = useOptionalAomiRuntime();
  const [opened, setOpened] = useState<WalletTransaction | null>(null);
  const addresses = wallets.flatMap((wallet) => wallet.addresses).join(",");
  const filter = useMemo<HistoryFilter>(
    () => ({
      wallets: addresses.split(",").filter(Boolean),
      chain: chain === "all" ? undefined : chain,
      kind: choices.kind === "all" ? undefined : choices.kind,
      aomi: choices.aomi,
      q: query,
    }),
    [addresses, chain, choices.kind, choices.aomi, query],
  );
  const history = useHistory(filter);
  // Days turn over while the page stays open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => setNow(new Date()), [history.rows]);
  const { rows } = history;
  const manyWallets = wallets.length > 1;
  const columns = cn(
    "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 @[36rem]:grid-cols-[1.35fr_1.15fr_0.7fr_auto]",
    manyWallets && "@[47rem]:grid-cols-[1.5fr_1.2fr_0.75fr_0.85fr_auto]",
  );
  if (!rows)
    return history.failed ? (
      <EmptyState
        icon={<WarningCircleIcon />}
        title="Couldn't read your history"
        description="Try again in a moment."
        action={<AomiButton onClick={history.retry}>Try again</AomiButton>}
      />
    ) : !filter.wallets.length ? (
      <EmptyState
        icon={<ClockCounterClockwiseIcon />}
        title="No wallets yet"
        description="Sign in or watch an address to see what it did."
      />
    ) : (
      <LoadingRows label="Reading your transactions" rows={6} flat />
    );
  const days = new Map<string, WalletTransaction[]>();
  for (const tx of rows) {
    const day = dayOf(tx.time, now);
    days.set(day, [...(days.get(day) ?? []), tx]);
  }
  const reached = history.searchedTo
    ? ` back to ${formatDate(history.searchedTo)}`
    : "";
  const failed = history.failedChains.map(tokenChainLabel);
  return (
    <section
      data-testid="portfolio-history"
      aria-busy={history.reading}
      className="@container -mt-2"
    >
      {rows.length > 0 ? (
        <>
          <div className={cn(columns, ledgerTable.head)}>
            <span>Transaction</span>
            <span>Moved</span>
            <span>Network</span>
            {manyWallets && (
              <span className="hidden @[47rem]:block">Wallet</span>
            )}
            <span className="w-18 pr-5.5 text-right">Time</span>
          </div>
          {[...days].map(([day, items]) => (
            <div key={day}>
              <h3 className="type-meta text-aomi-muted border-aomi-border-soft border-b pt-4 pb-2 font-medium">
                {day}
              </h3>
              {items.map((tx) => (
                <Row
                  key={transactionKey(tx)}
                  tx={tx}
                  wallets={wallets}
                  columns={columns}
                  manyWallets={manyWallets}
                  onOpen={() => setOpened(tx)}
                />
              ))}
            </div>
          ))}
        </>
      ) : (
        <EmptyState
          icon={<ClockCounterClockwiseIcon />}
          title={narrowed ? "No matching transactions" : "No transactions yet"}
          description={
            narrowed
              ? `Nothing${reached} matches these filters.`
              : `Nothing happened on the networks Aomi reads${reached}.`
          }
          action={
            narrowed ? (
              <AomiButton onClick={onClear}>Clear filters</AomiButton>
            ) : undefined
          }
        />
      )}
      <div className="type-meta text-aomi-muted flex flex-wrap items-center gap-x-4 gap-y-2 pt-4 empty:hidden">
        {history.more && (
          <AomiButton
            size="sm"
            busy={history.older === "reading"}
            onClick={history.showOlder}
          >
            {history.older === "failed" ? "Try again" : "Show older"}
          </AomiButton>
        )}
        {history.older === "failed" && (
          <span role="status">{"Couldn't read older transactions."}</span>
        )}
        {failed.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <WarningCircleIcon aria-hidden className="size-4 shrink-0" />
            {"Couldn't read " + failed.join(", ")}
          </span>
        )}
        {history.spam > 0 && (
          <span className="ml-auto inline-flex items-center gap-1.5">
            <EyeSlashIcon aria-hidden className="size-4 shrink-0" />
            {plural(history.spam, "spam transfer")} hidden
          </span>
        )}
      </div>
      {opened && (
        <TransactionSheet
          tx={opened}
          wallets={wallets}
          onClose={() => setOpened(null)}
          onChat={
            runtime
              ? () => {
                  setOpened(null);
                  void portfolio.openChat(opened);
                }
              : undefined
          }
        />
      )}
    </section>
  );
}
