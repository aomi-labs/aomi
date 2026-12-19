"use client";

import { AddressHint } from "./parts";
import { usePositionView } from "./position-panels";
import { useState } from "react";
import {
  shortAddress,
  type PortfolioHealth,
  type PortfolioLeg,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import {
  CoinsIcon,
  CreditCardIcon,
  HandCoinsIcon,
  InfoIcon,
  TrendUpIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { ChainDistribution, WalletDistribution, WalletFact } from "./holdings";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/account/account-management/controls";
import { DetailSheet, DetailBody, Fact, PortfolioTabs } from "./detail-sheet";
import {
  ago,
  formatAmount,
  healthTone,
  heldAs,
  kindLabel,
  legLabel,
  positionState,
  positionTitle,
  positionAmount,
  isControlled,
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
  KindIcon,
  LegMark,
  PositionMarkIcon,
  toneText,
} from "./parts";

const GROUPS: { title: string; roles: string[]; icon: IconComponent }[] = [
  { title: "Supplied", roles: ["supplied", "collateral"], icon: CoinsIcon },
  { title: "Borrowed", roles: ["borrowed"], icon: CreditCardIcon },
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

function LegRow({ kind, leg }: { kind: string; leg: PortfolioLeg }) {
  const symbol = leg.symbol ?? shortAddress(leg.asset);
  return (
    <div className="flex items-center gap-2.5 py-2.5">
      <LegMark leg={leg} className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="type-row truncate">{symbol}</div>
        <div className="text-aomi-muted type-label mt-0.5 break-words tabular-nums">
          {leg.amount === null
            ? "Amount unknown"
            : `${formatAmount(leg.amount)} ${symbol}`}
          {(leg.request || kind === "perp") && <> · {legLabel(kind, leg)}</>}
        </div>
      </div>
      <span className="type-row tabular-nums">
        {leg.usd === null ? "Not priced" : formatUsd(leg.usd)}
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
              <div className="from-aomi-danger via-aomi-warning to-aomi-success bg-linear-to-r absolute inset-0 rounded-full from-40% via-50% to-65% opacity-45" />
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

function Assets({ kind, legs }: { kind: string; legs: PortfolioLeg[] }) {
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
              <LegRow key={index} kind={kind} leg={leg} />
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

function PositionDescription({ position }: Pick<PositionRow, "position">) {
  return (
    <span className="flex items-center gap-1">
      <ChainLabel chain={position.chain} /> ·{" "}
      <KindIcon kind={position.kind} className="size-3.5" />{" "}
      {kindLabel(position.kind)}
    </span>
  );
}

type AskPosition = (
  rows: PositionRow[],
  text?: string,
  walletId?: string,
) => void;

function positionActions(rows: PositionRow[], ask: AskPosition) {
  const linked = rows.filter(isControlled);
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
  const { panels, prompt, fresh } = usePositionView(member?.position);
  const rows = member ? [member] : wallets;
  const ask: AskPosition = (targets, text) =>
    onAsk(targets, text, member ? selected?.walletId : undefined);
  return (
    <DetailSheet
      kind="position"
      mark={
        <PositionMarkIcon row={first} className="size-7 shrink-0 self-center" />
      }
      title={positionTitle(first.position, names)}
      description={<PositionDescription position={first.position} />}
      wallet={!!member}
      onAsk={selected && !member ? undefined : () => ask(rows, prompt)}
      actions={positionActions(rows, ask)}
      onClose={onClose}
    >
      {member ? (
        <PositionBody
          key={member.position.key}
          panels={panels}
          fresh={fresh}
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
            <PortfolioTabs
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
  fresh,
  panels,
  onBack,
  row,
  names,
}: {
  fresh?: boolean;
  panels?: ReadonlyMap<string, React.ReactNode>;
  row: PositionRow;
  onBack?: () => void;
  names: ReadonlyMap<string, string>;
}) {
  const { position } = row;
  const [tab, setTab] = useState("Holdings");

  const { kind, health } = position;
  const hasHealth =
    kind === "lending" &&
    health?.debt &&
    (health.factor != null || health.debt_to_supply != null);
  const items = [
    "Holdings",
    ...(hasHealth && !panels?.has("Health") ? ["Health"] : []),
    ...(panels?.keys() ?? []),
    "Details",
  ];
  const active = items.includes(tab) ? tab : "Holdings";
  const state = positionState(position);
  const held = heldAs(position);
  const quote = oldest(position.legs.map((leg) => leg.price?.observed_at));
  const priced = valueLegs(position).filter((leg) => leg.usd !== null);
  const collateralOnly =
    kind === "perp" &&
    priced.length > 0 &&
    priced.every((leg) => leg.role === "collateral");

  return (
    <DetailBody
      summary={<PositionSummary rows={[row]} />}
      label={kind === "vault" ? "Deposited value" : "Net position"}
      value={positionAmount(position)}
      side={
        state &&
        (hasHealth && items.includes("Health") && position.usd !== null ? (
          <button
            type="button"
            onClick={() => setTab("Health")}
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
            <TrendUpIcon aria-hidden className="size-3.5" />
            {state.text}
            <InfoIcon aria-hidden className="size-3" />
          </button>
        ) : (
          <span className={cn("type-meta", toneText[state.tone])}>
            {state.text}
          </span>
        ))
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
        <PortfolioTabs
          label="Position"
          items={items}
          value={active}
          onChange={setTab}
        />
      </div>
      {active === "Holdings" && (
        <>
          <ChainDistribution
            holder={row}
            onBack={onBack}
            chains={[{ chain: position.chain, usd: position.usd }]}
          />
          <div className="border-aomi-border-soft border-t">
            <Assets kind={kind} legs={position.legs} />
          </div>
        </>
      )}
      {active === "Health" && onBack && (
        <WalletFact holder={row} onBack={onBack} />
      )}
      {panels?.get(active)}
      {active === "Health" && health && (!fresh || !panels?.has(active)) && (
        <Health health={health} />
      )}
      {active === "Details" && (
        <div className="divide-aomi-border-soft divide-y pt-1">
          <WalletFact holder={row} onBack={onBack} />
          <Fact label="Chain">
            <ChainLabel chain={position.chain} />
          </Fact>
          <Fact label="Protocol">{packageName(position.package, names)}</Fact>
          {held && <Fact label="Held as">{held}</Fact>}
          <Fact label="Contract">
            <span className="type-address">
              <AddressHint address={position.contract} />
            </span>
            <CopyButton
              value={position.contract}
              label="Copy contract address"
              className="-my-1 -mr-1.5"
            />
          </Fact>
          <Fact label="Source">
            {position.source === "api" ? "Protocol API" : "Read on chain"}
            {position.basis === "market" ? " · market prices" : ""}
          </Fact>
          <Fact label="Updated">{ago(position.updated_at)}</Fact>
          {quote != null && <Fact label="Oldest quote">{ago(quote)}</Fact>}
        </div>
      )}
    </DetailBody>
  );
}
