"use client";

import { useCallback, useState, type ReactNode } from "react";
import {
  chainService,
  shortAddress,
  type PortfolioDetails,
  type PortfolioLeg,
  type PortfolioPosition,
  type PriceHistorySpan,
} from "@aomi-labs/client";
import { formatUsd, packageName } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { ago, formatAmount, formatPercent } from "@/lib/format";
import { traceIcon } from "@/thread/trace-icons";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { Fact } from "@/ui/aomi/fact";
import { Disclosure } from "@/ui/aomi/fold";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { toneText } from "@/ui/aomi/status-pill";
import {
  BackToHoldings,
  DetailColumns,
  DetailSection,
  DetailSheet,
  Figures,
  Hero,
} from "./detail-sheet";
import { HistoryBlock, useSpanRead } from "./history-chart";
import { holderName, Holdings, WalletFact, WalletMark } from "./holdings";
import {
  changeTone,
  claimLegs,
  heldAs,
  isAccountHolding,
  legInterest,
  legLabel,
  legsUsd,
  legSymbol,
  liquidationPrice,
  oldest,
  perpPnl,
  positionGroups,
  positionSource,
  positionState,
  positionTitle,
  positionVerbs,
  rangePrices,
  rangeState,
  signedUsd,
  valueLegs,
  verbPhrase,
  yearlyInterest,
  type PositionGroup,
  type PositionRow,
  type Tone,
} from "./model";
import {
  ChainLabel,
  LegMark,
  PerpPnl,
  PositionDescription,
  PositionHeading,
  PositionMarkIcon,
  TokenMark,
  WalletLabel,
} from "./parts";
import {
  Backing,
  Claims,
  debtRatio,
  Funding,
  Health,
  Lines,
  Liquidation,
  PerpFacts,
  PoolEnds,
  PoolRange,
} from "./position-facts";

const GROUPS = [
  { title: "Supplied", roles: ["supplied", "collateral"] },
  { title: "Borrowed", roles: ["borrowed"] },
  { title: "Ready to claim", roles: ["claimable"] },
  {
    title: "In the position",
    roles: ["underlying", "staked", "long", "short", "outcome"],
  },
  { title: "Fees to claim", roles: ["fees"] },
  { title: "Rewards", roles: ["reward"] },
];

const EARNED = ["fees", "reward"];

/** Kinds whose yield can be measured from what one share is worth. */
const YIELDING = ["vault", "receipt", "staked", "pool-share"];

const rate = (fraction: number) => (fraction * 100).toFixed(2) + "%";
const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** A figure beside the main value, coloured by its direction. */
const Side = ({
  tone,
  children,
  after,
}: {
  tone?: Tone;
  children: ReactNode;
  after?: string;
}) => (
  <>
    <span className={cn("type-section-page", tone && toneText[tone])}>
      {children}
    </span>
    {after && <span className="text-aomi-muted"> {after}</span>}
  </>
);

const legAmount = (leg: PortfolioLeg) =>
  leg.amount === null
    ? "Amount unknown"
    : `${formatAmount(leg.amount)} ${legSymbol(leg)}`;

function Assets({
  kind,
  legs,
  several,
}: {
  kind: string;
  legs: readonly PortfolioLeg[];
  /** More than one asset on a side: each row states its own rate. */
  several: (leg: PortfolioLeg) => boolean;
}) {
  const groups = GROUPS.map((group) => ({
    ...group,
    legs: legs
      .filter((leg) => group.roles.includes(leg.role) && leg.raw !== "0")
      .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)),
  })).filter((group) => group.legs.length);
  if (!groups.length)
    return (
      <p className="type-meta text-aomi-muted">No asset breakdown available.</p>
    );
  return groups.map(({ title, roles, legs }) => {
    const sum = legs.length > 1 ? legsUsd(legs) : null;
    if (EARNED.includes(roles[0]!))
      return (
        <DetailSection key={title} title={title}>
          <Lines
            items={legs.map((leg, i) => ({
              key: String(i),
              mark: <LegMark leg={leg} className="size-4 shrink-0" />,
              text: legAmount(leg),
              value: leg.usd === null ? "Not priced" : formatUsd(leg.usd),
            }))}
          />
        </DetailSection>
      );
    const whole = title === "In the position";
    return (
      <DetailSection
        key={title}
        title={kind === "vault" && whole ? "Deposited" : title}
        // Rows bring their own room; a bar does not.
        className={whole ? undefined : "[&>div:last-child]:-mt-1"}
        side={
          !whole &&
          sum !== null && (
            <span className="type-meta text-aomi-muted tabular-nums">
              {formatUsd(sum)}
            </span>
          )
        }
      >
        <Holdings
          shared={whole && kind !== "perp"}
          items={legs.map((leg, i) => {
            const interest = legInterest(leg);
            return {
              key: String(i),
              mark: <LegMark leg={leg} className="size-5 shrink-0" />,
              name: legSymbol(leg),
              usd: leg.usd,
              subtitle: [
                legAmount(leg),
                kind === "perp" && legLabel(kind, leg),
                leg.rate != null && several(leg) && rate(leg.rate),
              ]
                .filter(Boolean)
                .join(" · "),
              note:
                interest !== null && Math.abs(interest) >= 0.005
                  ? `${leg.sign < 0 === interest > 0 ? "Costs" : "Earns"} ${formatUsd(Math.abs(interest))} a year`
                  : undefined,
            };
          })}
        />
      </DetailSection>
    );
  });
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

type LoadDetails = (
  key: string,
  span: PriceHistorySpan,
) => Promise<PortfolioDetails>;

export function MarketSheet({
  group,
  names,
  details,
  onAsk,
  onClose,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  details: LoadDetails;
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
  const [returnKey, setReturnKey] = useState<string>();
  const member = wallets.find((row) => row.position.key === selected?.key);
  const picked = !!selected && (!member || wallets.length > 1);
  const rows = member ? [member] : wallets;
  const ask: AskPosition = (targets, text) =>
    onAsk(targets, text, member ? selected?.walletId : undefined);
  return (
    <DetailSheet
      kind="position"
      mark={<PositionMarkIcon row={first} className="size-6 shrink-0" />}
      title={<Title position={first.position} names={names} />}
      description={
        <PositionDescription position={first.position} names={names} />
      }
      picked={picked}
      onAsk={selected && !member ? undefined : () => ask(rows)}
      actions={positionActions(rows, ask)}
      onClose={onClose}
    >
      <PositionBody
        // A pool, a vault or a loan is one market; its yield is every wallet's.
        group={member ? positionGroups([member])[0]! : group}
        names={names}
        details={details}
        back={
          picked && (
            <BackToHoldings
              onBack={() => {
                setReturnKey(selected?.key);
                setSelected(null);
              }}
            >
              {member ? (
                <WalletLabel
                  wallet={member.wallet}
                  address={member.address}
                  mark={14}
                />
              ) : (
                "This wallet no longer holds it"
              )}
            </BackToHoldings>
          )
        }
        returnKey={returnKey}
        onPick={(key, walletId) => setSelected({ key, walletId })}
      />
    </DetailSheet>
  );
}

/** A position's title, its number quieter than its name. */
function Title({
  position,
  names,
}: {
  position: PortfolioPosition;
  names: ReadonlyMap<string, string>;
}) {
  const [, name, id] =
    /^(.+) (#\d+)$/.exec(positionTitle(position, names)) ?? [];
  if (position.perp || !name)
    return <PositionHeading position={position} names={names} />;
  return (
    <>
      {name} <span className="text-aomi-muted text-base">{id}</span>
    </>
  );
}

function PositionBody({
  group,
  names,
  details: loadDetails,
  back,
  returnKey,
  onPick,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  details: LoadDetails;
  back: ReactNode;
  returnKey?: string;
  onPick: (key: string, walletId: string) => void;
}) {
  const { wallets, legs, usd } = group;
  const [row] = wallets;
  const { position } = row;
  const { key, kind, range } = position;
  const one = wallets.length === 1;

  const readDetails = useCallback(
    (span: PriceHistorySpan) => loadDetails(key, span),
    [key, loadDetails],
  );
  const read = useSpanRead(YIELDING.includes(kind) ? readDetails : null);
  const facts = read.last;
  const yields = facts?.yield;
  // Only a chart offers another span. One without an answer keeps the picker.
  const charted =
    read.loading || !!yields?.points.length || read.span !== "30d";

  // Without a dollar amount the legs say more.
  const perp =
    position.perp &&
    (position.perp.size_usd ?? position.perp.collateral_usd) !== null
      ? position.perp
      : null;
  const prices =
    kind === "concentrated" && range ? rangePrices(range, position.legs) : null;
  const health = one && kind === "lending" ? position.health : null;
  const factor = health?.debt ? health.factor : null;
  const claim = kind === "claim" ? claimLegs(legs) : null;
  const claims = !!claim && claim.ready.length + claim.waiting.length > 0;

  const side = (roles: string[]) =>
    legs.filter((leg) => roles.includes(leg.role) && leg.raw !== "0");
  const supplied = side(["supplied", "collateral"]);
  const borrowed = side(["borrowed"]);
  const held = side(["underlying", "staked"]);
  const extra = side(EARNED);
  const sole = (legs: PortfolioLeg[]) =>
    legs.length === 1 && legs[0]!.rate != null ? rate(legs[0]!.rate) : null;

  const assets = (of: readonly PortfolioLeg[]) => (
    <Assets
      kind={kind}
      legs={of}
      several={(leg) => (leg.sign < 0 ? borrowed : supplied).length > 1}
    />
  );
  // The first column shows what is special about the position. Its assets
  // stand beside that, or in its place when there is nothing special.
  const special = charted || !!perp || !!prices || factor != null || claims;
  // One asset and its amount are named beside the value already.
  const named = charted && held.length === 1 ? held[0] : undefined;
  const beside = perp || claims ? [] : named ? extra : special ? legs : [];

  const main = (() => {
    if (claim && claims) {
      const [now, later] = [legsUsd(claim.ready), legsUsd(claim.waiting)];
      const shown = claim.ready.length ? claim.ready : claim.waiting;
      const value = claim.ready.length ? now : later;
      return (
        <Hero
          label={claim.ready.length ? "Ready to claim" : "Still waiting"}
          value={value === null ? "Not priced" : formatUsd(value)}
          note={shown.length === 1 ? legAmount(shown[0]!) : undefined}
          sideLabel="Still waiting"
          side={
            claim.ready.length > 0 &&
            claim.waiting.length > 0 &&
            later !== null && <Side>{formatUsd(later)}</Side>
          }
        />
      );
    }
    const state = one && range ? rangeState(range) : null;
    const fees = side(["fees"]);
    const yearly =
      kind === "lending"
        ? yearlyInterest(legs)
        : yields && usd !== null
          ? usd * yields.rate
          : null;
    const pending =
      kind === "concentrated" && fees.length ? legsUsd(fees) : null;
    return (
      <Hero
        label={
          kind === "vault"
            ? "Deposited value"
            : position.perp
              ? "Position equity"
              : "Net position"
        }
        value={usd === null ? "Not priced" : formatUsd(usd)}
        note={
          state ? (
            <span className={toneText[state.tone]}>{state.text}</span>
          ) : (
            named && legAmount(named)
          )
        }
        sideLabel={
          perp
            ? "Net P&L"
            : kind === "lending"
              ? "After interest"
              : yearly !== null
                ? "Earning"
                : "Fees to claim"
        }
        side={
          perp ? (
            perpPnl(perp) !== null && <PerpPnl quote={perp} detailed />
          ) : yearly !== null ? (
            <Side tone={changeTone(yearly)} after="a year">
              {signedUsd(yearly, (value) =>
                formatUsd(value, kind !== "lending" && value >= 100),
              )}
            </Side>
          ) : (
            pending !== null && <Side tone="success">{formatUsd(pending)}</Side>
          )
        }
      />
    );
  })();

  const fact = (show: string | null | undefined) =>
    read.loading ? <LoadingLine /> : (show ?? null);
  const liquidation = one ? liquidationPrice(position) : null;
  return (
    <DetailColumns
      aside={
        <>
          {!one && (
            <DetailSection title="Where you hold it">
              <Holdings
                returnKey={returnKey}
                items={wallets.map((held) => {
                  const state = positionState(held.position);
                  const own = held.position.legs.filter(
                    (leg) => leg.sign !== 0 && leg.raw !== "0",
                  );
                  return {
                    key: held.position.key,
                    mark: <WalletMark holder={held} />,
                    name: holderName(held),
                    title: held.address,
                    usd: held.position.usd,
                    subtitle: state ? (
                      <span className={toneText[state.tone]}>{state.text}</span>
                    ) : own.length === 1 ? (
                      legAmount(own[0]!)
                    ) : undefined,
                    onSelect: () => onPick(held.position.key, held.wallet.id),
                  };
                })}
              />
            </DetailSection>
          )}
          {beside.length > 0 && assets(beside)}
          {facts?.backing && <Backing backing={facts.backing} />}
          {position.perp && <Funding perp={position.perp} />}
          <PositionDetails group={group} names={names} facts={facts} />
        </>
      }
    >
      {back}
      {main}
      {usd === null && one && <Unpriced position={position} />}
      {charted && (
        <HistoryBlock
          read={read}
          points={read.shown?.value.yield?.points ?? []}
          now={yields ? rate(yields.rate) : <LoadingLine />}
          caption={
            kind === "vault" ? "yearly yield, after fees" : "yearly yield"
          }
          label="Yearly yield"
          format={rate}
          pad={0.45}
          testId="yield-chart"
        />
      )}
      {perp && <PerpFacts perp={perp} />}
      {prices && (
        <PoolRange range={prices} exact={range?.bin_step_bps != null} />
      )}
      {claims && <Claims legs={legs} />}
      {liquidation && <Liquidation {...liquidation} />}
      {factor != null && <Health factor={factor} />}
      {!special && assets(legs)}
      {prices && <PoolEnds range={prices} />}
      {kind === "lending" && (
        <Figures
          items={[
            ["Debt / supply", debtRatio(health)],
            ["Supply rate", sole(supplied)],
            ["Borrow rate", sole(borrowed)],
          ]}
        />
      )}
      {YIELDING.includes(kind) && (
        <Figures
          className={charted ? undefined : "mt-0"}
          items={[
            ["Yearly yield", !charted && yields ? rate(yields.rate) : null],
            ["30d average", fact(yields && rate(yields.average))],
            [
              kind === "vault" ? "Vault size" : "Pool size",
              fact(
                facts?.size_usd != null
                  ? compactUsd.format(facts.size_usd)
                  : null,
              ),
            ],
            [
              "Free to withdraw",
              fact(
                facts?.available_usd != null
                  ? compactUsd.format(facts.available_usd)
                  : null,
              ),
            ],
          ]}
        />
      )}
    </DetailColumns>
  );
}

function Unpriced({ position }: { position: PortfolioPosition }) {
  const priced = valueLegs(position).filter((leg) => leg.usd !== null);
  const collateralOnly =
    position.kind === "perp" &&
    priced.length > 0 &&
    priced.every((leg) => leg.role === "collateral");
  return (
    <p className="text-aomi-muted type-meta">
      Excluded from net worth.{" "}
      {collateralOnly
        ? `Collateral is ${formatUsd(position.known_usd)}. Profit and loss are unavailable.`
        : priced.length
          ? `Priced legs total ${formatUsd(position.known_usd)}.`
          : "No valuation available."}
    </p>
  );
}

function PackageLabel({
  id,
  names,
}: {
  id: string;
  names: ReadonlyMap<string, string>;
}) {
  const Mark = traceIcon("package:" + id);
  return (
    <>
      <Mark aria-hidden className="size-3.5 shrink-0" />
      {packageName(id, names)}
    </>
  );
}

const Address = ({ value, label }: { value: string; label: string }) => (
  <>
    <span className="type-address text-aomi-muted">{shortAddress(value)}</span>
    <CopyButton value={value} label={label} className="-my-1 -mr-1.5" />
  </>
);

function PositionDetails({
  group: { wallets, legs, usd },
  names,
  facts,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  facts: PortfolioDetails | null;
}) {
  const [row] = wallets;
  const { position, free, chainRead } = row;
  const { kind, range, perp } = position;
  const one = wallets.length === 1;
  const exchange = chainService(position.chain);
  const updated = oldest(wallets.map((held) => held.position.updated_at));
  const quote = oldest(legs.map((leg) => leg.price?.observed_at));
  const held = legs.some((leg) => leg.role === "held") && heldAs(position);
  // A venue can track its market with a bridged token.
  const traded = legs.find(
    (leg) => leg.role === "long" || leg.role === "short",
  );
  const claim = kind === "claim" ? claimLegs(legs) : null;
  const network = !exchange && (
    <Fact label="Network">
      <ChainLabel chain={position.chain} />
    </Fact>
  );
  // The line under the title names the network; a full column leaves it out.
  const full = kind === "vault" || !!range;
  return (
    <DetailSection title="Details">
      <div className="divide-aomi-border-soft divide-y tabular-nums">
        {one && <WalletFact holder={row} />}
        {!full && network}
        <Fact label={perp && exchange ? "Exchange" : "Protocol"}>
          <PackageLabel id={position.package} names={names} />
        </Fact>
        {free?.amount != null && (
          <Fact label="Free on exchange">
            <TokenMark
              icon={free.icon}
              symbol={free.symbol}
              className="size-3.5 shrink-0"
            />
            {formatAmount(free.amount)} {free.symbol}
          </Fact>
        )}
        {facts?.manager && <Fact label="Run by">{facts.manager}</Fact>}
        {facts?.fee != null && (
          <Fact label="Fee">{formatPercent(facts.fee)} of the yield</Fact>
        )}
        {range?.fee_ppm != null && (
          <Fact label="Pool fee">
            {Number((range.fee_ppm / 10_000).toFixed(4))}%
          </Fact>
        )}
        {claim && claim.ready.length > 0 && claim.waiting.length > 0 && (
          <Fact label="Total">
            {usd === null ? "Not priced" : formatUsd(usd)}
          </Fact>
        )}
        {updated !== null && <Fact label="Updated">{ago(updated)}</Fact>}
        {/* Nothing on an exchange has an address or a block. */}
        {!exchange && (
          <Disclosure
            title="More details"
            className="type-meta text-aomi-muted hover:text-aomi-fg min-h-8 justify-between"
          >
            <div className="divide-aomi-border-soft border-aomi-border-soft divide-y border-t">
              {full && network}
              {traded && legSymbol(traded) !== perp?.market && (
                <Fact label="Underlying token">{legSymbol(traded)}</Fact>
              )}
              {held && <Fact label="Held as">{held}</Fact>}
              {one && position.id && (
                <Fact label="Position ID">
                  <Address value={position.id} label="Copy position ID" />
                </Fact>
              )}
              {position.contract && (
                <Fact label="Contract">
                  <Address
                    value={position.contract}
                    label="Copy contract address"
                  />
                </Fact>
              )}
              <Fact label="Source">
                {positionSource(position.source)}
                {position.basis === "market" ? " · market prices" : ""}
              </Fact>
              {one && position.block != null && (
                <Fact label="Block">{position.block}</Fact>
              )}
              {one && chainRead && (
                <Fact label="Chain coverage">
                  {chainRead.coverage.charAt(0).toUpperCase() +
                    chainRead.coverage.slice(1)}
                </Fact>
              )}
              {quote !== null && <Fact label="Oldest quote">{ago(quote)}</Fact>}
            </div>
          </Disclosure>
        )}
      </div>
    </DetailSection>
  );
}
