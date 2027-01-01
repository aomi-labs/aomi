"use client";

import { useEffect, useMemo, useState } from "react";
import {
  tokenChainLabel,
  type WalletTransaction,
  type WalletTransactionMove,
} from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { formatDate, formatTime, formatUsd } from "@/lib/format";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { CaretRightIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import { DetailSection } from "./detail-sheet";
import { dayOf, headline } from "./history";
import { holderName, rowCaret, rowRing } from "./holdings";
import type { HistoryScope } from "./model";
import { ChainLabel } from "./parts";
import { usePortfolio } from "./portfolio-context";
import {
  amountOf,
  approvalAmount,
  assetName,
  gained,
  TransactionMark,
  transactionWallet,
} from "./transaction";
import { TransactionSheet } from "./transaction-sheet";
import { transactionKey, useHistory } from "./use-history";

/** Rows wanted before the list waits to be asked for older ones. */
const ENOUGH = 6;
/** Older pages read to find them. */
const TRIES = 3;

const whenOf = (tx: WalletTransaction) => {
  const day = dayOf(tx.time);
  return tx.time && /day$/.test(day) ? `${day}, ${formatTime(tx.time)}` : day;
};

/** "Deposited to Morpho" among Morpho's own rows is just "Deposited", and the
 * amount beside "Approved USDC for Morpho" names the token. */
function shortTitle({ title, app, kind, status }: WalletTransaction) {
  if (kind === "approve" && status !== "failed") return title.split(" ")[0];
  if (!app || kind === "call" || !title.endsWith(" " + app.name)) return title;
  return title
    .slice(0, -app.name.length - 1)
    .replace(/ (on|to|from|with)$/, "");
}

function Row({
  tx,
  scope,
  holder,
  onOpen,
}: {
  tx: WalletTransaction;
  scope: HistoryScope;
  /** Whose it is, where the list holds more than one wallet's. */
  holder?: string;
  onOpen: () => void;
}) {
  // A token's list says what that token did; a position's, what it took or gave.
  const { asset } = scope;
  const move: WalletTransactionMove | undefined = asset
    ? tx.moves?.find((item) => asset.is(tx.chain, item))
    : headline(tx)[0];
  const approval = move
    ? undefined
    : tx.approvals?.find((item) => !asset || asset.is(tx.chain, item));
  const sign = move?.direction === "in" ? "+" : "−";
  return (
    <button
      type="button"
      data-testid="sheet-history-row"
      aria-label={"Open " + tx.title}
      onClick={onOpen}
      className={cn(
        "group relative isolate flex w-full items-center gap-3 py-2.5 text-left",
        rowRing,
      )}
    >
      <TransactionMark tx={tx} plain={!asset} className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="type-row flex items-baseline justify-between gap-2">
          <span className="truncate">{asset ? tx.title : shortTitle(tx)}</span>
          {move ? (
            <span
              className={cn(
                "shrink-0 tabular-nums",
                gained(move) && "text-aomi-success",
              )}
            >
              {sign}
              {amountOf(move)}
              {!asset && " " + assetName(move)}
            </span>
          ) : (
            approval && (
              <span className="shrink-0 tabular-nums">
                {approvalAmount(approval)}
                {!asset && !approval.revoked && " " + assetName(approval)}
              </span>
            )
          )}
        </span>
        <span className="type-label text-aomi-muted flex items-center justify-between gap-2 tabular-nums">
          <span className="truncate">
            {tx.status === "failed" && (
              <span className="text-aomi-danger">Failed · </span>
            )}
            {whenOf(tx)}
            {holder && " · " + holder}
          </span>
          <span className="shrink-0">
            {asset ? (
              <ChainLabel chain={tx.chain} />
            ) : (
              move?.usd != null && formatUsd(Math.abs(move.usd))
            )}
          </span>
        </span>
      </span>
      <CaretRightIcon aria-hidden className={rowCaret} />
    </button>
  );
}

/** What happened to one token or position, newest first. It fills what its
 * column has left and scrolls there; a row opens its transaction on top. */
export function SheetHistory({
  scope,
  wallets,
  picked,
  sole,
  onSeeAll,
  onClose,
}: {
  scope: HistoryScope;
  /** The wallets in view. */
  wallets: readonly PortfolioWalletInfo[];
  /** The one wallet the popup shows, by id. */
  picked?: string;
  /** The one wallet that holds it, by id: rows name only others. */
  sole?: string;
  onSeeAll: () => void;
  onClose: () => void;
}) {
  const portfolio = usePortfolio();
  const runtime = useOptionalAomiRuntime();
  const [opened, setOpened] = useState<WalletTransaction | null>(null);
  const list = useScrollEdges<HTMLDivElement>(true, picked ?? "all");
  const addresses = wallets.flatMap((wallet) => wallet.addresses).join(",");
  const owned = useMemo(
    () => addresses.split(",").filter(Boolean),
    [addresses],
  );
  const history = useHistory({ ...scope.filter, wallets: owned });
  const rows = history.rows?.filter(
    (tx) =>
      (!picked || transactionWallet(tx, wallets).id === picked) &&
      (!scope.keep || scope.keep(tx)),
  );

  // One wallet's rows, or one position's among its contract's, can all be on
  // an older page.
  const [tries, setTries] = useState({ picked, count: 0 });
  const tried = tries.picked === picked ? tries.count : 0;
  const { older, showOlder } = history;
  const short = !!rows && rows.length < ENOUGH && history.more;
  const looking = short && older !== "failed" && tried < TRIES;
  useEffect(() => {
    if (!looking || older !== "idle") return;
    setTries({ picked, count: tried + 1 });
    showOlder();
    // `showOlder` is new on every render.
  }, [looking, older, tried, picked]);

  const named =
    !picked && rows?.some((tx) => transactionWallet(tx, wallets).id !== sole);
  const failed = history.failedChains.map(tokenChainLabel);
  return (
    <DetailSection
      title="History"
      side={
        !!rows?.length && (
          <button
            type="button"
            onClick={onSeeAll}
            className="type-meta text-aomi-muted hover:text-aomi-fg rounded-control relative transition-colors after:absolute after:-inset-2"
          >
            See all
          </button>
        )
      }
      className="flex min-w-0 flex-col md:min-h-52 md:flex-1 md:basis-0"
    >
      <div
        ref={list}
        data-testid="sheet-history"
        aria-busy={history.reading}
        className="aomi-scroll-hidden -mx-2 min-h-0 overflow-y-auto px-2 max-md:max-h-80 md:flex-1"
      >
        <div>
          {rows?.length ? (
            <div className="divide-aomi-border-soft divide-y">
              {rows.map((tx) => {
                const wallet = transactionWallet(tx, wallets);
                return (
                  <Row
                    key={transactionKey(tx)}
                    tx={tx}
                    scope={scope}
                    holder={
                      named
                        ? holderName({ wallet, address: tx.wallet })
                        : undefined
                    }
                    onOpen={() => setOpened(tx)}
                  />
                );
              })}
            </div>
          ) : rows && !looking && older !== "reading" ? (
            <p className="type-meta text-aomi-muted py-2">
              No transactions found
              {history.searchedTo
                ? ` back to ${formatDate(history.searchedTo)}`
                : ""}
              .
            </p>
          ) : history.failed ? (
            <p className="type-meta text-aomi-muted py-2">
              {"Couldn't read the history."}
            </p>
          ) : (
            <LoadingRows label="Reading transactions" rows={3} flat />
          )}
          <div className="type-meta text-aomi-muted flex flex-wrap items-center gap-x-3 gap-y-2 py-2 empty:hidden">
            {history.failed && (
              <AomiButton size="sm" onClick={history.retry}>
                Try again
              </AomiButton>
            )}
            {rows && history.more && !looking && (
              <AomiButton
                size="sm"
                busy={older === "reading"}
                onClick={showOlder}
              >
                {older === "failed" ? "Try again" : "Show older"}
              </AomiButton>
            )}
            {failed.length > 0 && (
              <span>{"Couldn't read " + failed.join(", ")}</span>
            )}
          </div>
        </div>
      </div>
      {opened && (
        <TransactionSheet
          tx={opened}
          wallets={wallets}
          onClose={() => setOpened(null)}
          onChat={
            runtime
              ? () => {
                  onClose();
                  void portfolio.openChat(opened);
                }
              : undefined
          }
        />
      )}
    </DetailSection>
  );
}
