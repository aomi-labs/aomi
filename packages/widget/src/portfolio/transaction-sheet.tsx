"use client";

import type { ReactNode } from "react";
import {
  shortAddress,
  type WalletTransaction,
  type WalletTransactionMove,
} from "@aomi-labs/client";
import { shownAmount, type PortfolioWalletInfo } from "@aomi-labs/client/trace";
import {
  ArrowSquareOutIcon,
  ChatCircleIcon,
  CheckCircleIcon,
  InfoIcon,
} from "@/icons/ui-icons";
import {
  AomiSheet,
  sheetBody,
  SheetFooter,
  SheetHeader,
} from "@/ui/aomi/aomi-sheet";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { Fact, Facts } from "@/ui/aomi/fact";
import { Disclosure } from "@/ui/aomi/fold";
import { ChainLabel, WalletLabel } from "./parts";
import {
  assetName,
  MadeInAomi,
  Moved,
  owed,
  TransactionFee,
  TransactionMark,
  TransactionStatus,
  transactionTime,
  transactionWallet,
  transferParty,
  wantedMoves,
} from "./transaction";

/** How what happened compares with what the review said before signing. A
 * swap may land a little off its quote; more than 1% is worth pointing out. */
export function reviewed(tx: WalletTransaction) {
  const said = tx.aomi?.reviewed ?? [];
  if (!said.length || tx.status !== "confirmed") return;
  const same = (value: number, other: number) =>
    Math.abs(value - other) <= Math.abs(other) * 0.01;
  const moves = wantedMoves(tx);
  const alike = (a: WalletTransactionMove, b: WalletTransactionMove) =>
    (a.token?.toLowerCase() ?? null) === (b.token?.toLowerCase() ?? null) &&
    (a.token_id ?? null) === (b.token_id ?? null) &&
    a.direction === b.direction;
  for (const item of said) {
    const actual = moves.find((move) => alike(move, item));
    const verb = item.direction === "in" ? "Received" : "Sent";
    const name = assetName(item);
    if (!actual)
      return {
        matches: false,
        text: `The review said ${shownAmount(item.amount)} ${name} would ${item.direction === "in" ? "arrive" : "leave"}`,
      };
    if (!same(Number(actual.amount), Number(item.amount)))
      return {
        matches: false,
        text: `${verb} ${shownAmount(actual.amount)} ${name}, the review said ${shownAmount(item.amount)}`,
      };
  }
  // A debt token leaving is a loan repaid, not an asset lost.
  const extra = moves.find(
    (move) =>
      move.direction === "out" &&
      !owed(move) &&
      !said.some((item) => alike(move, item)),
  );
  if (extra)
    return {
      matches: false,
      text: `Sent ${shownAmount(extra.amount)} ${assetName(extra)}, which the review did not mention`,
    };
  return { matches: true, text: "Moved as reviewed" };
}

const Address = ({ value, label }: { value: string; label: string }) => (
  <>
    <span className="type-address" title={value}>
      {shortAddress(value)}
    </span>
    <CopyButton value={value} label={label} className="-mr-1.5" />
  </>
);

/** One opened transaction. Everything in it came with its row. */
export function TransactionSheet({
  tx,
  wallets,
  onClose,
  onChat,
}: {
  tx: WalletTransaction;
  wallets: readonly PortfolioWalletInfo[];
  onClose: () => void;
  /** Opens the chat that made it, or starts one about it. */
  onChat?: () => void;
}) {
  const party = transferParty(tx);
  const review = reviewed(tx);
  const solana = tx.chain.startsWith("solana");
  const explorer = tx.url && new URL(tx.url).hostname.replace(/^www\./, "");
  const facts: [string, ReactNode][] = [];
  if (party)
    facts.push([
      party.label,
      <Address key="v" value={party.address} label="Copy address" />,
    ]);
  facts.push(
    ["Network", <ChainLabel key="v" chain={tx.chain} />],
    ["Wallet", <WalletLabel key="v" wallet={transactionWallet(tx, wallets)} />],
  );
  if (tx.fee) facts.push(["Network fee", <TransactionFee key="v" tx={tx} />]);
  if (tx.aomi) facts.push(["Made in Aomi", <MadeInAomi key="v" tx={tx} />]);

  const more: [string, ReactNode][] = [];
  if (tx.to && tx.to !== party?.address)
    more.push([
      solana ? "Program" : "Contract",
      <Address key="v" value={tx.to} label="Copy contract address" />,
    ]);
  if (tx.call)
    more.push([
      "Function",
      <span
        key="v"
        className="type-address"
        title={tx.call.function ?? tx.call.selector}
      >
        {(tx.call.function ?? tx.call.selector).split("(")[0]}
      </span>,
    ]);
  if (tx.fee?.usd)
    more.push([
      "Fee paid",
      <span key="v" className="tabular-nums">
        {tx.fee.amount} {tx.fee.symbol}
      </span>,
    ]);
  more.push(
    [
      "Wallet address",
      <Address key="v" value={tx.wallet} label="Copy wallet address" />,
    ],
    [
      "Transaction ID",
      <Address key="v" value={tx.hash} label="Copy transaction ID" />,
    ],
  );
  if (tx.block)
    more.push([
      solana ? "Slot" : "Block",
      <span key="v" className="tabular-nums">
        {tx.block.toLocaleString("en-US")}
      </span>,
    ]);
  const list = (rows: [string, ReactNode][]) => (
    <Facts dense>
      {rows.map(([label, value]) => (
        <Fact key={label} label={label}>
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
            {value}
          </span>
        </Fact>
      ))}
    </Facts>
  );
  return (
    <AomiSheet onClose={onClose}>
      <SheetHeader
        mark={<TransactionMark tx={tx} className="size-5" />}
        title={tx.title}
        description={
          <span className="flex items-center gap-1.5">
            <TransactionStatus tx={tx} />
            <span aria-hidden>·</span>
            {transactionTime(tx)}
          </span>
        }
        onClose={onClose}
      />
      <div data-testid="transaction-sheet" className={sheetBody + " gap-3!"}>
        <section>
          <Moved tx={tx} />
          {review && (
            <p className="type-meta text-aomi-muted flex items-center gap-1.5 pt-1">
              {review.matches ? (
                <CheckCircleIcon
                  aria-hidden
                  className="text-aomi-success size-4 shrink-0"
                />
              ) : (
                <InfoIcon aria-hidden className="size-4 shrink-0" />
              )}
              {review.text}
            </p>
          )}
        </section>
        <div className="border-aomi-border-soft border-t pt-1">
          {list(facts)}
          <div className="border-aomi-border-soft border-t">
            <Disclosure
              title={<span className="flex-1">Details</span>}
              className="type-meta text-aomi-muted hover:text-aomi-fg min-h-9"
            >
              {list(more)}
            </Disclosure>
          </div>
        </div>
      </div>
      <SheetFooter>
        {tx.url && (
          <a
            href={tx.url}
            target="_blank"
            rel="noreferrer"
            className={aomiButton({ size: "lg" })}
          >
            {explorer}
            <ArrowSquareOutIcon aria-hidden />
          </a>
        )}
        {onChat && (
          <AomiButton variant="primary" onClick={onChat}>
            <ChatCircleIcon aria-hidden className="size-4" />
            {tx.aomi ? "Open chat" : "Ask Aomi"}
          </AomiButton>
        )}
      </SheetFooter>
    </AomiSheet>
  );
}
