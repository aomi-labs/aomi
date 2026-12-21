"use client";

import { formatChange } from "@/lib/format-change";
import { ServiceMark, serviceName, networkName } from "@/icons/service-mark";
import { MarkStack } from "@/icons/mark-stack";
import type { KeyboardEvent, ReactNode } from "react";
import {
  tokenChainLabel,
  shortAddress,
  type PortfolioPerp,
  type PortfolioLeg,
  type PortfolioToken,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import {
  ArrowsOutLineHorizontalIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  BankIcon,
  CaretDownIcon,
  CaretUpIcon,
  ChartLineUpIcon,
  ChatCircleIcon,
  HandCoinsIcon,
  HourglassMediumIcon,
  LockSimpleIcon,
  ReceiptIcon,
  StackIcon,
  TicketIcon,
  VaultIcon,
  WavesIcon,
  TrayArrowDownIcon,
  TrayArrowUpIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { traceIcon } from "@/thread/trace-icons";
import { BrandMark } from "@/account/account-management/controls";
import { aomiButton } from "@/ui/aomi/button";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { positionMark } from "@/composer/capability-composer/positions";
import {
  changeTone,
  detailAmount,
  formatAmount,
  kindLabel,
  activeLeg,
  legLabel,
  legSymbol,
  perpMarket,
  serviceKey,
  type ChainValue,
  positionState,
  positionTitle,
  positionTotals,
  type PositionBreakdown,
  type PositionGroup,
  type PositionRow,
  type TokenGroup,
  type TokenRow,
  type Tone,
} from "./model";
import {
  formatUsd,
  packageName,
  plural,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";

/** One Phosphor icon per kind. */
const KIND_ICONS: Record<string, IconComponent> = {
  receipt: ReceiptIcon,
  vault: VaultIcon,
  "pool-share": WavesIcon,
  concentrated: ArrowsOutLineHorizontalIcon,
  lending: BankIcon,
  staked: LockSimpleIcon,
  claim: HourglassMediumIcon,
  perp: ChartLineUpIcon,
  contingent: TicketIcon,
};

export function KindIcon({
  kind,
  className,
}: {
  kind: string;
  className?: string;
}) {
  const Icon = KIND_ICONS[kind] ?? StackIcon;
  return <Icon aria-hidden className={className} />;
}

export const toneText: Record<Tone, string> = {
  neutral: "text-aomi-muted",
  success: "text-aomi-success",
  warning: "text-aomi-warning-ink",
  danger: "text-aomi-danger",
};

/** A token's mark: its icon key, else the generic disc with its symbol. */
export function TokenMark({
  icon,
  symbol,
  className,
}: {
  icon?: string | null;
  symbol?: string | null;
  className?: string;
}) {
  const Mark = traceIcon(icon ?? "token:generic", undefined, {
    symbol: symbol ?? undefined,
  });
  return <Mark aria-hidden className={className} />;
}

/** A leg's token mark: the API's icon, else the generic disc. */
export function LegMark({
  leg,
  className,
}: {
  leg: PortfolioLeg;
  className?: string;
}) {
  return (
    <TokenMark icon={leg.icon} symbol={leg.symbol} className={className} />
  );
}

export function PositionMarkIcon({
  row,
  className,
}: {
  row: PositionRow;
  className?: string;
}) {
  const Mark = positionMark(row.position);
  const market = perpMarket(row.position);
  if (!row.position.location && market?.leg && row.position.perp)
    return <LegMark leg={market.leg} className={className} />;
  return <Mark aria-hidden className={className} />;
}

export function PositionHeading({
  position,
  names,
}: Pick<PositionRow, "position"> & { names: ReadonlyMap<string, string> }) {
  const market = perpMarket(position);
  if (!market || !position.perp) return positionTitle(position, names);
  const long = market.side === "long";
  const Arrow = long ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {market.symbol}
      <span
        className={cn(
          "type-label inline-flex shrink-0 items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 font-medium",
          long
            ? "bg-aomi-success-tint text-aomi-success"
            : "bg-aomi-danger-tint text-aomi-danger",
        )}
      >
        <Arrow aria-hidden className="size-3.5" />
        {long ? "Long" : "Short"}
        {market.leverage != null && <span>{market.leverage}×</span>}
      </span>
    </span>
  );
}

export function PerpPnl({
  quote,
  detailed = false,
}: {
  quote: PortfolioPerp;
  detailed?: boolean;
}) {
  const pnl =
    quote.unrealized_pnl_usd ??
    (quote.equity_usd != null ? quote.equity_usd - quote.collateral_usd : null);
  if (pnl === null) return null;
  return (
    <span
      className={cn(
        "flex flex-wrap items-baseline justify-end gap-x-1 tabular-nums",
        toneText[changeTone(pnl)],
      )}
    >
      <span className={detailed ? "type-section-page" : undefined}>
        {pnl >= 0.005 && "+"}
        {formatUsd(pnl)}
      </span>
      {detailed && quote.collateral_usd > 0 && (
        <span>({formatChange((100 * pnl) / quote.collateral_usd)})</span>
      )}
      {!detailed && <span>P&amp;L</span>}
    </span>
  );
}

export function networkIcon(network: string) {
  return traceIcon("chain:" + network);
}

export const placeMark = ({
  location,
  chain,
}: Pick<ChainValue, "location" | "chain">) =>
  location ? (
    <ServiceMark location={location} className="size-4" />
  ) : (
    chainMark(chain)
  );

export const placeName = ({
  location,
  chain,
}: Pick<ChainValue, "location" | "chain">) =>
  location ? serviceName(location) : tokenChainLabel(chain);

export function ChainLabel({ chain }: { chain: string }) {
  const Mark = networkIcon(chain);
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Mark aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{tokenChainLabel(chain)}</span>
    </span>
  );
}

/**
 * A wallet, shown once: its brand mark and name; a watched address (no name)
 * the plain wallet glyph and the address. `address` adds the short address,
 * muted, after a name (sheets); cards and tiles leave it out.
 */
export function WalletLabel({
  wallet,
  address,
  mark = 12,
  className,
}: {
  wallet: PortfolioWalletInfo;
  address?: string;
  mark?: number;
  className?: string;
}) {
  const shown = address ?? wallet.addresses[0] ?? "";
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <BrandMark brand={wallet.brand ?? "Wallet"} size={mark} box={mark + 2} />
      {wallet.name ? (
        <>
          <span className={cn("truncate", className)}>{wallet.name}</span>
          {address ? (
            <span className="text-aomi-muted type-address shrink-0">
              {shortAddress(address)}
            </span>
          ) : null}
        </>
      ) : (
        <span className="type-address truncate">{shortAddress(shown)}</span>
      )}
    </span>
  );
}

export const chainMark = (chain: string) => {
  const Mark = networkIcon(chain);
  return <Mark aria-hidden className="size-3" />;
};

export function GroupMark({
  group,
  className,
}: {
  group: TokenGroup;
  className: string;
}) {
  const { serviceRows, rows, icon, symbol } = group;
  const location = serviceRows[0]?.location;
  if (
    location &&
    !rows.length &&
    serviceRows.every((row) => row.location.package === location.package)
  )
    return (
      <ServiceMark
        location={location}
        icon={icon}
        symbol={symbol}
        className={className}
      />
    );
  return <TokenMark icon={icon} symbol={symbol} className={className} />;
}

// Balances on other networks are grouped separately from live tokens.
// Keep the network visible even when the group spans several services.
function groupNetwork(group: TokenGroup) {
  const network = group.serviceRows[0]?.location.network;
  return network && network !== "mainnet" ? networkName(network) : undefined;
}

export function tokenTitle(group: TokenGroup) {
  const network = groupNetwork(group);
  return network ? group.symbol + " · " + network : group.symbol;
}

export function GroupChains({ group }: { group: TokenGroup }) {
  const network = groupNetwork(group);
  const services = new Map(
    group.serviceRows.map(({ location }) => [serviceKey(location), location]),
  );
  const [only] = group.chains;
  const count = group.chains.length + services.size;
  if (count === 1 && only) return <ChainLabel chain={only.chain} />;
  if (count === 1 && group.serviceRows[0])
    return (
      <span className="truncate">
        {serviceName(group.serviceRows[0].location)}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <MarkStack
        marks={[
          ...group.chains.map((held) => chainMark(held.chain)),
          ...[...services].map(([key, location]) => (
            <ServiceMark key={key} location={location} className="size-3" />
          )),
        ]}
      />
      {plural(count, services.size ? "place" : "chain")}
      {network && " · " + network}
    </span>
  );
}

export function GroupWallets({ group }: { group: TokenGroup | PositionGroup }) {
  const [only] = group.wallets;
  if (group.wallets.length === 1 && only)
    return <WalletLabel wallet={only.wallet} />;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <MarkStack
        marks={group.wallets.map((held) => (
          <BrandMark
            key={held.wallet.id}
            brand={held.wallet.brand ?? "Wallet"}
            size={12}
            box={12}
          />
        ))}
      />
      {plural(group.wallets.length, "wallet")}
    </span>
  );
}

/**
 * "[marks] Show 64 more · $2,437.66 ⌄" under a section, centred, with no
 * box: the marks are the first hidden items' own. Opened, "Show fewer ⌃".
 */
export function ShowMoreButton({
  open,
  count,
  usd,
  marks,
  onToggle,
}: {
  open: boolean;
  count: number;
  usd: number | null;
  marks: ReactNode[];
  onToggle: () => void;
}) {
  return (
    <div className="flex justify-center">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="text-aomi-muted hover:bg-aomi-hover hover:text-aomi-fg rounded-control type-meta flex h-8 items-center gap-1.5 px-2.5 whitespace-nowrap transition-colors"
      >
        {open ? (
          <>
            <span className="text-aomi-fg font-medium">Show fewer</span>
            <CaretUpIcon aria-hidden className="size-3 shrink-0" />
          </>
        ) : (
          <>
            {marks.length ? (
              <MarkStack
                marks={marks.slice(0, 3).map((mark, index) => (
                  <span
                    className="inline-flex size-[18px] shrink-0"
                    key={index}
                  >
                    {mark}
                  </span>
                ))}
              />
            ) : null}
            <span className="text-aomi-fg font-medium">Show {count} more</span>
            {usd !== null && (
              <>
                <span aria-hidden>·</span>
                <span className="tabular-nums">{formatUsd(usd)}</span>
              </>
            )}
            <CaretDownIcon aria-hidden className="size-3 shrink-0" />
          </>
        )}
      </button>
    </div>
  );
}

/** "−1.02%" in its tone; nothing without a 24 h change. */
export function Change({ percent }: { percent?: number | null }) {
  if (percent == null) return null;
  return (
    <span className={cn("tabular-nums", toneText[changeTone(percent)])}>
      {formatChange(percent)}
    </span>
  );
}

/** "55.88 WETH"; without decimals the amount is unknown. */
export const groupAmount = (group: TokenGroup) =>
  group.amount === null
    ? "Amount unknown"
    : `${group.serviceRows.length ? detailAmount(group.amount) : formatAmount(group.amount)} ${group.symbol}`;

/** Muted marks in one line, separated by a middle dot. */
export function MetaLine({
  children,
  className,
}: {
  children: ReactNode[];
  className?: string;
}) {
  const parts = children.filter(Boolean);
  return (
    <span
      className={cn(
        "text-aomi-muted type-meta flex min-w-0 items-center gap-1.5 whitespace-nowrap",
        className,
      )}
    >
      {parts.map((part, index) => (
        <span key={index} className="flex min-w-0 items-center gap-1.5">
          {index > 0 ? <span aria-hidden>·</span> : null}
          {part}
        </span>
      ))}
    </span>
  );
}

/** The quiet "Ask" on every row and tile: opens a new chat with the
 * position tagged. */
export function AskButton({
  label,
  onAsk,
}: {
  label: string;
  onAsk: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Ask about ${label}`}
      title="Ask"
      onClick={(event) => {
        event.stopPropagation();
        onAsk();
      }}
      className={cn(
        aomiButton({ variant: "ghost", size: "icon-sm" }),
        "text-aomi-muted hover:text-aomi-fg -my-1 -mr-1.5",
      )}
    >
      <ChatCircleIcon className="size-4" />
    </button>
  );
}

const tileClass =
  "border-aomi-border bg-aomi-raised hover:border-aomi-muted-soft focus-visible:ring-aomi-ring rounded-card min-w-0 cursor-pointer border text-left outline-none transition-colors focus-visible:ring-2";

const summaryIcons = {
  "in pools": WavesIcon,
  deposited: TrayArrowDownIcon,
  borrowed: TrayArrowUpIcon,
  staked: LockSimpleIcon,
  claimable: HandCoinsIcon,
  pending: HourglassMediumIcon,
  "in perps": ChartLineUpIcon,
  "in outcomes": TicketIcon,
};

export function PortfolioSummary({ totals }: { totals: PositionBreakdown }) {
  const items = [...totals]
    .filter(([, total]) => total.usd > 1)
    .sort((a, b) => b[1].usd - a[1].usd);
  if (!items.length) return null;
  return (
    <div className="@container">
      <div
        className={cn(
          "type-meta grid w-fit max-w-full grid-cols-[auto_auto] gap-x-4 gap-y-1.5",
          items.length !== 4 && "@[30rem]:grid-cols-[auto_auto_auto]",
        )}
      >
        {items.map(([label, { usd, partial }]) => {
          const Icon = summaryIcons[label];
          return (
            <span
              key={label}
              className="text-aomi-muted flex flex-col items-start gap-x-1 @[21rem]:flex-row @[21rem]:flex-wrap @[21rem]:items-center"
              title={partial ? "Only priced amounts are included" : undefined}
            >
              <span className="inline-flex items-center gap-1">
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="text-aomi-fg tabular-nums">
                  {formatUsd(usd)}
                </span>
              </span>
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function PositionSummary({ rows }: { rows: PositionRow[] }) {
  const totals = positionTotals(rows);
  const items = [
    ["supplied", TrayArrowDownIcon],
    ["borrowed", TrayArrowUpIcon],
    ["claimable", HandCoinsIcon],
  ] as const;
  const visible = items.filter(([role]) => totals[role] !== 0);
  if (!visible.length) return null;
  return (
    <div className="type-meta flex flex-wrap items-center gap-x-4 gap-y-1">
      {visible.map(([role, Icon]) => {
        const usd = totals[role];
        return (
          <span
            key={role}
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap",
              visible.length === 3 &&
                "max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:gap-y-0.5",
            )}
          >
            <Icon aria-hidden className="text-aomi-muted size-3.5 shrink-0" />
            <span className="text-aomi-fg col-span-2 row-start-1 tabular-nums">
              {usd === null
                ? "Not priced"
                : usd > 0 && usd < 0.01
                  ? "<$0.01"
                  : formatUsd(usd)}
            </span>
            <span className="text-aomi-muted">{role}</span>
          </span>
        );
      })}
    </div>
  );
}

function PositionBalances({ group }: { group: PositionGroup }) {
  const { position } = group.wallets[0];
  const market = perpMarket(position);
  if (market && position.perp) {
    return (
      <div className="border-aomi-border-soft type-meta col-span-2 flex min-w-0 items-center justify-between gap-1 border-t pt-3 tabular-nums @[40rem]:col-span-1 @[40rem]:col-start-2 @[40rem]:row-start-1 @[40rem]:flex-col @[40rem]:items-start @[40rem]:border-0 @[40rem]:pt-0">
        <span className="type-row truncate">
          {market.amount == null
            ? "Size unavailable"
            : `${detailAmount(market.amount)} ${market.symbol}`}
        </span>
        <span className="text-aomi-muted">
          {formatUsd(position.perp.size_usd)} size
        </span>
      </div>
    );
  }
  const active = group.legs.filter((leg) => activeLeg(position, leg));
  const fees = active.filter((leg) => leg.role === "fees");
  const legs = active.filter((leg) => leg.role !== "fees");
  if (position.kind === "lending") legs.sort((a, b) => b.sign - a.sign);
  // A supply list can be long. Keep a liability in the preview when present.
  const limit = fees.length ? 2 : 3;
  const shown = legs.slice(0, limit);
  const debt = legs.find((leg) => leg.sign < 0);
  if (debt && !shown.includes(debt)) shown[limit - 1] = debt;
  if (!active.length) return null;
  return (
    <ul className="border-aomi-border-soft type-meta col-span-2 flex min-w-0 flex-col gap-1.5 border-t pt-3 @[40rem]:col-span-1 @[40rem]:col-start-2 @[40rem]:row-start-1 @[40rem]:border-0 @[40rem]:pt-0">
      {shown.concat(fees).map((leg, index) => {
        const Icon =
          leg.sign < 0
            ? TrayArrowUpIcon
            : leg.role === "claimable" ||
                leg.role === "reward" ||
                leg.role === "fees"
              ? HandCoinsIcon
              : TrayArrowDownIcon;
        return (
          <li
            key={index}
            className="flex items-center justify-between gap-2 @[40rem]:justify-start"
          >
            <span className="text-aomi-muted inline-flex min-w-0 items-center gap-1.5 @[40rem]:w-24">
              <Icon aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">
                {legLabel(position.kind, leg, false)}
              </span>
            </span>
            <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
              <LegMark leg={leg} className="size-4 shrink-0" />
              <span className="truncate">
                {leg.amount === null
                  ? legSymbol(leg)
                  : formatAmount(leg.amount) + " " + legSymbol(leg)}
              </span>
            </span>
          </li>
        );
      })}
      {legs.length > shown.length && (
        <li className="text-aomi-muted">+{legs.length - shown.length} more</li>
      )}
    </ul>
  );
}

export function PositionDescription({
  position,
  names,
}: Pick<PositionRow, "position"> & { names: ReadonlyMap<string, string> }) {
  const protocol = packageName(position.package, names);
  if (position.location) return <span>{serviceName(position.location)}</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
      {!positionTitle(position, names).startsWith(protocol) && (
        <span>{protocol} ·</span>
      )}
      {position.chain && <ChainLabel chain={position.chain} />}
      {position.kind !== "perp" && (
        <span className="inline-flex items-center gap-1">
          · <KindIcon kind={position.kind} className="size-3.5 shrink-0" />
          {kindLabel(position.kind)}
        </span>
      )}
    </span>
  );
}

export function PositionTile({
  group,
  names,
  manyWallets = true,
  onOpen,
  onAsk,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  manyWallets?: boolean;
  onOpen: () => void;
  onAsk: () => void;
}) {
  const row = group.wallets[0];
  const { position } = row;
  const title = positionTitle(position, names);
  const exposure = position.location ? position.perp : null;
  const state =
    group.wallets.length > 1 ||
    (position.usd !== null &&
      ((position.kind === "lending" && position.health?.debt === false) ||
        (position.kind === "claim" && position.legs.length === 1)))
      ? null
      : positionState(position);
  return (
    <div
      className={cn(
        tileClass,
        "focus-within:ring-aomi-ring relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 px-3 py-3.5 focus-within:ring-2 @[40rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(8rem,auto)] @[40rem]:gap-x-5 @[40rem]:px-5 @[40rem]:py-4 @[52rem]:pr-12",
      )}
    >
      <div className="flex min-w-0 items-center gap-2 @[24rem]:gap-2.5">
        <PositionMarkIcon row={row} className="size-7 shrink-0" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="type-row line-clamp-2 break-words">
            <PositionHeading position={position} names={names} />
          </span>
          <div className="text-aomi-muted type-meta">
            <PositionDescription position={position} names={names} />
          </div>
          {manyWallets && (
            <div className="text-aomi-muted type-meta flex min-w-0">
              <GroupWallets group={group} />
            </div>
          )}
        </div>
      </div>
      <div className="col-end-[-1] row-start-1 flex flex-col items-end gap-0.5 text-right">
        {position.perp && (
          <span className="text-aomi-muted type-label">
            {exposure ? "Margin used" : "Equity"}
          </span>
        )}
        <span className="type-section tabular-nums">
          {exposure
            ? formatUsd(exposure.collateral_usd)
            : group.usd === null
              ? "Not priced"
              : formatUsd(group.usd)}
        </span>
        {position.perp ? (
          <span className="type-meta">
            <PerpPnl quote={position.perp} />
          </span>
        ) : (
          state && (
            <span className={cn("type-meta max-w-36", toneText[state.tone])}>
              {state.text}
            </span>
          )
        )}
      </div>
      <PositionBalances group={group} />
      <button
        type="button"
        aria-label={"Open " + title}
        onClick={onOpen}
        className="rounded-card absolute inset-0 outline-none"
      />
      <div className="absolute hidden @[52rem]:top-1/2 @[52rem]:right-4 @[52rem]:block @[52rem]:-translate-y-1/2">
        <AskButton label={title} onAsk={onAsk} />
      </div>
    </div>
  );
}

/** One asset across chains and wallets as a tile; it opens the asset's
 * sheet. `manyWallets`: more than one wallet is in view, so the tile says
 * which hold it. */
export function TokenTile({
  group,
  manyWallets,
  onOpen,
}: {
  group: TokenGroup;
  manyWallets: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={"Open " + tokenTitle(group)}
      onClick={onOpen}
      className={cn(
        tileClass,
        "flex flex-col gap-1.5 px-3 py-2.5 @[34rem]:gap-3 @[34rem]:px-4 @[34rem]:py-3",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <GroupMark group={group} className="size-7 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="type-row truncate">{group.symbol}</div>
          <div className="text-aomi-muted type-meta truncate tabular-nums">
            {groupAmount(group)}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span className="type-row tabular-nums">
            {group.serviceRows.length
              ? null
              : group.usd === null
                ? "Not priced"
                : formatUsd(group.usd)}
          </span>
          <span className="type-meta">
            {group.usd === null ? null : (
              <Change percent={group.price?.change_24h} />
            )}
          </span>
        </div>
      </div>
      <div className="border-aomi-border-soft text-aomi-muted type-meta flex min-w-0 items-center justify-between gap-2 @[34rem]:border-t @[34rem]:pt-2.5">
        <GroupChains group={group} />
        {manyWallets ? <GroupWallets group={group} /> : null}
      </div>
    </button>
  );
}

/** A token as a list row in the hidden lists. */
export function TokenLine({
  row,
  leading,
  title,
  value,
  amount,
  className,
}: {
  row: TokenRow;
  leading?: ReactNode;
  title?: ReactNode;
  value?: ReactNode;
  amount?: ReactNode;
  className?: string;
}) {
  const { token } = row;
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 [padding:var(--aomi-row-padding)]",
        className,
      )}
    >
      {leading ?? (
        <TokenMark
          icon={token.icon}
          symbol={token.symbol}
          className="size-7 shrink-0"
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="type-row truncate">{title ?? token.symbol ?? "?"}</div>
        <MetaLine>
          {[
            <ChainLabel key="chain" chain={token.chain} />,
            <WalletLabel
              key="wallet"
              wallet={row.wallet}
              address={row.address}
            />,
          ]}
        </MetaLine>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <span className="type-row tabular-nums">
          {value ??
            (token.usd === null ? "USD unavailable" : formatUsd(token.usd))}
        </span>
        <span className="text-aomi-muted type-meta tabular-nums">
          {amount ?? tokenAmount(token)}
        </span>
      </div>
    </div>
  );
}

/** "17,500 AICC"; without decimals the amount is unknown, never a guess. */
export function tokenAmount(token: PortfolioToken): string {
  const symbol = token.symbol ? ` ${token.symbol}` : "";
  if (token.amount !== null) return `${formatAmount(token.amount)}${symbol}`;
  return "Amount unknown";
}

/** A skeleton row while a chain is read. */
export function SkeletonRow() {
  return (
    <div
      aria-hidden
      className="flex items-center gap-3 [padding:var(--aomi-row-padding)]"
    >
      <span className="bg-aomi-surface-2 size-7 shrink-0 animate-pulse rounded-full" />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <LoadingLine className="w-40" />
        <LoadingLine className="w-24" />
      </span>
      <span className="flex flex-col items-end gap-1.5">
        <LoadingLine className="w-16" />
        <LoadingLine className="w-10" />
      </span>
    </div>
  );
}
