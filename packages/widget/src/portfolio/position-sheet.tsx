"use client";
import { SectionTabs } from "@/ui/aomi/section-tabs";

import { useState } from "react";
import {
  shortAddress,
  type PortfolioHealth,
  type PortfolioLeg,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import {
  CoinsIcon,
  HandCoinsIcon,
  HeartbeatIcon,
  InfoIcon,
  TrayArrowDownIcon,
  TrayArrowUpIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { ChainDistribution, WalletDistribution, WalletFact } from "./holdings";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/account/account-management/controls";
import { Fact } from "@/ui/aomi/fact";
import { DetailSheet, DetailBody } from "./detail-sheet";
import { PerpScenario } from "./perp-scenario";
import { PerpOverview, PoolRange, Shares } from "./position-facts";
import {
  ago,
  detailAmount,
  healthTone,
  heldAs,
  legLabel,
  shortKey,
  positionSource,
  positionState,
  perpMarket,
  venueAccount,
  positionAmount,
  isAccountHolding,
  oldest,
  positionVerbs,
  verbPhrase,
  valueLegs,
  type PositionRow,
  type PositionGroup,
} from "./model";
import { formatUsd, packageName } from "@aomi-labs/client/trace";
import {
  ChainLabel,
  PositionSummary,
  PositionHeading,
  PerpPnl,
  PositionDescription,
  LegMark,
  PositionMarkIcon,
  toneText,
} from "./parts";

const GROUPS: { title: string; roles: string[]; icon: IconComponent }[] = [
  { title: "Supplied", roles: ["supplied", "collateral"], icon: TrayArrowDownIcon },
  { title: "Borrowed", roles: ["borrowed"], icon: TrayArrowUpIcon },
  { title: "Ready to claim", roles: ["claimable"], icon: HandCoinsIcon },
  {
    title: "In the position",
    roles: ["underlying", "staked", "long", "short", "outcome"],
    icon: CoinsIcon,
  },
  { title: "Claimable", roles: ["fees"], icon: HandCoinsIcon },
  { title: "Rewards", roles: ["reward"], icon: HandCoinsIcon },
];

function groupTitle(kind: string, title: string) {
  if (kind === "perp") {
    if (title === "Supplied") return "Margin";
    if (title === "In the position") return "Position size";
  }
  if (title !== "In the position") return title;
  if (kind === "vault") return "Deposited";
  if (kind === "claim") return "Waiting";
  return title;
}

function LegRow({
  kind,
  leg,
  size,
}: {
  kind: string;
  leg: PortfolioLeg;
  size?: number;
}) {
  const symbol = leg.symbol ?? shortAddress(leg.asset);
  const usd =
    leg.role === "long" || leg.role === "short" ? (size ?? leg.usd) : leg.usd;
  return (
    <div className="flex items-center gap-2.5 py-2.5 sm:py-2">
      <LegMark leg={leg} className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="type-row truncate">{symbol}</div>
        <div className="text-aomi-muted type-label mt-0.5 break-words tabular-nums">
          {leg.amount === null
            ? "Amount unknown"
            : `${detailAmount(leg.amount)} ${symbol}`}
          {(leg.request || kind === "perp") && <> · {legLabel(kind, leg)}</>}
        </div>
      </div>
      <span className="type-row tabular-nums">
        {usd === null ? "Not priced" : formatUsd(usd)}
      </span>
    </div>
  );
}

function Health({ health }: { health: PortfolioHealth }) {
  const { factor, debt_to_supply: ratio } = health;
  const tone = factor != null && toneText[healthTone(factor)];
  return (
    <div className="type-meta flex flex-col gap-3">
      {factor != null && (
        <>
          <Fact label="Health factor">
            <span className={cn("type-section-page tabular-nums", tone)}>
              {factor.toFixed(2)}
            </span>
          </Fact>
          <div aria-hidden="true">
            <div className="relative mx-1.5 h-1.5">
              <div className="bg-aomi-surface-2 absolute inset-0 overflow-hidden rounded-full">
                <div className="bg-aomi-danger h-full w-[40%] opacity-35" />
              </div>
              <span className="bg-aomi-danger absolute -inset-y-1 left-[40%] w-px" />
              <span
                className={cn(
                  "ring-aomi-raised absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2",
                  tone,
                )}
                style={{ left: Math.min(100, Math.max(0, factor * 40)) + "%" }}
              />
            </div>
            <div className="text-aomi-muted type-label relative mt-2 flex justify-between">
              <span>0</span>
              <span className="absolute left-[40%] -translate-x-1/2">1.00</span>
              <span>2.50+</span>
            </div>
          </div>
          <p className="text-aomi-muted">
            This position can be liquidated if its health factor falls below
            1.00.
          </p>
        </>
      )}
      {ratio != null && (
        <Fact label="Debt / supply">{(ratio * 100).toFixed(1)}%</Fact>
      )}
    </div>
  );
}

function Assets({
  kind,
  legs,
  size,
}: {
  kind: string;
  legs: PortfolioLeg[];
  size?: number;
}) {
  const groups = GROUPS.map((group) => ({
    ...group,
    legs: legs
      .filter((leg) => group.roles.includes(leg.role) && leg.raw !== "0")
      .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)),
  })).filter((group) => group.legs.length);
  return (
    <div className="flex flex-col gap-4 pt-3">
      {groups.map(({ title, icon: Icon, legs }) => (
        <section key={title}>
          <h3 className="type-row mb-1 flex items-center gap-2.5">
            <Icon aria-hidden className="text-aomi-muted size-4" />
            {groupTitle(kind, title)}
            {legs.length > 1 && legs.every((leg) => leg.usd !== null) && (
              <span className="type-meta text-aomi-muted ml-auto tabular-nums">
                {formatUsd(legs.reduce((sum, leg) => sum + (leg.usd ?? 0), 0))}
              </span>
            )}
          </h3>
          <div className="divide-aomi-border divide-y">
            {legs.map((leg, index) => (
              <LegRow key={index} kind={kind} leg={leg} size={size} />
            ))}
          </div>
        </section>
      ))}
      {!groups.length && (
        <p className="type-meta text-aomi-muted">
          No asset breakdown available.
        </p>
      )}
    </div>
  );
}

type AskPosition = (
  rows: PositionRow[],
  text?: string,
  walletId?: string,
) => void;

function positionActions(rows: PositionRow[], ask: AskPosition) {
  const linked = rows.filter(isAccountHolding);
  if (!linked.length) return null;
  const verbs = new Set(linked.flatMap((row) => positionVerbs(row.position)));
  return [...verbs].map((verb) => {
    const targets = linked.filter((row) =>
      positionVerbs(row.position).includes(verb),
    );
    const phrase = verbPhrase(verb, {
      kind: targets[0].position.kind,
      legs: targets.flatMap((row) => row.position.legs),
    });
    return (
      <AomiButton key={verb} onClick={() => ask(targets, phrase)}>
        {verb}
      </AomiButton>
    );
  });
}

export function MarketSheet({
  group,
  names,
  onAsk,
  onClose,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  onAsk: AskPosition;
  onClose: () => void;
}) {
  const { wallets } = group;
  const first = wallets[0];
  // A refresh can remove a wallet. Never silently switch the action target.
  const [selected, setSelected] = useState<{
    key: string;
    walletId?: string;
  } | null>(wallets.length === 1 ? { key: first.position.key } : null);
  const [tab, setTab] = useState<"Holdings" | "Assets">("Holdings");
  const [returnKey, setReturnKey] = useState<string>();
  const member = wallets.find((row) => row.position.key === selected?.key);
  const rows = member ? [member] : wallets;
  // Keep the sheet steady across tabs, with room for principal and fees.
  const manyLegs = wallets.some(({ position }) => position.legs.length > 2);
  const ask: AskPosition = (targets, text) =>
    onAsk(targets, text, member ? selected?.walletId : undefined);
  return (
    <DetailSheet
      kind="position"
      className={
        manyLegs || first.position.range ? "sm:h-[720px]" : "sm:h-[612px]"
      }
      mark={
        <PositionMarkIcon row={first} className="size-7 shrink-0 self-center" />
      }
      title={<PositionHeading position={first.position} names={names} />}
      description={
        <PositionDescription position={first.position} names={names} />
      }
      wallet={!!member}
      onAsk={selected && !member ? undefined : () => ask(rows)}
      actions={positionActions(rows, ask)}
      onClose={onClose}
    >
      {member ? (
        <PositionBody
          key={member.position.key}
          row={member}
          names={names}
          onBack={
            wallets.length > 1
              ? () => {
                  setReturnKey(member.position.key);
                  setSelected(null);
                }
              : undefined
          }
        />
      ) : (
        <DetailBody
          label={
            first.position.kind === "vault" ? "Deposited value" : "Net position"
          }
          value={group.usd === null ? "Not priced" : formatUsd(group.usd)}
          summary={<PositionSummary rows={wallets} />}
        >
          <div className="border-aomi-border border-b">
            <SectionTabs
              label="Position"
              items={["Holdings", "Assets"]}
              value={tab}
              onChange={setTab}
            />
          </div>
          {tab === "Assets" ? (
            <Assets kind={first.position.kind} legs={group.legs} />
          ) : (
            <>
              {selected !== null && (
                <p className="type-meta text-aomi-muted pt-4">
                  That holding is no longer available. Choose another wallet.
                </p>
              )}
              <WalletDistribution
                group={group}
                returnKey={returnKey}
                onSelect={(key, walletId) => setSelected({ key, walletId })}
              />
            </>
          )}
        </DetailBody>
      )}
    </DetailSheet>
  );
}

function PositionBody({
  onBack,
  row,
  names,
}: {
  row: PositionRow;
  onBack?: () => void;
  names: ReadonlyMap<string, string>;
}) {
  const { position } = row;
  const { kind, health, range, perp } = position;
  const market = perpMarket(position);
  const venue = venueAccount(position);
  const [tab, setTab] = useState<
    "Holdings" | "Health" | "Range" | "Overview" | "What if" | "Details"
  >(range && kind === "concentrated" ? "Range" : "Holdings");
  const facts =
    kind === "lending" &&
    health?.debt &&
    (health.factor != null || health.debt_to_supply != null)
      ? "Health"
      : kind === "concentrated" && range
        ? "Range"
        : null;
  const overview = perp && market;
  const active =
    tab === "Details" || tab === facts || (tab === "What if" && kind === "perp")
      ? tab
      : overview
        ? "Overview"
        : "Holdings";
  const state = overview ? null : positionState(position);
  const held = heldAs(position);
  const quote = oldest(position.legs.map((leg) => leg.price?.observed_at));
  const priced = valueLegs(position).filter((leg) => leg.usd !== null);
  const collateralOnly =
    kind === "perp" &&
    priced.length > 0 &&
    priced.every((leg) => leg.role === "collateral");

  return (
    <DetailBody
      summary={!overview && !venue && <PositionSummary rows={[row]} />}
      label={
        kind === "vault"
          ? "Deposited value"
          : venue
            ? venue.balance
              ? "Account equity"
              : "Position size"
            : perp
              ? "Position equity"
              : "Net position"
      }
      value={
        overview && venue ? formatUsd(perp.size_usd) : positionAmount(position)
      }
      sideLabel={overview ? (venue ? "Unrealized P&L" : "Net P&L") : undefined}
      side={
        overview ? (
          <div className="type-meta ml-auto text-right">
            <PerpPnl quote={perp} detailed />
          </div>
        ) : (
          state &&
          (facts && position.usd !== null ? (
            <button
              type="button"
              onClick={() => setTab(facts)}
              className={cn(
                "type-label inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium",
                toneText[state.tone],
                state.tone === "danger"
                  ? "bg-aomi-danger-tint"
                  : state.tone === "warning"
                    ? "bg-aomi-warning-tint"
                    : state.tone === "success"
                      ? "bg-aomi-success-tint"
                      : "bg-aomi-surface-2",
              )}
            >
              {facts === "Health" && (
                <HeartbeatIcon aria-hidden className="size-3.5" />
              )}
              {state.text}
              <InfoIcon aria-hidden className="size-3" />
            </button>
          ) : (
            <span className={cn("type-meta", toneText[state.tone])}>
              {state.text}
            </span>
          ))
        )
      }
    >
      {position.usd === null && (
        <p className="text-aomi-muted type-meta mb-2">
          Excluded from net worth.{" "}
          {collateralOnly
            ? `Collateral is ${formatUsd(position.known_usd)}. Profit and loss are unavailable.`
            : priced.length
              ? `Priced legs total ${formatUsd(position.known_usd)}.`
              : "No valuation available."}
        </p>
      )}
      <div className="border-aomi-border border-b">
        <SectionTabs
          label="Position"
          items={
            kind === "perp"
              ? [overview ? "Overview" : "Holdings", "What if", "Details"]
              : facts
                ? ["Holdings", facts, "Details"]
                : ["Holdings", "Details"]
          }
          value={active}
          onChange={setTab}
        />
      </div>
      {active === "Holdings" && venue?.balance && (
        <div className="type-meta flex flex-col gap-3 pt-4">
          <WalletFact holder={row} onBack={onBack} />
          <p className="text-aomi-muted">
            Account equity includes available collateral and unrealized profit
            or loss on open positions.{" "}
            {venue.network === "testnet"
              ? "Testnet balances are excluded from net worth."
              : "It counts once toward net worth."}
          </p>
        </div>
      )}
      {active === "Holdings" && !venue && (
        <>
          <ChainDistribution
            holder={row}
            onBack={onBack}
            chains={[{ chain: position.chain, usd: position.usd }]}
          />
          <div className="border-aomi-border-soft border-t">
            <Assets kind={kind} legs={position.legs} size={perp?.size_usd} />
            {kind === "vault" && <Shares legs={position.legs} />}
          </div>
        </>
      )}
      {active === facts && onBack && (
        <WalletFact holder={row} onBack={onBack} />
      )}
      {active === "Health" && health && <Health health={health} />}
      {active === "Range" && range && (
        <PoolRange range={range} legs={position.legs} />
      )}
      {active === "Overview" && overview && (
        <PerpOverview quote={perp} market={market} />
      )}
      {active === "What if" && <PerpScenario row={row} />}
      {active === "Details" && (
        <div className="divide-aomi-border-soft divide-y pt-1">
          <WalletFact holder={row} onBack={onBack} />
          {venue ? (
            <Fact label="Network">
              <span>{venue.label}</span>
            </Fact>
          ) : (
            <Fact label="Chain">
              <ChainLabel chain={position.chain} />
            </Fact>
          )}
          <Fact label="Protocol">{packageName(position.package, names)}</Fact>
          {market?.leg && (
            <Fact label="Underlying token">
              {market.leg.symbol ?? shortAddress(market.leg.asset)}
            </Fact>
          )}
          {held && position.legs.some((leg) => leg.role === "held") && (
            <Fact label="Held as">{held}</Fact>
          )}
          {position.id && (
            <Fact label="Position ID">
              <span className="type-address">{shortKey(position.id)}</span>
              <CopyButton
                value={position.id}
                label="Copy position ID"
                className="-my-1 -mr-1.5"
              />
            </Fact>
          )}
          {venue ? (
            <Fact label="Venue account">
              {venue.venue === "hyperliquid" ? "Standard" : "#" + venue.account}
            </Fact>
          ) : (
            <Fact label="Contract">
              <span className="type-address">
                {shortAddress(position.contract)}
              </span>
              <CopyButton
                value={position.contract}
                label="Copy contract address"
                className="-my-1 -mr-1.5"
              />
            </Fact>
          )}
          <Fact label="Source">
            {positionSource(position.source)}
            {position.basis === "market" ? " · market prices" : ""}
          </Fact>
          {position.block != null && (
            <Fact label="Block">{position.block}</Fact>
          )}
          {row.chainRead && (
            <Fact label="Chain coverage">{row.chainRead.coverage}</Fact>
          )}
          <Fact label="Updated">
            {position.updated_at > 0 ? ago(position.updated_at) : "Unknown"}
          </Fact>
          {quote != null && <Fact label="Oldest quote">{ago(quote)}</Fact>}
        </div>
      )}
    </DetailBody>
  );
}
