"use client";

import { formatUsd } from "@aomi-labs/client/trace";
import { shortAddress, tokenChainLabel } from "@aomi-labs/client";
import type { ReactNode } from "react";
import { CaretRightIcon } from "@/icons/ui-icons";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { traceIcon } from "@/thread/trace-icons";
import { Fact } from "@/ui/aomi/fact";
import { BackToHoldings, useTwoColumns } from "./detail-sheet";
import {
  detailAmount,
  serviceKey,
  type ServiceRow,
  positionState,
  type PositionGroup,
  type PositionRow,
  type TokenGroup,
} from "./model";
import { GroupWallets, WalletLabel } from "./parts";
import { formatAmount, formatPercent } from "@/lib/format";
import { toneText } from "@/ui/aomi/status-pill";

type Holder = Pick<PositionRow, "wallet" | "address">;

export function WalletFact({
  holder,
  onBack,
  label = "Wallet",
}: {
  holder: Holder;
  onBack?: () => void;
  label?: string;
}) {
  const identity = (
    <WalletLabel wallet={holder.wallet} address={holder.address} mark={14} />
  );
  return (
    <Fact label={label}>
      {onBack ? (
        <BackToHoldings onBack={onBack}>{identity}</BackToHoldings>
      ) : (
        identity
      )}
    </Fact>
  );
}

type Slice = {
  key: string;
  name: ReactNode;
  subtitle?: ReactNode;
  usd: number | null;
  value?: ReactNode;
  select?: () => void;
};

export function Distribution({
  heading,
  items,
  returnKey,
}: {
  heading: ReactNode;
  items: Slice[];
  returnKey?: string;
}) {
  // A share of net value is misleading for incomplete or negative balances.
  const total = items.reduce<number | null>(
    (sum, { usd }) =>
      sum === null || usd === null || usd < 0 ? null : sum + usd,
    0,
  );
  return (
    <section aria-label="Holdings" className="pt-2">
      {heading}
      {total !== null && total > 0 && (
        <div aria-hidden className="mt-1 mb-2 flex gap-[3px]">
          {items.map(
            ({ key, usd }, i) =>
              usd !== null &&
              usd > 0 && (
                <span
                  key={key}
                  className="bg-aomi-accent h-2 min-w-1 rounded-full"
                  style={{
                    flex: usd / total,
                    opacity: Math.max(0.16, 1 / (i + 1)),
                  }}
                />
              ),
          )}
        </div>
      )}
      <div className="divide-aomi-border-soft divide-y">
        {items.map(({ key, name, subtitle, usd, value, select }) => {
          const percentage =
            total && usd !== null ? formatPercent(usd / total) : null;
          if (!select && !subtitle && !value)
            return (
              <div
                key={key}
                className="type-row flex items-center justify-between py-2"
              >
                {name}
                <span className="type-meta text-aomi-muted tabular-nums">
                  {percentage}
                </span>
              </div>
            );
          const Row = select ? "button" : "div";
          return (
            <Row
              key={key}
              type={select ? "button" : undefined}
              data-page-focus={key === returnKey || undefined}
              onClick={select}
              className="type-row group flex w-full items-center gap-2.5 py-3 text-left"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {name}
                {subtitle && (
                  <span className="type-label text-aomi-muted pl-6.5 break-words tabular-nums">
                    {subtitle}
                  </span>
                )}
              </span>
              <span className="flex flex-col items-end gap-0.5 tabular-nums">
                {value ?? (usd === null ? "Not priced" : formatUsd(usd))}
                {percentage && (
                  <span className="type-label text-aomi-muted">
                    {percentage}
                  </span>
                )}
              </span>
              {select && (
                <CaretRightIcon
                  aria-hidden
                  className="text-aomi-muted group-hover:text-aomi-fg size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              )}
            </Row>
          );
        })}
      </div>
    </section>
  );
}

export function WalletDistribution({
  group,
  onSelect,
  returnKey,
}: {
  group: PositionGroup | TokenGroup;
  onSelect: (key: string, walletId: string) => void;
  returnKey?: string;
}) {
  // A column is too narrow for a name, its address and a value on one line.
  const wide = useTwoColumns();
  return (
    <Distribution
      heading={
        <Fact label="By wallet">
          <GroupWallets group={group} />
        </Fact>
      }
      returnKey={returnKey}
      items={group.wallets.map((held) => {
        const { wallet, address } = held;
        const key = "position" in held ? held.position.key : wallet.id;
        const state = "position" in held && positionState(held.position);
        const description =
          "amount" in held && "symbol" in group
            ? held.amount === null
              ? "Amount unknown"
              : `${formatAmount(held.amount)} ${group.symbol}`
            : state && (
                <span className={toneText[state.tone]}>{state.text}</span>
              );
        return {
          key,
          name: (
            <span className="flex min-w-0 [&>span]:gap-2">
              <WalletLabel
                wallet={wallet}
                address={wide && wallet.name ? undefined : address}
                mark={16}
              />
            </span>
          ),
          usd: "position" in held ? held.position.usd : held.usd,
          subtitle:
            wide && wallet.name ? (
              <>
                {description && <>{description} · </>}
                <span className="type-address whitespace-nowrap">
                  {shortAddress(address)}
                </span>
              </>
            ) : (
              description
            ),
          value:
            "serviceRows" in group && group.serviceRows.length ? "" : undefined,
          select: () => onSelect(key, wallet.id),
        };
      })}
    />
  );
}

export function ChainDistribution({
  holder,
  onBack,
  chains,
  services = [],
  onAccount,
}: {
  holder: Holder;
  onBack?: () => void;
  chains: { chain: string; usd: number | null; subtitle?: string }[];
  services?: ServiceRow[];
  onAccount?: (row: ServiceRow) => void;
}) {
  return (
    <Distribution
      heading={<WalletFact holder={holder} onBack={onBack} label="Held on" />}
      items={[
        ...chains.map(({ chain, usd, subtitle }) => {
          const Mark = traceIcon(`chain:${chain}`);
          return {
            key: chain,
            name: (
              <span className="flex min-w-0 items-center gap-2.5">
                <Mark aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{tokenChainLabel(chain)}</span>
              </span>
            ),
            usd,
            subtitle,
          };
        }),
        ...services.map((row) => {
          const { location, account, address, token, available } = row;
          return {
            select: onAccount ? () => onAccount(row) : undefined,
            key: [serviceKey(location), address, account.id].join("/"),
            name: (
              <span className="flex min-w-0 items-center gap-2.5">
                <ServiceMark location={location} className="size-4 shrink-0" />
                <span className="truncate">{serviceName(location)}</span>
              </span>
            ),
            subtitle:
              available === null
                ? account.label
                : `${detailAmount(Number(available))} available`,
            usd: null,
            value:
              token.amount == null
                ? "Amount unknown"
                : `${detailAmount(token.amount)} ${token.symbol}`,
          };
        }),
      ]}
    />
  );
}
