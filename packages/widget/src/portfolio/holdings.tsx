"use client";

import { formatUsd } from "@aomi-labs/client/trace";
import type { ReactNode } from "react";
import { BrandMark } from "@/account/account-management/controls";
import { cn } from "@/lib/cn";
import { formatPercent, shortAddress } from "@/lib/format";
import { Fact } from "@/ui/aomi/fact";
import { CopyButton } from "@/ui/aomi/copy-button";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { Preview, Row as CardRow, Rows } from "@/thread/reference-preview/card";
import type { PositionRow } from "./model";
import { WalletLabel } from "./parts";

type Holder = Pick<PositionRow, "wallet" | "address">;

export const WalletFact = ({ holder }: { holder: Holder }) => (
  <Fact label="Wallet">
    <WalletLabel wallet={holder.wallet} address={holder.address} mark={14} />
  </Fact>
);

export const WalletMark = ({ holder }: { holder: Holder }) => (
  <BrandMark brand={holder.wallet.brand ?? "Wallet"} size={20} box={20} />
);

export const holderName = ({ wallet, address }: Holder) =>
  wallet.name || shortAddress(address);

/** A wallet's hover card: its address to copy, and what it holds part by part. */
export function HolderCard({
  holder,
  parts,
}: {
  holder: Holder;
  parts: readonly {
    key: string;
    mark: ReactNode;
    name: string;
    amount?: string;
    usd: number | null;
  }[];
}) {
  return (
    <>
      <div className="flex items-center gap-1.5">
        <WalletMark holder={holder} />
        <span className="type-row truncate">{holderName(holder)}</span>
        <span className="text-aomi-muted ml-auto flex shrink-0 items-center">
          {holder.wallet.name && (
            <span className="type-address">{shortAddress(holder.address)}</span>
          )}
          <CopyButton
            value={holder.address}
            label="Copy wallet address"
            className="-my-1 -mr-1.5"
          />
        </span>
      </div>
      <Rows>
        {parts.map(({ key, mark, name, amount, usd }) => (
          <CardRow
            key={key}
            label={
              <span className="inline-flex items-baseline gap-1.5">
                <span className="self-center">{mark}</span>
                {name}
              </span>
            }
          >
            {amount}
            <span className="text-aomi-muted font-normal">
              {amount && " · "}
              {usd === null ? "Not priced" : formatUsd(usd)}
            </span>
          </CardRow>
        ))}
      </Rows>
    </>
  );
}

const FADE = [1, 0.5, 0.28, 0.14];

/** Shares of one whole, largest first. What they leave out stays empty. */
export function ShareBar({ shares }: { shares: readonly number[] }) {
  return (
    <div aria-hidden className="mt-2 mb-1 flex gap-[3px]">
      {shares.map(
        (share, i) =>
          share > 0 && (
            <span
              key={i}
              className="bg-aomi-accent h-2 min-w-1 rounded-full"
              style={{ flex: share, opacity: FADE[i] ?? FADE.at(-1) }}
            />
          ),
      )}
    </div>
  );
}

export type Holding = {
  key: string;
  mark: ReactNode;
  name: string;
  subtitle?: ReactNode;
  usd: number | null;
  /** Under the value, in place of its share. */
  note?: ReactNode;
  /** What hovering the row shows. */
  card?: ReactNode;
  onSelect?: () => void;
};

/** What something is made of: a bar of shares over two or more priced parts,
 * then one row each. */
export function Holdings({
  items,
  shared = true,
  label,
  returnKey,
}: {
  items: readonly Holding[];
  /** What the rows are, for a list long enough to scroll. */
  label: string;
  shared?: boolean;
  /** The row that takes focus when the person comes back to the list. */
  returnKey?: string;
}) {
  // A share of net value is misleading for incomplete or negative balances.
  const total = items.reduce<number | null>(
    (sum, { usd }) =>
      sum === null || usd === null || usd < 0 ? null : sum + usd,
    0,
  );
  const shares =
    shared && items.length > 1 && total
      ? items.map(({ usd }) => usd! / total)
      : null;
  return (
    <>
      {shares && <ShareBar shares={shares} />}
      <ScrollRows
        rows={5}
        label={label}
        bodyClassName="divide-aomi-border-soft divide-y"
      >
        {items.map(
          ({ key, mark, name, subtitle, usd, note, card, onSelect }, i) => {
            const Row = onSelect ? "button" : "div";
            const under =
              note ?? (shares ? formatPercent(shares[i]) : undefined);
            const row = (
              <Row
                key={key}
                type={onSelect ? "button" : undefined}
                data-page-focus={key === returnKey || undefined}
                onClick={onSelect}
                // Coming back to a row must not open its card over the list.
                onFocus={
                  key === returnKey ? (e) => e.stopPropagation() : undefined
                }
                className={cn(
                  "flex w-full items-center gap-3 py-2.5 text-left",
                  onSelect &&
                    "hover:text-aomi-accent-strong focus-visible:ring-aomi-ring transition-colors outline-none focus-visible:ring-2",
                )}
              >
                {mark}
                <span className="min-w-0 flex-1">
                  <span className="type-row flex items-baseline justify-between gap-3">
                    <span className="truncate">{name}</span>
                    <span className="shrink-0 tabular-nums">
                      {usd === null ? "Not priced" : formatUsd(usd)}
                    </span>
                  </span>
                  <span className="type-label text-aomi-muted flex items-baseline justify-between gap-3 tabular-nums">
                    <span className="min-w-0 break-words">{subtitle}</span>
                    {under && <span className="shrink-0">{under}</span>}
                  </span>
                </span>
              </Row>
            );
            return card ? (
              <Preview key={key} card={card} link block beside>
                {row}
              </Preview>
            ) : (
              row
            );
          },
        )}
      </ScrollRows>
    </>
  );
}
