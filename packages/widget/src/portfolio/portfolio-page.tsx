"use client";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { SectionTabs } from "@/ui/aomi/section-tabs";

import { ServiceMark, serviceName } from "@/icons/service-mark";
import { MarkStack } from "@/icons/mark-stack";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tokenChainLabel, shortAddress } from "@aomi-labs/client";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { cn } from "@/lib/cn";
import {
  ArrowClockwiseIcon,
  ArrowDownIcon,
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CheckIcon,
  ChartPieSliceIcon,
  CoinsIcon,
  CurrencyCircleDollarIcon,
  EyeIcon,
  EyeSlashIcon,
  ShieldWarningIcon,
  SlidersHorizontalIcon,
  InfoIcon,
  CircleNotchIcon,
  ListBulletsIcon,
  SquaresFourIcon,
  StackIcon,
  WarningCircleIcon,
  WarningOctagonIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useFrameNavigation } from "@/frame/navigation";
import { aomiButton, AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { ListGroup } from "@/ui/aomi/list-group";
import { EntityOptions } from "@/ui/aomi/entity-picker";
import { PillDropdown, PillMenu } from "@/ui/aomi/pill-dropdown";
import { SectionHeader } from "@/ui/aomi/section-header";

import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { BrandMark } from "@/account/account-management/controls";
import {
  HoldingsFilter,
  allHoldings,
  holdingOptions,
  type Filters,
} from "./holdings-filter";
import { usePortfolio } from "./portfolio-context";
import {
  ago,
  chainProgress,
  chainValues,
  coverageSummary,
  coverageDetails,
  FIRST_SHOWN,
  hasHoldings,
  kindLabel,
  inventoryCounts,
  detailAmount,
  perpMarket,
  serviceKey,
  positionAmount,
  portfolioView,
  positionState,
  positionTitle,
  readingText,
  chainReading,
  tokensChecking,
  responseWallets,
  shownSplit,
  walletTotals,
  type InventoryCounts,
  type ChainValue,
  activeLeg,
  type PortfolioView,
  type PositionGroup,
  positionGroups,
  type TokenGroup,
} from "./model";
import {
  formatUsd,
  plural,
  walletTitle,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import {
  ChainLabel,
  chainMark,
  placeName,
  placeMark,
  WalletLabel,
  GroupMark,
  Change,
  GroupChains,
  GroupWallets,
  groupAmount,
  PositionMarkIcon,
  PositionHeading,
  PerpPnl,
  KindIcon,
  PositionTile,
  PortfolioSummary,
  ShowMoreButton,
  SkeletonRow,
  TokenTile,
  toneText,
} from "./parts";
import { HiddenTokensSheet, type HiddenTab } from "./hidden-tokens-sheet";
import { MarketSheet } from "./position-sheet";
import { TokenSheet } from "./token-sheet";
import { accountReference } from "./service-reference";

type Layout = "cards" | "ledger";
type Section = "All" | "Tokens" | "Positions";

const PAGE_LAYOUT =
  "mx-auto flex w-full max-w-[60rem] flex-col gap-6 px-4 pb-16 pt-6 md:px-8 md:pt-8";
const TOKEN_GRID =
  "@[34rem]:grid-cols-2 @[52rem]:grid-cols-3 grid grid-cols-1 gap-3";

export function PortfolioPage() {
  const portfolio = usePortfolio();
  const { data, status } = portfolio;
  // Keep the entire first paint together. Subsequent refreshes leave the
  // controls, filters and current holdings in place.
  const [revealed, setRevealed] = useState(false);
  const hasSnapshot = status === "ready" && !!data;
  const ready =
    hasSnapshot &&
    (!portfolio.updating || portfolio.refreshFailed || hasHoldings(data));
  useEffect(() => {
    if (revealed || !hasSnapshot) return;
    if (ready) {
      setRevealed(true);
      return;
    }
    // Bound the wait for an empty first result while discovery continues.
    const timer = setTimeout(() => setRevealed(true), 30_000);
    return () => clearTimeout(timer);
  }, [revealed, ready, hasSnapshot]);
  if (!revealed && !ready && status !== "failed") return <LoadingSections />;
  return <PortfolioContents />;
}

/** A stored response can age even if the next poll is unchanged. */
function useObservationWarnings(view: PortfolioView | null) {
  const [, tick] = useState(0);
  const now = Math.floor(Date.now() / 1000);
  let next = Infinity;
  const warnings = (view?.observations ?? []).flatMap(
    ({ wallet, address, observation }) => {
      const { state, fresh_until } = observation;
      if (
        (state === "fresh" || state === "confirmed_zero") &&
        fresh_until != null &&
        fresh_until >= now
      ) {
        next = Math.min(next, fresh_until + 1);
        return [];
      }
      const reason =
        state === "unsupported"
          ? "Holdings unavailable"
          : state === "partial"
            ? "Partial wallet data"
            : "Stale wallet data";
      return [
        {
          address,
          text: reason + " for " + (wallet.name || shortAddress(address)),
        },
      ];
    },
  );
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      Math.max(0, next * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [next]);
  return warnings;
}

function PortfolioContents() {
  const portfolio = usePortfolio();
  const { data, status, packageNames } = portfolio;
  const [filter, setFilter] = useState(allHoldings);
  const [layout, setLayout] = useState<Layout>("cards");
  const [section, setSection] = useState<Section>("All");
  const [opened, setOpened] = useState<string | null>(null);
  const [openedToken, setOpenedToken] = useState<string | null>(null);
  const [hiddenTab, setHiddenTab] = useState<HiddenTab | null>(null);
  // Keep the list of choices stable while filters narrow the results.
  const all = useMemo(
    () => (data ? portfolioView(data, portfolio.wallets, allHoldings) : null),
    [data, portfolio.wallets],
  );
  const options = useMemo(
    () => holdingOptions(all, packageNames),
    [all, packageNames],
  );
  const { wallet, chain } = filter;
  const view = useMemo(
    () =>
      data && (wallet !== "all" || chain !== "all")
        ? portfolioView(data, portfolio.wallets, { wallet, chain })
        : all,
    [data, portfolio.wallets, wallet, chain, all],
  );
  const warnings = useObservationWarnings(view);
  const chains = useMemo(() => {
    const values = portfolio.data
      ? chainValues(portfolio.data, portfolio.wallets, filter.wallet)
      : [];
    // A selected location stays listed when switching to an empty wallet.
    return filter.chain === "all" ||
      values.some((chain) => chain.chain === filter.chain)
      ? values
      : [
          ...values,
          {
            chain: filter.chain,
            usd: 0,
            location: portfolio.data?.wallets
              .flatMap((wallet) => wallet.services ?? [])
              .find((s) => serviceKey(s.location) === filter.chain)?.location,
          },
        ];
  }, [filter.chain, filter.wallet, portfolio.data, portfolio.wallets]);
  const shownWallets = useMemo(
    () => (data ? responseWallets(data, portfolio.wallets) : portfolio.wallets),
    [data, portfolio.wallets],
  );
  const totals = useMemo(
    () => (data ? walletTotals(data, portfolio.wallets) : new Map()),
    [data, portfolio.wallets],
  );
  const counts = view ? inventoryCounts(view.chains) : null;
  const scopedWallets = shownWallets.filter(
    (wallet) => filter.wallet === "all" || filter.wallet === wallet.id,
  );
  const openToken = (group: TokenGroup) => setOpenedToken(group.group);
  const markets = useMemo(() => positionGroups(view?.positions ?? []), [view]);
  const openPosition = (market: PositionGroup) => setOpened(market.group);
  const openedMarket = markets.find((market) => market.group === opened);
  const openedGroup = view?.tokens.find((group) => group.group === openedToken);
  // Which wallets hold a token is said only when more than one is in view.
  const manyWallets = filter.wallet === "all" && shownWallets.length > 1;
  const hiddenStart =
    (["unverified", "spam", "hidden"] as const).find((tab) => counts?.[tab]) ??
    (view?.dust ? "dust" : null);
  const showHidden = hiddenStart ? () => setHiddenTab(hiddenStart) : undefined;
  const onFilter = (next: Filters) => {
    setFilter(next);
    setSection("All");
  };
  const narrowed =
    filter.position !== "all" ||
    filter.token !== "all" ||
    filter.protocol !== "all";
  const matchingTokens =
    filter.position !== "all" || filter.protocol !== "all"
      ? []
      : (view?.tokens ?? []).filter(
          (group) => filter.token === "all" || group.group === filter.token,
        );
  const matchingMarkets = markets.filter(({ wallets, legs, group }) => {
    if (filter.position !== "all" && filter.position !== group) return false;
    const p = wallets[0].position;
    return (
      (filter.protocol === "all" || p.package === filter.protocol) &&
      (filter.token === "all" ||
        legs.some(
          (leg) =>
            activeLeg(p, leg) && options.tokenId(p, leg) === filter.token,
        ))
    );
  });
  const tokens = section === "Positions" ? [] : matchingTokens;
  const positions = section === "Tokens" ? [] : matchingMarkets;
  const subtotal = (items: Holding[], total: number | null) => {
    const usd = narrowed ? shownSplit(items, 0, holdingUsd).usd : total;
    if (
      usd === null &&
      items.some((item) =>
        "legs" in item
          ? item.wallets[0].position.location
          : item.serviceRows.length,
      )
    )
      return null;
    return usd === null ? "Not priced" : formatUsd(usd);
  };
  const listKey = JSON.stringify(filter);

  return (
    <div
      data-testid="portfolio-page"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
    >
      <div className={PAGE_LAYOUT}>
        <PageHeader
          warnings={warnings}
          view={view}
          hidden={counts}
          wallets={shownWallets}
          totals={totals}
          filter={filter}
          chains={chains}
          onFilter={onFilter}
          onOpenHidden={setHiddenTab}
        />
        {view && !narrowed && section === "All" && view.accounts.length > 0 && (
          <AccountBalances view={view} manyWallets={manyWallets} />
        )}
        {view &&
        (view.tokens.length ||
          view.positions.length ||
          narrowed ||
          filter.chain !== "all" ||
          filter.wallet !== "all") ? (
          <ViewBar
            filters={
              <HoldingsFilter
                options={options}
                wallets={shownWallets}
                chains={chains}
                value={filter}
                onChange={onFilter}
              />
            }
            tokenCount={matchingTokens.length}
            positionCount={matchingMarkets.length}
            section={section}
            onSection={setSection}
            layout={layout}
            onLayout={setLayout}
            onHidden={showHidden}
          />
        ) : null}
        {status === "failed" && !data ? (
          <EmptyState
            icon={<WarningCircleIcon />}
            title="Couldn't read your portfolio"
            description="Nothing is stored for these wallets yet and the read failed. Try again in a moment."
            action={
              <AomiButton
                onClick={() => portfolio.refresh()}
                disabled={!portfolio.canRefresh}
              >
                Try again
              </AomiButton>
            }
          />
        ) : !view ? null : !view.tokens.length && !view.positions.length ? (
          view.accounts.length ? null : (
            <EmptyPortfolio
              incomplete={warnings.length > 0}
              wallets={scopedWallets}
              view={view}
            />
          )
        ) : !tokens.length && !positions.length ? (
          <p className="text-aomi-muted type-meta text-center">
            {section === "All"
              ? "No holdings match these filters."
              : "No " + section.toLowerCase() + " in this view."}
          </p>
        ) : layout === "ledger" ? (
          <Ledger
            key={listKey}
            tokens={tokens}
            positions={positions}
            names={packageNames}
            manyWallets={manyWallets}
            onToken={openToken}
            onPosition={openPosition}
          />
        ) : (
          <>
            {tokens.length > 0 ? (
              <section
                data-testid="portfolio-tokens"
                className="flex flex-col gap-3"
              >
                <SectionHeader
                  title="Tokens"
                  size="page"
                  count={tokens.length}
                  action={
                    <span className="text-aomi-muted type-meta tabular-nums">
                      {subtotal(
                        tokens,
                        view.hasPricedToken ? view.tokensTotal : null,
                      )}
                    </span>
                  }
                />
                <ShowAll
                  key={listKey}
                  items={tokens}
                  first={FIRST_SHOWN.cards.tokens}
                  usd={(group) => group.usd}
                  mark={holdingMark}
                >
                  {(groups, expanded) => (
                    <HoldingCards
                      expanded={expanded}
                      label="All tokens"
                      className={TOKEN_GRID}
                    >
                      {groups.map((group) => (
                        <TokenTile
                          key={group.group}
                          group={group}
                          manyWallets={manyWallets}
                          onOpen={() => openToken(group)}
                        />
                      ))}
                    </HoldingCards>
                  )}
                </ShowAll>
              </section>
            ) : null}
            {positions.length > 0 ? (
              <section
                data-testid="portfolio-positions"
                className="flex flex-col gap-3"
              >
                <SectionHeader
                  title="Positions"
                  size="page"
                  count={positions.length}
                  action={
                    <span className="text-aomi-muted type-meta tabular-nums">
                      {subtotal(
                        positions,
                        view.hasPricedPosition ? view.positionsTotal : null,
                      )}
                    </span>
                  }
                />
                <ShowAll
                  key={listKey}
                  items={positions}
                  first={FIRST_SHOWN.cards.positions}
                  usd={holdingUsd}
                  mark={holdingMark}
                >
                  {(rows, expanded) => (
                    <HoldingCards
                      expanded={expanded}
                      label="All positions"
                      className="flex flex-col gap-3"
                    >
                      {rows.map((market) => (
                        <PositionTile
                          key={market.group}
                          group={market}
                          names={packageNames}
                          manyWallets={manyWallets}
                          onOpen={() => openPosition(market)}
                          onAsk={() =>
                            void portfolio.ask(
                              market.wallets,
                              undefined,
                              filter.wallet,
                            )
                          }
                        />
                      ))}
                    </HoldingCards>
                  )}
                </ShowAll>
              </section>
            ) : null}
          </>
        )}
        {showHidden && (
          <button
            type="button"
            onClick={showHidden}
            className="type-meta text-aomi-muted hover:text-aomi-fg inline-flex items-center gap-2 self-start py-1"
          >
            <EyeSlashIcon aria-hidden className="size-4" /> Hidden tokens
          </button>
        )}
      </div>
      {openedGroup ? (
        <TokenSheet
          key={openedGroup.group}
          group={openedGroup}
          balancesAt={view?.updatedAt ?? null}
          history={portfolio.history}
          onClose={() => setOpenedToken(null)}
          onAccount={
            portfolio.inspectService &&
            ((row) => {
              setOpenedToken(null);
              portfolio.inspectService?.(accountReference(row));
            })
          }
          onAsk={(group, text, walletId) => {
            setOpenedToken(null);
            void portfolio.ask(group, text, walletId ?? filter.wallet);
          }}
        />
      ) : null}
      {openedMarket ? (
        <MarketSheet
          key={openedMarket.group}
          group={openedMarket}
          names={packageNames}
          onClose={() => setOpened(null)}
          onAsk={(rows, text, walletId) => {
            setOpened(null);
            void portfolio.ask(rows, text, walletId ?? filter.wallet);
          }}
        />
      ) : null}
      {hiddenTab && view && counts ? (
        <HiddenTokensSheet
          initialTab={hiddenTab}
          inventory={{
            wallets: scopedWallets,
            chain: filter.chain,
            counts,
            inventory: portfolio.inventory,
            chooseToken: portfolio.chooseToken,
          }}
          dustTokens={view.dustTokens}
          dustPositions={view.dustPositions}
          names={packageNames}
          onClose={() => setHiddenTab(null)}
        />
      ) : null}
    </div>
  );
}

/** Fade only the edges with more cards beyond them. Keep the toggle outside. */
function HoldingCards({
  label,
  className,
  expanded,
  children,
}: {
  label: string;
  className: string;
  expanded: boolean;
  children: ReactNode;
}) {
  const viewport = useScrollEdges<HTMLDivElement>(expanded);
  return (
    <div
      ref={viewport}
      role={expanded ? "region" : undefined}
      aria-label={expanded ? label : undefined}
      tabIndex={expanded ? 0 : undefined}
      className={
        expanded
          ? "-m-1 max-h-[min(70dvh,30rem)] scroll-py-10 overflow-y-auto p-1"
          : undefined
      }
    >
      <div className={className}>{children}</div>
    </div>
  );
}

/**
 * A section's first items, then "Show N more · $value" with the hidden
 * items' first three marks (one per distinct mark); opened, every item and
 * "Show fewer" at the end. The count and value cover exactly what is hidden.
 */
function ShowAll<T>({
  items,
  first,
  usd,
  mark,
  children,
}: {
  items: T[];
  first: number;
  usd: (item: T) => number | null;
  mark: (item: T) => { key: string; node: ReactNode };
  children: (shown: T[], expanded: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const split = shownSplit(items, first, usd);
  const marks = new Map<string, ReactNode>();
  for (const item of split.rest) {
    if (marks.size === 3) break;
    const { key, node } = mark(item);
    if (!marks.has(key)) marks.set(key, node);
  }
  return (
    <>
      {children(open ? items : split.first, open && split.rest.length > 0)}
      {split.rest.length ? (
        <div ref={anchor}>
          <ShowMoreButton
            open={open}
            count={split.rest.length}
            usd={split.usd}
            marks={[...marks.values()]}
            onToggle={() => {
              setOpen(!open);
              // Closing a long list keeps the button where the eye is.
              if (open)
                requestAnimationFrame(() =>
                  anchor.current?.scrollIntoView?.({ block: "nearest" }),
                );
            }}
          />
        </div>
      ) : null}
    </>
  );
}

const isEmpty = (view: PortfolioView) =>
  view.accounts.length === 0 &&
  view.tokens.length === 0 &&
  view.positions.length === 0 &&
  view.dust === 0 &&
  !view.chains.some(
    (chain) =>
      chain.unverified_count ||
      chain.suspected_spam_count ||
      chain.hidden_count,
  );

const stillReading = (view: PortfolioView) => view.chains.some(chainReading);

/** Account values are independent of their component tokens and exposures. */
function AccountBalances({
  view,
  manyWallets,
}: {
  view: PortfolioView;
  manyWallets: boolean;
}) {
  const { inspectService } = usePortfolio();
  return (
    <ul
      aria-label="Account balances"
      className="divide-aomi-border-soft divide-y"
    >
      {view.accounts.map(({ location, account, wallet, address, coverage }) => (
        <li key={[serviceKey(location), address, account.id].join("/")}>
          <button
            type="button"
            className="type-meta hover:bg-aomi-fill-hover rounded-control flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
            onClick={() =>
              inspectService?.(accountReference({ location, account, address }))
            }
          >
            <span className="flex items-center gap-2">
              <ServiceMark location={location} className="size-4" />
              <span>{serviceName(location)}</span>
              {account.label && (
                <span className="text-aomi-muted">{account.label}</span>
              )}
              {manyWallets && <WalletLabel wallet={wallet} />}
            </span>
            <span className="text-aomi-muted flex flex-wrap gap-x-3 tabular-nums">
              {coverage === "failed" && (
                <span className="text-aomi-warning-ink">Last read</span>
              )}
              {account.equity_usd != null && (
                <span>
                  <span className="text-aomi-fg">
                    {formatUsd(Number(account.equity_usd))}
                  </span>{" "}
                  {account.unpriced ? "known net" : "net"}
                </span>
              )}
              {account.available_usd != null && (
                <span>
                  {formatUsd(Number(account.available_usd))} available
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PageHeader({
  warnings,
  view,
  hidden,
  chains,
  wallets,
  totals,
  filter,
  onFilter,
  onOpenHidden,
}: {
  view: PortfolioView | null;
  warnings: ReturnType<typeof useObservationWarnings>;
  hidden: InventoryCounts | null;
  chains: ChainValue[];
  wallets: PortfolioWalletInfo[];
  totals: Map<string, number>;
  filter: Filters;
  onFilter: (filter: Filters) => void;
  onOpenHidden: (tab: HiddenTab) => void;
}) {
  const portfolio = usePortfolio();
  const busy =
    portfolio.updating ||
    portfolio.status === "loading" ||
    !!(view && !portfolio.refreshFailed && stillReading(view));
  const incomplete =
    view &&
    (warnings.length > 0 ||
      view.unpriced > 0 ||
      view.failedServices.length > 0 ||
      view.chains.some((chain) => chain.coverage !== "full"));
  const tests = view?.accounts.some(
    ({ location }) => location.network !== "mainnet",
  );
  const places = chains.some((c) => c.location);
  const unknown =
    view &&
    !view.hasPricedToken &&
    !view.hasPricedPosition &&
    !view.accounts.some(({ account }) => account.usd !== null) &&
    (tests || incomplete || portfolio.updating || portfolio.refreshFailed);
  const picked = chains.find((chain) => chain.chain === filter.chain);
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-1 md:flex-1">
        <div className="text-aomi-muted type-meta flex items-center gap-1">
          <span>{incomplete ? "Known net worth" : "Net worth"}</span>
          {view && hidden ? (
            <BalanceDetails view={view} hidden={hidden} onOpen={onOpenHidden} />
          ) : null}
        </div>
        <div className="flex min-w-0 items-center gap-2">
          {view && !unknown ? (
            <span
              data-testid="portfolio-total"
              className="type-amount min-w-0 break-words tabular-nums"
            >
              {formatUsd(view.net)}
            </span>
          ) : portfolio.status === "failed" || (unknown && !busy) ? (
            <span className="type-amount text-aomi-muted">–</span>
          ) : (
            <LoadingLine className="my-1.5 h-8 w-40" />
          )}
          <button
            type="button"
            aria-label="Refresh portfolio"
            aria-busy={busy}
            title={
              busy
                ? "Refreshing balances"
                : portfolio.canRefresh
                  ? "Read your wallets again"
                  : "Refreshed moments ago"
            }
            disabled={!portfolio.canRefresh}
            onClick={() => portfolio.refresh()}
            className={cn(
              aomiButton({ variant: "ghost", size: "icon-sm" }),
              "text-aomi-muted size-7 shrink-0 disabled:opacity-100",
            )}
          >
            {busy ? (
              <CircleNotchIcon className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <ArrowClockwiseIcon className="size-4" />
            )}
          </button>
        </div>
        {view && <PortfolioSummary totals={view.breakdown} />}
        {warnings.map(({ address, text }) => (
          <p
            key={address}
            role="status"
            title={address}
            className="type-meta text-aomi-warning-ink"
          >
            {text}
          </p>
        ))}
        {tests && (
          <p className="type-meta text-aomi-muted">
            Testnet balances are excluded from net worth.
          </p>
        )}
        {view && view.failedServices.length > 0 && (
          <p className="type-meta text-aomi-warning-ink">
            Couldn’t refresh{" "}
            {[...new Set(view.failedServices.map(serviceName))].join(", ")}.
          </p>
        )}
        {view && view.unpricedDebt > 0 ? (
          <p className="type-meta text-aomi-danger">
            {plural(view.unpricedDebt, "position")} with unpriced debt
          </p>
        ) : null}
        {portfolio.refreshFailed && view ? (
          <p className="type-meta text-aomi-danger">
            Refresh failed, showing the last read
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 md:max-w-1/2 md:shrink-0 md:justify-end">
        <WalletSwitcher
          wallets={wallets}
          totals={totals}
          value={filter.wallet}
          onChange={(wallet) => onFilter({ ...filter, wallet })}
        />
        {chains.length > 1 || picked ? (
          <PillDropdown
            label={places ? "Filter by location" : "Filter by chain"}
            searchLabel={places ? "locations" : "chains"}
            align="end"
            value={filter.chain}
            onChange={(chain) => onFilter({ ...filter, chain })}
            trigger={
              picked ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  {placeMark(picked)}
                  <span className="truncate">{placeName(picked)}</span>
                </span>
              ) : (
                <span className="flex min-w-0 items-center gap-1.5">
                  <MarkStack marks={chains.map(placeMark)} />
                  <span className="truncate max-sm:sr-only">
                    {places ? "All locations" : "All chains"}
                  </span>
                </span>
              )
            }
            options={[
              {
                id: "all",
                label: places ? "All locations" : "All chains",
                leading: <StackIcon aria-hidden className="size-4 shrink-0" />,
                count: chainUsd(
                  chains.reduce((sum, chain) => sum + chain.usd, 0),
                ),
              },
              ...chains.map((place) => ({
                id: place.chain,
                label: placeName(place),
                leading: placeMark(place),
                count:
                  place.location && place.location.network !== "mainnet"
                    ? undefined
                    : chainUsd(place.usd),
              })),
            ]}
          />
        ) : null}
      </div>
    </header>
  );
}

/** A chain's value in the filter: whole dollars from $100, else cents. */
const chainUsd = (usd: number) => formatUsd(usd, usd >= 100);

function BalanceDetails({
  view,
  hidden,
  onOpen,
}: {
  view: PortfolioView;
  hidden: InventoryCounts;
  onOpen: (tab: HiddenTab) => void;
}) {
  const [open, setOpen] = useState(false);
  const categories: {
    icon: IconComponent;
    title: string;
    count: number;
    tab?: HiddenTab;
  }[] = [
    {
      icon: CurrencyCircleDollarIcon,
      title: "Not priced",
      count: view.unpriced,
    },
    {
      icon: ShieldWarningIcon,
      title: "Unverified",
      count: hidden.unverified,
      tab: "unverified",
    },
    {
      icon: WarningOctagonIcon,
      title: "Suspected spam",
      count: hidden.spam,
      tab: "spam",
    },
    {
      icon: EyeSlashIcon,
      title: "Hidden by you",
      count: hidden.hidden,
      tab: "hidden",
    },
    {
      icon: CoinsIcon,
      title: "Under $0.01",
      count: view.dust,
      tab: "dust",
    },
  ];
  const rows = categories.filter(({ count }) => count > 0);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Balance details"
        className="aomi-icon-trigger text-aomi-muted size-5"
      >
        <InfoIcon aria-hidden className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Balance details"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        collisionPadding={8}
        className="max-h-[min(70dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-1.5"
      >
        <div className="px-2.5 py-2">
          <div className="type-row mb-1">Balance details</div>
          <FreshnessLine view={view} />
        </div>
        {rows.length > 0 && (
          <ul className="border-aomi-border-soft mt-1 border-t pt-1">
            {rows.map(({ icon: Icon, title, count, tab }, index) => {
              const inner = (
                <>
                  <Icon
                    aria-hidden
                    className="text-aomi-muted size-4 shrink-0"
                  />
                  <span className="flex flex-1 items-center justify-between gap-2">
                    {title}
                    <span className="tabular-nums">
                      {count.toLocaleString("en-US")}
                    </span>
                  </span>
                  {tab ? (
                    <CaretRightIcon
                      aria-hidden
                      className="text-aomi-muted size-3"
                    />
                  ) : (
                    <span className="size-3" />
                  )}
                </>
              );
              const row =
                "type-meta text-aomi-fg flex min-h-9 w-full items-center gap-2.5 px-2.5 text-left";
              return (
                <li key={title}>
                  {(index === 0 || tab === "dust") && (
                    <div className="type-label text-aomi-muted px-2.5 pt-1.5 pb-0.5">
                      {tab === "dust"
                        ? "Included in total"
                        : "Excluded from total"}
                    </div>
                  )}
                  {tab ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpen(tab);
                      }}
                      className={cn("aomi-menu-row", row)}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div className={row}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function FreshnessLine({ view }: { view: PortfolioView }) {
  const { updating, refreshFailed } = usePortfolio();
  const { balancesAt, quotedAt, chains } = view;
  const coverage = coverageSummary(chains);
  const progress = chainProgress(chains);
  const reading = refreshFailed ? null : readingText(progress);
  const checking = tokensChecking(chains);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const marks = reading ? progress.reading : coverage.chains;
  const status = reading ?? coverage.text;
  const checks =
    !refreshFailed && checking > 0 ? (
      <div data-testid="portfolio-checking" className="mt-1 tabular-nums">
        Checking {checking.toLocaleString("en-US")} more{" "}
        {checking === 1 ? "token" : "tokens"}…
      </div>
    ) : null;
  const times = [
    balancesAt && "Oldest successful balance read " + ago(balancesAt, now),
    quotedAt && "Oldest price " + ago(quotedAt, now),
  ].filter(Boolean);
  return (
    <div className="type-meta text-aomi-muted">
      {times.length > 0 && (
        <div className="type-label font-normal">{times.join(" · ")}</div>
      )}
      {status ? (
        <details className="group mt-1">
          <summary className="aomi-menu-row -mx-2.5 flex min-h-9 cursor-pointer list-none items-center gap-2 px-2.5 [&::-webkit-details-marker]:hidden">
            {marks.length > 0 && <MarkStack marks={marks.map(chainMark)} />}
            <span
              data-testid="portfolio-freshness"
              className={cn("flex-1", !reading && toneText[coverage.tone])}
            >
              {status}
            </span>
            <CaretDownIcon
              aria-hidden
              className="size-3 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          {checks}
          <CoverageDetails selected={chains} />
        </details>
      ) : (
        checks
      )}
      {!status && !checks && updating && (
        <div data-testid="portfolio-freshness" className="mt-1">
          Updating…
        </div>
      )}
    </div>
  );
}

function CoverageDetails({ selected }: { selected: PortfolioView["chains"] }) {
  const chains = coverageDetails(selected);
  return (
    <ul className="border-aomi-border-soft mt-1 border-t pt-1">
      {chains.map(({ id, label, affected, total, notes, danger }) => (
        <li key={id} className="flex flex-col gap-1 py-1">
          <span className="flex items-center justify-between gap-2">
            <span className="type-meta text-aomi-fg flex min-w-0 items-center gap-1.5 font-medium">
              <ChainLabel chain={id} />
              {affected < total && (
                <span className="text-aomi-muted font-normal">
                  · {affected} of {total} wallets
                </span>
              )}
            </span>
            <span
              className={cn(
                "type-label shrink-0 font-normal",
                danger
                  ? "text-aomi-danger"
                  : label !== "Reading" && "text-aomi-warning-ink",
              )}
            >
              {label}
            </span>
          </span>
          {notes.length > 0 && (
            <span className="text-aomi-muted type-label font-normal break-words">
              {notes.join(" · ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function WalletSwitcher({
  wallets,
  totals,
  value,
  onChange,
}: {
  wallets: PortfolioWalletInfo[];
  totals: Map<string, number>;
  value: string;
  onChange: (wallet: string) => void;
}) {
  const portfolio = usePortfolio();
  const [watching, setWatching] = useState(false);
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const current = wallets.find((wallet) => wallet.id === value);
  const all = [...totals.values()].reduce((sum, total) => sum + total, 0);
  return (
    <PillMenu
      label="Choose wallet"
      align="end"
      contentClassName="max-h-[70dvh] w-80 max-w-[calc(100vw-1rem)]"
      onChange={onChange}
      trigger={
        current ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <BrandMark brand={current.brand ?? "Wallet"} size={14} box={16} />
            <span className={cn("truncate", !current.name && "type-address")}>
              {walletTitle(current)}
            </span>
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            {wallets.length > 1 ? (
              <MarkStack
                marks={[...wallets]
                  .sort(
                    (a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0),
                  )
                  .map((wallet) => (
                    <BrandMark
                      key={wallet.id}
                      brand={wallet.brand ?? "Wallet"}
                      size={12}
                      box={12}
                    />
                  ))}
              />
            ) : null}
            <span
              className={cn("truncate", wallets.length > 1 && "max-sm:sr-only")}
            >
              All wallets
            </span>
          </span>
        )
      }
    >
      {(select) => (
        <>
          <EntityOptions
            label="wallets"
            value={value}
            onChange={select}
            options={[
              {
                id: "all",
                label: "All wallets",
                detail: plural(wallets.length, "wallet"),
                leading: <StackIcon size={16} />,
                trailing: totals.size ? formatUsd(all, true) : "–",
              },
              ...wallets.map((wallet) => ({
                id: wallet.id,
                label: walletTitle(wallet),
                leading: (
                  <BrandMark
                    brand={wallet.brand ?? "Wallet"}
                    size={15}
                    box={24}
                  />
                ),
                detail: wallet.name
                  ? (wallet.agent ? "Agent wallet · " : "") +
                    wallet.addresses.map((a) => shortAddress(a)).join(" · ")
                  : "Tracked address",
                keywords: wallet.addresses.join(" "),
                trailing: (
                  <span className="type-meta tabular-nums">
                    {totals.has(wallet.id)
                      ? formatUsd(totals.get(wallet.id)!, true)
                      : "–"}
                  </span>
                ),
                action: wallet.id.startsWith("watch:") && (
                  <AomiButton
                    variant="ghost"
                    size="icon-sm"
                    title="Stop watching"
                    aria-label={`Stop watching ${walletTitle(wallet)}`}
                    onClick={() => {
                      if (value === wallet.id) onChange("all");
                      portfolio.unwatch(wallet.addresses[0]);
                    }}
                  >
                    <EyeSlashIcon aria-hidden className="size-4" />
                  </AomiButton>
                ),
              })),
            ]}
          />
          <div className="border-aomi-border-soft mt-[5px] border-t pt-[5px]">
            {watching ? (
              <form
                className="flex flex-wrap items-center gap-2 px-2 py-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const validation = portfolio.watch(address);
                  setError(validation);
                  if (validation) return;
                  setAddress("");
                  setWatching(false);
                }}
              >
                <input
                  autoFocus
                  value={address}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    setError(null);
                  }}
                  aria-label="Address to watch"
                  placeholder="0x… or a Solana address"
                  className="border-aomi-border bg-aomi-surface rounded-control type-address h-8 min-w-0 flex-1 border px-2 outline-none"
                />
                <AomiButton type="submit" size="sm" disabled={!address.trim()}>
                  Watch
                </AomiButton>
                {error && (
                  <span
                    role="alert"
                    className="text-aomi-danger type-meta basis-full"
                  >
                    {error}
                  </span>
                )}
              </form>
            ) : (
              <button
                type="button"
                className="aomi-menu-row text-aomi-fg flex min-h-11 w-full items-center gap-2.5 px-2 py-1.5 text-left"
                onClick={() => setWatching(true)}
              >
                <span className="text-aomi-muted flex size-[26px] shrink-0 items-center justify-center">
                  <EyeIcon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="type-meta block font-medium">
                    Watch an address
                  </span>
                  <span className="text-aomi-muted type-label block font-normal">
                    Track balances and positions
                  </span>
                </span>
              </button>
            )}
          </div>
        </>
      )}
    </PillMenu>
  );
}

function ViewBar({
  filters,
  tokenCount,
  positionCount,
  section,
  onSection,
  layout,
  onLayout,
  onHidden,
}: {
  filters: ReactNode;
  tokenCount: number;
  positionCount: number;
  section: Section;
  onSection: (section: Section) => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  onHidden?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const counts = {
    All: tokenCount + positionCount,
    Tokens: tokenCount,
    Positions: positionCount,
  };
  const menuRow =
    "aomi-menu-row type-row flex w-full items-center gap-2.5 px-3 py-2 font-normal";
  return (
    <div className="border-aomi-border flex items-center justify-between gap-1 border-b">
      <SectionTabs
        label="Holdings"
        items={["All", "Tokens", "Positions"]}
        value={section}
        counts={counts}
        onChange={onSection}
      />
      {filters}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label="Portfolio settings"
          title="Portfolio settings"
          className="aomi-icon-trigger text-aomi-muted size-8 shrink-0"
        >
          <SlidersHorizontalIcon className="size-[18px]" />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label="Portfolio settings"
          className="grid w-48 gap-0.5 p-[5px]"
        >
          {(
            [
              ["cards", "Cards", SquaresFourIcon],
              ["ledger", "Ledger", ListBulletsIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              aria-pressed={layout === id}
              className={menuRow}
              onClick={() => {
                onLayout(id);
                setOpen(false);
              }}
            >
              <Icon aria-hidden className="size-4" /> {label}{" "}
              {layout === id && (
                <CheckIcon aria-hidden className="ml-auto size-4" />
              )}
            </button>
          ))}
          {onHidden && (
            <>
              <div className="bg-aomi-border mx-2 my-1 h-px" />
              <button
                type="button"
                className={menuRow}
                onClick={() => {
                  setOpen(false);
                  onHidden();
                }}
              >
                <EyeSlashIcon aria-hidden className="size-4" /> Hidden tokens
              </button>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

type Holding = PositionGroup | TokenGroup;
const holdingUsd = (item: Holding) => item.usd;
const holdingMark = (item: Holding) =>
  "legs" in item
    ? {
        key:
          item.wallets[0].position.icon ??
          "package:" + item.wallets[0].position.package,
        node: <PositionMarkIcon row={item.wallets[0]} className="size-full" />,
      }
    : {
        key: item.icon ?? "symbol:" + item.symbol,
        node: <GroupMark group={item} className="size-full" />,
      };

function Ledger({
  tokens,
  positions,
  names,
  manyWallets,
  onToken,
  onPosition,
}: {
  tokens: TokenGroup[];
  positions: PositionGroup[];
  names: ReadonlyMap<string, string>;
  manyWallets: boolean;
  onToken: (group: TokenGroup) => void;
  onPosition: (row: PositionGroup) => void;
}) {
  const [ascending, setAscending] = useState(false);
  const items = [...tokens, ...positions].sort((a, b) => {
    const x = holdingUsd(a),
      y = holdingUsd(b);
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return ascending ? x - y : y - x;
  });
  const columns = cn(
    ledgerTable.columns,
    manyWallets && "@[47rem]:grid-cols-[1.4fr_1fr_1fr_0.85fr_0.9fr]",
  );
  return (
    <section data-testid="portfolio-ledger" className="-mt-2">
      <div className={cn(columns, ledgerTable.head)}>
        <span>Asset</span>
        <span>Held on</span>
        {manyWallets && <span className="hidden @[47rem]:block">Wallet</span>}
        <span className="text-right">
          {!positions.length
            ? "24h"
            : !tokens.length
              ? "Status"
              : "24h / Status"}
        </span>
        <button
          type="button"
          aria-label="Sort by value"
          className="hover:text-aomi-fg flex items-center justify-end gap-1"
          onClick={() => setAscending(!ascending)}
        >
          Value{" "}
          <ArrowDownIcon
            aria-hidden
            className={cn("size-3", ascending && "rotate-180")}
          />
        </button>
      </div>
      <ShowAll
        items={items}
        first={FIRST_SHOWN.ledger}
        usd={holdingUsd}
        mark={holdingMark}
      >
        {(shown) =>
          shown.map((item) => {
            const isPosition = "legs" in item;
            const position = isPosition ? item.wallets[0].position : null;
            const market = position?.perp && perpMarket(position);
            const location = position?.location;
            const chains = isPosition
              ? position?.chain
                ? [position.chain]
                : []
              : item.chains.map(({ chain }) => chain);
            const state =
              position && item.wallets.length === 1
                ? positionState(position)
                : null;
            const status = position?.perp ? (
              <PerpPnl quote={position.perp} />
            ) : isPosition ? (
              state && (
                <span className={toneText[state.tone]}>{state.text}</span>
              )
            ) : (
              item.usd !== null && <Change percent={item.price?.change_24h} />
            );
            const title = isPosition
              ? positionTitle(item.wallets[0].position, names)
              : item.symbol;
            const value =
              location && position
                ? positionAmount(position)
                : !isPosition && item.serviceRows.length
                  ? groupAmount(item)
                  : item.usd === null
                    ? "Not priced"
                    : formatUsd(item.usd);
            return (
              <button
                type="button"
                key={(isPosition ? "position:" : "token:") + item.group}
                aria-label={"Open " + title}
                onClick={() => (isPosition ? onPosition(item) : onToken(item))}
                className={cn(columns, ledgerTable.row)}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="size-7 shrink-0">
                    {holdingMark(item).node}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="type-row text-aomi-fg line-clamp-2 break-words">
                        {position ? (
                          <PositionHeading position={position} names={names} />
                        ) : (
                          title
                        )}
                      </span>
                      <span
                        className="shrink-0 @[36rem]:hidden"
                        title={
                          location
                            ? serviceName(location)
                            : chains.map(tokenChainLabel).join(", ")
                        }
                      >
                        {location ? (
                          <ServiceMark location={location} className="size-3" />
                        ) : !isPosition && item.serviceRows.length ? (
                          <GroupChains group={item} />
                        ) : chains.length > 1 ? (
                          <MarkStack marks={chains.map(chainMark)} />
                        ) : (
                          chains[0] && chainMark(chains[0])
                        )}
                      </span>
                    </span>
                    {market && position?.perp ? (
                      <span className="flex flex-wrap gap-x-1 tabular-nums">
                        {market.amount != null && (
                          <span>
                            {detailAmount(market.amount)} {market.symbol} ·
                          </span>
                        )}
                        <span>{formatUsd(position.perp.size_usd)} size</span>
                      </span>
                    ) : isPosition ? (
                      <span className="inline-flex items-center gap-1">
                        <KindIcon
                          kind={item.wallets[0].position.kind}
                          className="size-3.5"
                        />
                        {kindLabel(item.wallets[0].position.kind)}
                      </span>
                    ) : item.serviceRows.length ? null : (
                      <span className="truncate">{groupAmount(item)}</span>
                    )}
                  </span>
                </span>
                <span className="hidden min-w-0 @[36rem]:flex">
                  {isPosition ? (
                    location ? (
                      <span>{serviceName(location)}</span>
                    ) : (
                      chains[0] && <ChainLabel chain={chains[0]} />
                    )
                  ) : (
                    <GroupChains group={item} />
                  )}
                </span>
                {manyWallets && (
                  <span className="hidden min-w-0 @[47rem]:flex">
                    <GroupWallets group={item} />
                  </span>
                )}
                <span className="hidden text-right @[36rem]:block">
                  {status}
                </span>
                <span className="flex flex-col items-end gap-0.5 tabular-nums">
                  <span className="text-aomi-fg type-row">{value}</span>
                  <span className="max-w-32 text-right @[36rem]:hidden">
                    {status}
                  </span>
                </span>
              </button>
            );
          })
        }
      </ShowAll>
    </section>
  );
}

function LoadingSections() {
  return (
    <div
      data-testid="portfolio-page"
      className="min-h-0 flex-1 overflow-y-auto"
      role="status"
      aria-label="Reading your wallets"
      aria-busy="true"
    >
      <div className={PAGE_LAYOUT}>
        <div className="flex flex-col gap-4 @[34rem]:flex-row @[34rem]:items-center @[34rem]:justify-between">
          <div className="flex flex-col gap-2">
            <LoadingLine className="w-20" />
            <LoadingLine className="h-9 w-36" />
          </div>
          <div className="flex max-w-full min-w-0 gap-2">
            <LoadingLine className="h-9 w-36 rounded-full" />
            <LoadingLine className="h-9 w-36 rounded-full" />
          </div>
        </div>
        <LoadingLine className="my-3 w-56" />
        <div className="flex flex-col gap-3">
          <LoadingLine className="my-1 h-4 w-20" />
          <div className={TOKEN_GRID}>
            {Array.from({ length: FIRST_SHOWN.cards.tokens }, (_, index) => (
              <LoadingLine key={index} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
        </div>
        <LoadingLine className="mt-1 h-4 w-24" />
        <ListGroup>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </ListGroup>
      </div>
    </div>
  );
}

function EmptyPortfolio({
  incomplete,
  wallets,
  view,
}: {
  wallets: PortfolioWalletInfo[];
  view: PortfolioView;
  incomplete: boolean;
}) {
  const runtime = useOptionalAomiRuntime();
  const { navigate } = useFrameNavigation();
  const portfolio = usePortfolio();
  const names = wallets.map(walletTitle);
  if (!isEmpty(view)) {
    return (
      <EmptyState
        icon={<EyeSlashIcon />}
        title="No listed holdings"
        description="Open Hidden tokens below to review excluded holdings and small balances."
      />
    );
  }
  if (
    incomplete ||
    portfolio.refreshFailed ||
    view.chains.some((chain) => chain.coverage !== "full")
  ) {
    return (
      <EmptyState
        icon={<WarningCircleIcon />}
        title="Holdings unavailable"
        description="Some balances or positions could not be read. Try refreshing in a moment."
      />
    );
  }
  return (
    <EmptyState
      icon={<ChartPieSliceIcon />}
      title={wallets.length ? "Nothing here yet" : "No wallets yet"}
      description={
        wallets.length
          ? `${names.join(" and ")} ${names.length === 1 ? "holds" : "hold"} no tokens or positions on the chains Aomi reads.`
          : "Sign in or watch an address to see what it holds."
      }
      action={
        runtime ? (
          <AomiButton
            onClick={() => {
              void runtime.createThread();
              navigate({ name: "chat" });
            }}
          >
            <ChatCircleIcon className="size-4" />
            Ask Aomi
          </AomiButton>
        ) : undefined
      }
    />
  );
}
