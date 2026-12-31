"use client";

import { formatChange, formatAmount } from "@/lib/format";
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
  kindLabel,
  activeLeg,
  legLabel,
  legSymbol,
  listedLegs,
  onTestnet,
  perpLeverage,
  perpPnl,
  perpSize,
  groupState,
  positionTitle,
  signedUsd,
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
import { FoldCaret } from "@/ui/aomi/fold";
import { toneText } from "@/ui/aomi/status-pill";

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
  const { perp, icon } = row.position;
  if (perp)
    return <TokenMark icon={icon} symbol={perp.market} className={className} />;
  const Mark = positionMark(row.position);
  return <Mark aria-hidden className={className} />;
}

export function PositionHeading({
  position,
  names,
}: Pick<PositionRow, "position"> & { names: ReadonlyMap<string, string> }) {
  const { perp } = position;
  if (!perp) return positionTitle(position, names);
  const long = perp.side === "long";
  const leverage = perpLeverage(perp);
  const Arrow = long ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {perp.market ?? positionTitle(position, names)}
      <span
        className={cn(
          // A popup sets its title in serif; the badge is the same everywhere.
          "type-label inline-flex shrink-0 items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 font-sans font-medium tracking-normal",
          long
            ? "bg-aomi-success-tint text-aomi-success"
            : "bg-aomi-danger-tint text-aomi-danger",
        )}
      >
        <Arrow aria-hidden className="size-3.5" />
        {long ? "Long" : "Short"}
        {leverage !== null && <span>{leverage}×</span>}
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
  const { collateral_usd: collateral } = quote;
  const pnl = perpPnl(quote);
  if (pnl === null) return null;
  return (
    <span
      className={cn(
        "flex flex-wrap items-baseline justify-end gap-x-1 tabular-nums",
        toneText[changeTone(pnl)],
      )}
    >
      <span className={detailed ? "type-section-page" : undefined}>
        {signedUsd(pnl)}
      </span>
      {detailed && collateral !== null && collateral > 0 && (
        <span>({formatChange((100 * pnl) / collateral)})</span>
      )}
      {!detailed && <span>P&amp;L</span>}
    </span>
  );
}

export function ChainLabel({ chain }: { chain: string }) {
  const Mark = traceIcon("chain:" + chain);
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
  const Mark = traceIcon("chain:" + chain);
  return <Mark aria-hidden className="size-3" />;
};

/** The networks as logos alone, named to a screen reader. */
export function ChainMarks({ chains }: { chains: readonly string[] }) {
  const names = chains.map(tokenChainLabel).join(", ");
  return (
    <span role="img" aria-label={names} className="inline-flex">
      <MarkStack marks={chains.map(chainMark)} limit={5} />
    </span>
  );
}

export function GroupChains({ group }: { group: TokenGroup }) {
  const [only] = group.chains;
  if (group.chains.length === 1 && only)
    return <ChainLabel chain={only.chain} />;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <MarkStack marks={group.chains.map((held) => chainMark(held.chain))} />
      {plural(group.chains.length, "chain")}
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
          </>
        )}
        <FoldCaret open={open} className="size-3 text-current" />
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
    : `${formatAmount(group.amount)} ${group.symbol}`;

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

const tileBox = "border-aomi-border bg-aomi-raised rounded-card min-w-0 border";
const tileClass = cn(
  tileBox,
  "hover:border-aomi-muted-soft focus-visible:ring-aomi-ring cursor-pointer text-left outline-none transition-colors focus-visible:ring-2",
);
const positionTileLayout =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 px-3 py-3.5 @[40rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(8rem,auto)] @[40rem]:gap-x-5 @[40rem]:px-5 @[40rem]:py-4 @[52rem]:pr-12";
const positionBalancesLayout =
  "border-aomi-border-soft type-meta col-span-2 flex min-w-0 flex-col gap-1.5 border-t pt-3 @[40rem]:col-span-1 @[40rem]:col-start-2 @[40rem]:row-start-1 @[40rem]:border-0 @[40rem]:pt-0";
const tokenTileLayout =
  "flex flex-col gap-1.5 px-3 py-2.5 @[34rem]:gap-3 @[34rem]:px-4 @[34rem]:py-3";
const tokenTileFoot =
  "border-aomi-border-soft text-aomi-muted type-meta flex min-w-0 items-center justify-between gap-2 @[34rem]:border-t @[34rem]:pt-2.5";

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

function PositionBalances({ group }: { group: PositionGroup }) {
  const { position } = group.wallets[0];
  const { perp } = position;
  if (perp) {
    return (
      <div className="border-aomi-border-soft type-meta col-span-2 flex min-w-0 items-center justify-between gap-1 border-t pt-3 tabular-nums @[40rem]:col-span-1 @[40rem]:col-start-2 @[40rem]:row-start-1 @[40rem]:flex-col @[40rem]:items-start @[40rem]:border-0 @[40rem]:pt-0">
        <span className="type-row truncate">
          {perpSize(perp) ?? "Size unavailable"}
        </span>
        {perp.size_usd !== null && (
          <span className="text-aomi-muted">
            {formatUsd(perp.size_usd)} size
          </span>
        )}
      </div>
    );
  }
  const active = listedLegs(group.legs.filter(activeLeg));
  const fees = active.filter((leg) => leg.role === "fees");
  const legs = active.filter((leg) => leg.role !== "fees");
  if (position.kind === "lending")
    legs.sort((a, b) => b.sign - a.sign || (b.usd ?? 0) - (a.usd ?? 0));
  // A supply list can be long. Keep a liability in the preview when present.
  const limit = fees.length ? 2 : 3;
  const shown = legs.slice(0, limit);
  const debt = legs.find((leg) => leg.sign < 0);
  if (debt && !shown.includes(debt)) shown[limit - 1] = debt;
  if (!active.length) return null;
  return (
    <ul className={positionBalancesLayout}>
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
  brief = false,
}: Pick<PositionRow, "position"> & {
  names: ReadonlyMap<string, string>;
  /** In a list, a title that says the protocol says it for this line too. */
  brief?: boolean;
}) {
  const protocol = packageName(position.package, names);
  // An exchange is both the protocol and the chain, so name it once.
  const said =
    tokenChainLabel(position.chain).startsWith(protocol) ||
    (brief && positionTitle(position, names).startsWith(protocol));
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
      {!said && <span>{protocol} ·</span>}
      <ChainLabel chain={position.chain} />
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
  const state =
    position.usd !== null &&
    ((position.kind === "lending" && position.health?.debt === false) ||
      (position.kind === "claim" && position.legs.length === 1))
      ? null
      : groupState(group);
  return (
    <div
      className={cn(
        tileClass,
        positionTileLayout,
        "focus-within:ring-aomi-ring relative focus-within:ring-2",
      )}
    >
      <div className="flex min-w-0 items-center gap-2 @[24rem]:gap-2.5">
        <PositionMarkIcon row={row} className="size-7 shrink-0" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="type-row line-clamp-2 break-words">
            <PositionHeading position={position} names={names} />
          </span>
          <div className="text-aomi-muted type-meta">
            <PositionDescription position={position} names={names} brief />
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
          <span className="text-aomi-muted type-label">Equity</span>
        )}
        <span
          className={cn(
            "type-section tabular-nums",
            onTestnet(group) && "text-aomi-muted",
          )}
        >
          {group.usd === null ? "Not priced" : formatUsd(group.usd)}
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
      aria-label={"Open " + group.symbol}
      onClick={onOpen}
      className={cn(tileClass, tokenTileLayout)}
    >
      <div className="flex min-w-0 items-center gap-3">
        <TokenMark
          icon={group.icon}
          symbol={group.symbol}
          className="size-7 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="type-row truncate">{group.symbol}</div>
          <div className="text-aomi-muted type-meta truncate tabular-nums">
            {groupAmount(group)}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span
            className={cn(
              "type-row tabular-nums",
              onTestnet(group) && "text-aomi-muted",
            )}
          >
            {group.usd === null ? "Not priced" : formatUsd(group.usd)}
          </span>
          <span className="type-meta">
            {group.usd === null ? null : (
              <Change percent={group.price?.change_24h} />
            )}
          </span>
        </div>
      </div>
      <div className={tokenTileFoot}>
        <GroupChains group={group} />
        {manyWallets ? <GroupWallets group={group} /> : null}
      </div>
    </button>
  );
}

/** A grey line as tall as the text it stands in for. */
function TextLine({ row, className }: { row?: boolean; className?: string }) {
  return (
    <span className={cn("block", row ? "type-row" : "type-meta")}>
      <LoadingLine className={cn("max-w-full", className)} />
    </span>
  );
}

const loadingMark =
  "bg-aomi-surface-2 size-7 shrink-0 animate-pulse rounded-full";

/** A `TokenTile` before its data. */
export function TokenTileSkeleton() {
  return (
    <div aria-hidden className={cn(tileBox, tokenTileLayout)}>
      <div className="flex min-w-0 items-center gap-3">
        <span className={loadingMark} />
        <div className="min-w-0 flex-1">
          <TextLine row className="w-12" />
          <TextLine className="w-20" />
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <TextLine row className="w-14" />
          <TextLine className="w-10" />
        </div>
      </div>
      <div className={tokenTileFoot}>
        <TextLine className="w-16" />
      </div>
    </div>
  );
}

/** A `PositionTile` before its data. */
export function PositionTileSkeleton() {
  return (
    <div aria-hidden className={cn(tileBox, positionTileLayout)}>
      <div className="flex min-w-0 items-center gap-2 @[24rem]:gap-2.5">
        <span className={loadingMark} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <TextLine row className="w-32" />
          <TextLine className="w-24" />
        </div>
      </div>
      <div className="col-end-[-1] row-start-1 flex justify-end">
        <TextLine row className="w-16" />
      </div>
      <div className={positionBalancesLayout}>
        <TextLine className="w-40" />
      </div>
    </div>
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
