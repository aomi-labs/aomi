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
import {
  formatUsd,
  packageName,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { ago, formatAmount, formatPercent } from "@/lib/format";
import { traceIcon } from "@/thread/trace-icons";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { Fact } from "@/ui/aomi/fact";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { toneText } from "@/ui/aomi/status-pill";
import {
  BackToHoldings,
  DetailColumns,
  DetailSection,
  DetailSheet,
  Figures,
  Hero,
  MoreDetails,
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
  listedLegs,
  oldest,
  perpPnl,
  positionGroups,
  positionHistory,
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
  Funding,
  Health,
  Lines,
  Liquidation,
  PerpFacts,
  PoolRange,
} from "./position-facts";
import { SheetHistory } from "./sheet-history";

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

/** An asset's yearly rate in a loan, and what that comes to. Collateral that is
 * not lent on never earns; for the rest a missing rate is only unknown. */
function Interest({ leg }: { leg: PortfolioLeg }) {
  const known = leg.rate ?? (leg.role === "collateral" ? 0 : null);
  if (known === null) return "Rate not available";
  if (Math.abs(known) < 0.00005) return "No interest";
  const yearly = (legInterest(leg) ?? 0) * leg.sign;
  return (
    <>
      {rate(known)}
      {Math.abs(yearly) >= 0.005 && (
        <>
          {" · "}
          <span className={toneText[changeTone(yearly)]}>
            {signedUsd(yearly)} a year
          </span>
        </>
      )}
    </>
  );
}

function Assets({
  kind,
  legs,
}: {
  kind: string;
  legs: readonly PortfolioLeg[];
}) {
  const listed = listedLegs(legs);
  const groups = GROUPS.map((group) => ({
    ...group,
    legs: listed
      .filter((leg) => group.roles.includes(leg.role))
      .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)),
  })).filter((group) => group.legs.length);
  if (!groups.length)
    return (
      <p className="type-meta text-aomi-muted">No asset breakdown available.</p>
    );
  return groups.map(({ title, roles, legs }) => {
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
      >
        <Holdings
          shared={whole && kind !== "perp"}
          label={title}
          items={legs.map((leg, i) => ({
            key: String(i),
            mark: <LegMark leg={leg} className="size-5 shrink-0" />,
            name: legSymbol(leg),
            usd: leg.usd,
            subtitle: [legAmount(leg), kind === "perp" && legLabel(kind, leg)]
              .filter(Boolean)
              .join(" · "),
            note: kind === "lending" ? <Interest leg={leg} /> : undefined,
          }))}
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
  wallets: inView,
  onAsk,
  onSeeAll,
  onClose,
}: {
  group: PositionGroup;
  names: ReadonlyMap<string, string>;
  details: LoadDetails;
  /** The wallets in view, for its transactions. */
  wallets: readonly PortfolioWalletInfo[];
  onAsk: AskPosition;
  /** Opens the History tab on a search, for one wallet when one is picked. */
  onSeeAll: (search: string, walletId?: string) => void;
  onClose: () => void;
}) {
  const { wallets } = group;
  const first = wallets[0];
  // A refresh can remove a wallet. Never silently switch the action target.
  const [selected, setSelected] = useState<{
    key: string;
    walletId?: string;
  } | null>(
    wallets.length === 1
      ? { key: first.position.key, walletId: first.wallet.id }
      : null,
  );
  const member = wallets.find((row) => row.position.key === selected?.key);
  const picked = !!selected && (!member || wallets.length > 1);
  // A refresh can add a holder beside the only one, which stays picked.
  const pickedWallet = picked ? selected.walletId : undefined;
  const rows = member ? [member] : wallets;
  const ask: AskPosition = (targets, text) =>
    onAsk(targets, text, member ? pickedWallet : undefined);

  // A pool, a vault or a loan is one market; its yield is every wallet's.
  const { key, kind } = first.position;
  const readDetails = useCallback(
    (span: PriceHistorySpan) => details(key, span),
    [key, details],
  );
  const read = useSpanRead(YIELDING.includes(kind) ? readDetails : null);

  const scope = positionHistory(first.position, names);
  const shown = member ? positionGroups([member])[0]! : group;
  const facts = (
    <PositionDetails
      group={shown}
      listed={!!scope || wallets.length > 1}
      names={names}
      facts={read.last}
    />
  );
  return (
    <DetailSheet
      kind="position"
      mark={<PositionMarkIcon row={first} className="size-6 shrink-0" />}
      title={<Title position={first.position} names={names} />}
      description={
        <PositionDescription position={first.position} names={names} />
      }
      details={scope && facts}
      picked={picked ? selected.key : undefined}
      onAsk={selected && !member ? undefined : () => ask(rows)}
      actions={positionActions(rows, ask)}
      onClose={onClose}
    >
      <PositionBody
        all={group}
        group={shown}
        picked={picked ? selected.key : undefined}
        read={read}
        recent={
          scope ? (
            <SheetHistory
              scope={scope}
              wallets={inView}
              picked={pickedWallet}
              sole={wallets.length === 1 ? first.wallet.id : undefined}
              onSeeAll={() => onSeeAll(scope.search, pickedWallet)}
              onClose={onClose}
            />
          ) : (
            facts
          )
        }
        listed={!!scope}
        back={
          picked && (
            <BackToHoldings onBack={() => setSelected(null)}>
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
        onPick={(key, walletId) =>
          setSelected(picked && key === selected.key ? null : { key, walletId })
        }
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
      {name} <span className="type-body text-aomi-muted">{id}</span>
    </>
  );
}

function PositionBody({
  all,
  group,
  picked,
  read,
  recent,
  listed,
  back,
  onPick,
}: {
  /** The market in every wallet, which the second column describes. */
  all: PositionGroup;
  /** What the first column shows: all of it, or one wallet's. */
  group: PositionGroup;
  picked?: string;
  read: ReturnType<typeof useSpanRead<PortfolioDetails>>;
  /** What ends the second column: its transactions, or its facts. */
  recent: ReactNode;
  /** Names the wallet in the list even when it is the only one. */
  listed: boolean;
  back: ReactNode;
  onPick: (key: string, walletId: string) => void;
}) {
  const { wallets, legs, usd } = group;
  const [row] = wallets;
  const { position } = row;
  const { kind, range } = position;
  const one = wallets.length === 1;
  const several = all.wallets.length > 1;

  const facts = read.last;
  // A span can answer without a yield. What another span said still holds.
  const [known, setKnown] = useState(facts?.yield);
  if (facts?.yield && facts.yield !== known) setKnown(facts.yield);
  const yields = facts?.yield ?? known;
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

  const side = (roles: string[], of = legs) =>
    of.filter((leg) => roles.includes(leg.role) && leg.raw !== "0");
  const held = side(["underlying", "staked"]);
  const assets = (of: readonly PortfolioLeg[]) => (
    <Assets kind={kind} legs={of} />
  );
  // The first column pictures the position; its assets stand beside that, or
  // in its place when there is no picture.
  const special = charted || !!perp || !!prices || claims;
  // One asset and its amount are named beside the value already.
  const named = charted && held.length === 1 ? held[0] : undefined;
  const beside =
    perp || claims
      ? []
      : named
        ? side(EARNED, all.legs)
        : special
          ? all.legs
          : [];
  // One wallet's assets take the place of the chart, which is the same for all.
  const swapped = several && one && charted && !named;

  const main = (() => {
    if (claim && claims) {
      const [now, later] = [legsUsd(claim.ready), legsUsd(claim.waiting)];
      const shown = claim.ready.length ? claim.ready : claim.waiting;
      const value = claim.ready.length ? now : later;
      return (
        <Hero
          label={
            back || (claim.ready.length ? "Ready to claim" : "Still waiting")
          }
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
          back ||
          (kind === "vault"
            ? "Deposited value"
            : position.perp
              ? "Position equity"
              : "Net position")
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
  const safety = factor != null && (
    <Health factor={factor}>
      <div className="divide-aomi-border-soft divide-y tabular-nums">
        {liquidation && <Liquidation {...liquidation} />}
        {health?.debt_to_supply != null && (
          <Fact label="Debt / supply">
            {formatPercent(health.debt_to_supply)}
          </Fact>
        )}
      </div>
    </Health>
  );
  // A refresh can take the picked wallet away. The others' amounts are not its.
  const gone =
    !!picked && !all.wallets.some(({ position }) => position.key === picked);
  return (
    <DetailColumns
      picked={picked}
      aside={
        <>
          {(listed || several || gone) && (
            <DetailSection title="Where you hold it">
              <Holdings
                label="Where you hold it"
                picked={picked}
                items={all.wallets.map((held) => {
                  const state = positionState(held.position);
                  const own = held.position.legs.filter(
                    (leg) => leg.sign !== 0 && leg.raw !== "0",
                  );
                  return {
                    key: held.position.key,
                    mark: <WalletMark holder={held} />,
                    name: holderName(held),
                    usd: held.position.usd,
                    // Alone, its state and amount stand beside the value.
                    subtitle: !several ? undefined : state ? (
                      <span className={toneText[state.tone]}>{state.text}</span>
                    ) : own.length === 1 ? (
                      legAmount(own[0]!)
                    ) : undefined,
                    onSelect:
                      several || gone
                        ? () => onPick(held.position.key, held.wallet.id)
                        : undefined,
                  };
                })}
              />
            </DetailSection>
          )}
          {!several && safety}
          {beside.length > 0 && assets(beside)}
          {facts?.backing && <Backing backing={facts.backing} />}
          {position.perp && <Funding perp={position.perp} />}
          {recent}
        </>
      }
    >
      {gone ? (
        <Hero label={back} value={formatUsd(0)} />
      ) : (
        <>
          {main}
          {usd === null && one && <Unpriced position={position} />}
          {charted && !swapped && (
            <HistoryBlock
              read={read}
              points={read.shown?.value.yield?.points ?? []}
              now={yields ? rate(yields.rate) : read.loading && <LoadingLine />}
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
          {(!special || swapped) && assets(legs)}
          {several && safety}
          {!swapped && YIELDING.includes(kind) && (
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
        </>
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
  listed,
  names,
  facts,
}: {
  group: PositionGroup;
  /** The wallets have a list of their own. */
  listed: boolean;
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
  return (
    <DetailSection title="Details">
      <div className="divide-aomi-border-soft divide-y tabular-nums">
        {!listed && <WalletFact holder={row} />}
        {perp && exchange && (
          <Fact label="Exchange">
            <PackageLabel id={position.package} names={names} />
          </Fact>
        )}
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
          <MoreDetails>
            <div className="divide-aomi-border-soft border-aomi-border-soft divide-y border-t">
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
          </MoreDetails>
        )}
      </div>
    </DetailSection>
  );
}
