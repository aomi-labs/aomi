"use client";

import { formatUsd } from "@aomi-labs/client/trace";
import type { ReactNode } from "react";
import { BrandMark } from "@/account/account-management/controls";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { formatPercent, shortAddress } from "@/lib/format";
import { Fact } from "@/ui/aomi/fact";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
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

const FADE = [1, 0.5, 0.28, 0.14];

/** Shares of one whole, largest first. What they leave out stays empty. */
export function ShareBar({ shares }: { shares: readonly number[] }) {
  return (
    <div aria-hidden className="aui-draw mt-2 mb-1 flex gap-[3px]">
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
  onSelect?: () => void;
};

/** What something is made of: a bar of shares over two or more priced parts,
 * then one row each. */
export function Holdings({
  items,
  shared = true,
  label,
  picked,
}: {
  items: readonly Holding[];
  /** What the rows are, for a list long enough to scroll. */
  label: string;
  shared?: boolean;
  /** The row the popup shows now. */
  picked?: string;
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
        className="-mx-2 px-2"
        bodyClassName="divide-aomi-border-soft divide-y"
      >
        {items.map(({ key, mark, name, subtitle, usd, note, onSelect }, i) => {
          const Row = onSelect ? "button" : "div";
          const under = note ?? (shares ? formatPercent(shares[i]) : undefined);
          return (
            <Row
              key={key}
              type={onSelect ? "button" : undefined}
              data-picked={key === picked || undefined}
              aria-pressed={onSelect && key === picked}
              onClick={onSelect}
              className={cn(
                "group relative isolate flex w-full items-center gap-3 py-2.5 text-left",
                onSelect &&
                  "before:rounded-control hover:before:bg-aomi-hover data-picked:before:bg-aomi-hover focus-visible:before:ring-aomi-ring outline-none before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:transition-colors focus-visible:before:ring-2",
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
              {onSelect && (
                <CaretRightIcon
                  aria-hidden
                  className="text-aomi-muted group-hover:text-aomi-fg -mr-1 -ml-1 size-3.5 shrink-0 transition-colors"
                />
              )}
            </Row>
          );
        })}
      </ScrollRows>
    </>
  );
}
