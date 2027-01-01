"use client";

import { useCallback, useEffect, useState } from "react";
import {
  type PriceHistoryResponse,
  type PriceHistorySpan,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { formatUsd, type PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import {
  ago,
  formatAmount,
  formatChange,
  formatPercent,
  formatPrice,
} from "@/lib/format";
import { traceIcon } from "@/thread/trace-icons";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { Fact } from "@/ui/aomi/fact";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { toneText } from "@/ui/aomi/status-pill";
import { useChartCursor } from "@/ui/aomi/use-chart-cursor";
import {
  BackToHoldings,
  DetailColumns,
  DetailSection,
  DetailSheet,
  Figures,
  Hero,
  MoreDetails,
} from "./detail-sheet";
import {
  HistoryBlock,
  HistoryPlot,
  pointDate,
  SPANS,
  useSpanRead,
} from "./history-chart";
import { holderName, Holdings, WalletMark, type Holding } from "./holdings";
import {
  changeTone,
  dayChange,
  deploymentKey,
  isAccountHolding,
  oldest,
  onTestnet,
  signedUsd,
  tokenGroups,
  tokenHistory,
  walletGroup,
  type TokenGroup,
} from "./model";
import {
  ChainLabel,
  ChainMarks,
  groupAmount,
  TokenMark,
  WalletLabel,
} from "./parts";
import { SheetHistory } from "./sheet-history";

/** The request each button writes before the token's tag. */
const VERBS = ["Swap", "Send", "Bridge"] as const;

type LoadHistory = (
  asset: string,
  span: PriceHistorySpan,
) => Promise<PriceHistoryResponse>;

const usePriceRead = (asset: string | null, load: LoadHistory) => {
  const read = useCallback(
    (span: PriceHistorySpan) => load(asset!, span),
    [asset, load],
  );
  return useSpanRead(asset ? read : null);
};

const NONE: PriceHistoryResponse["points"] = [];

/** The price on a token's hover card: one line over a small chart. */
export function PriceBlock({
  group: { price, symbol },
  asset,
  load,
}: {
  compact?: boolean;
  group: Pick<TokenGroup, "price" | "symbol">;
  /** The priced deployment the history is read for; none, no chart. */
  asset: string | null;
  load: LoadHistory;
}) {
  const { span, setSpan, shown, last } = usePriceRead(asset, load);
  const points = shown?.value.points ?? NONE;
  const cursor = useChartCursor(points.length, { captureTouch: true });
  const drawn = shown && points.length > 1;
  const point = cursor.active ? points[cursor.index] : undefined;
  const end = point ?? points.at(-1);
  const usd = point?.[1] ?? price?.usd ?? end?.[1];
  if (!last && !price) return null;
  const change = drawn ? (end![1] / points[0]![1] - 1) * 100 : NaN;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <span
            data-testid="token-price"
            className="type-title font-medium tracking-tight tabular-nums"
          >
            {usd === undefined ? "Not priced" : formatPrice(usd)}
          </span>
          {Number.isFinite(change) ? (
            <span className={toneText[changeTone(change)]}>
              {formatChange(change)}
            </span>
          ) : (
            !drawn &&
            price?.change_24h != null && (
              <span className="type-meta tabular-nums">
                <span className={toneText[changeTone(price.change_24h)]}>
                  {formatChange(price.change_24h)}
                </span>{" "}
                <span className="text-aomi-muted">24h</span>
              </span>
            )
          )}
        </div>
        {last && (
          <div
            className="flex shrink-0 gap-0.5"
            role="group"
            aria-label="Price chart span"
          >
            {SPANS.map(({ value, label }) => (
              <button
                type="button"
                key={value}
                aria-pressed={span === value}
                className="text-aomi-muted hover:text-aomi-fg aria-pressed:bg-aomi-hover aria-pressed:text-aomi-fg rounded-segment type-label px-1.5 py-1"
                onClick={() => {
                  cursor.clear();
                  setSpan(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {drawn ? (
        <HistoryPlot
          testId="token-chart"
          label={symbol + " price"}
          format={formatPrice}
          points={points}
          span={shown.span}
          cursor={cursor}
          pad={0.08}
          dotClass="bg-aomi-accent size-1.5"
          className="h-[44px] [@media(max-height:480px)]:h-9"
        />
      ) : null}
    </div>
  );
}

/** The last 30 days' low and high, whatever span the chart shows. Undefined
 * while they are read, null without them. */
function useMonth(asset: string | null, load: LoadHistory) {
  const [month, setMonth] = useState<{ low: number; high: number } | null>();
  useEffect(() => {
    setMonth(undefined);
    if (!asset) return;
    let live = true;
    load(asset, "30d").then(
      ({ points }) => {
        const prices = points.map(([, usd]) => usd);
        if (live)
          setMonth(
            prices.length > 1
              ? { low: Math.min(...prices), high: Math.max(...prices) }
              : null,
          );
      },
      () => live && setMonth(null),
    );
    return () => {
      live = false;
    };
  }, [asset, load]);
  return month;
}

function PriceHistory({
  group: { price, symbol },
  asset,
  load,
}: {
  group: TokenGroup;
  asset: string;
  load: LoadHistory;
}) {
  const read = usePriceRead(asset, load);
  const month = useMonth(asset, load);
  const figure = (show: (month: { low: number; high: number }) => string) =>
    month === undefined ? <LoadingLine /> : month && price ? show(month) : null;
  return (
    <>
      <HistoryBlock
        read={read}
        points={read.shown?.value.points ?? NONE}
        now={price ? formatPrice(price.usd) : null}
        change
        label={symbol + " price"}
        format={formatPrice}
        testId="token-chart"
      />
      <Figures
        items={[
          ["30d low", figure(({ low }) => formatPrice(low))],
          ["30d high", figure(({ high }) => formatPrice(high))],
          [
            "Below 30d high",
            figure(
              ({ high }) =>
                Math.round(Math.max(0, 1 - price!.usd / high) * 100) + "%",
            ),
          ],
        ]}
      />
    </>
  );
}

/** Copyable addresses: one on its own line, several behind one. */
function Contracts({ group }: { group: TokenGroup }) {
  const contracts = [
    ...new Map(
      walletGroup(group)
        ?.rows.filter(({ token }) => token.address !== "native")
        .map(({ token }) => [deploymentKey(token), token] as const),
    ).values(),
  ];
  const address = (token: (typeof contracts)[number]) => (
    <>
      <span className="type-address text-aomi-muted">
        {shortAddress(token.address)}
      </span>
      <CopyButton
        value={token.address}
        label="Copy token address"
        className="-my-1 -mr-1.5"
      />
    </>
  );
  if (contracts.length < 2)
    return contracts[0] ? (
      <Fact label="Contract">{address(contracts[0])}</Fact>
    ) : null;
  return (
    <MoreDetails title="Contracts">
      <div className="divide-aomi-border-soft border-aomi-border-soft divide-y border-t">
        {contracts.map((token) => (
          <Fact
            key={deploymentKey(token)}
            label={<ChainLabel chain={token.chain} />}
          >
            {address(token)}
          </Fact>
        ))}
      </div>
    </MoreDetails>
  );
}

function PriceSource({ source }: { source: string }) {
  if (source !== "defillama")
    return source.charAt(0).toUpperCase() + source.slice(1);
  const Mark = traceIcon("package:aomi/defillama");
  return (
    <>
      <Mark aria-hidden className="size-4.5 shrink-0" />
      DefiLlama
    </>
  );
}

const heldAmount = (amount: number | null, symbol: string) =>
  amount === null ? "Amount unknown" : `${formatAmount(amount)} ${symbol}`;

/** One row per wallet. A single wallet on several networks has one row for
 * each of them. */
function tokenHoldings(
  { wallets, rows, chains, symbol }: TokenGroup,
  onPick?: (wallet: string) => void,
): Holding[] {
  const [only] = wallets;
  if (only && wallets.length === 1) {
    if (chains.length === 1)
      return [
        {
          key: only.wallet.id,
          mark: <WalletMark holder={only} />,
          name: holderName(only),
          usd: only.usd,
          subtitle: (
            <span className="flex flex-wrap items-center gap-x-1">
              <ChainLabel chain={chains[0]!.chain} />
              <span>· {heldAmount(only.amount, symbol)}</span>
            </span>
          ),
        },
      ];
    return chains.map(({ chain, amount, usd }) => {
      const Mark = traceIcon("chain:" + chain);
      return {
        key: chain,
        mark: <Mark aria-hidden className="size-5 shrink-0" />,
        name: tokenChainLabel(chain),
        subtitle: heldAmount(amount, symbol),
        usd,
      };
    });
  }
  return wallets.map((held) => {
    const own = tokenGroups(
      rows.filter((row) => row.wallet.id === held.wallet.id),
    )[0]!;
    return {
      key: held.wallet.id,
      mark: <WalletMark holder={held} />,
      name: holderName(held),
      usd: held.usd,
      subtitle: (
        <span className="flex items-center gap-1.5">
          {heldAmount(held.amount, symbol)}
          <ChainMarks chains={own.chains.map(({ chain }) => chain)} />
        </span>
      ),
      onSelect: onPick && (() => onPick(held.wallet.id)),
    };
  });
}

export function TokenSheet({
  group: all,
  total,
  balancesAt,
  history,
  wallets,
  chain,
  onAsk,
  onSeeAll,
  onClose,
}: {
  group: TokenGroup;
  /** What the whole portfolio is worth. */
  total: number | null;
  balancesAt: number | null;
  history: LoadHistory;
  /** The wallets and the one network in view, for its transactions. */
  wallets: readonly PortfolioWalletInfo[];
  chain?: string;
  onAsk: (group: TokenGroup, text?: string, walletId?: string) => void;
  /** Opens the History tab on a search, for one wallet when one is picked. */
  onSeeAll: (search: string, walletId?: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string>();
  const selected = picked
    ? tokenGroups(all.rows.filter((row) => row.wallet.id === picked))[0]
    : undefined;
  const group = selected ?? all;
  const [holder] = selected?.wallets ?? [];
  // A wallet's networks take the place of the chart, which is the same for all.
  const networks =
    selected && selected.chains.length > 1 ? tokenHoldings(selected) : null;
  // A refresh can take the picked wallet away. The others' money is not its.
  const gone = !!picked && !selected;
  const { price } = group;
  const usd = gone ? 0 : group.usd;
  const observed =
    oldest(all.rows.map(({ token }) => token.updated_at)) ?? balancesAt;
  const onChain = walletGroup(group);
  const linked = onChain?.rows.filter(isAccountHolding) ?? [];
  const target =
    linked.length === group.rows.length ? group : tokenGroups(linked)[0];
  const priced = walletGroup(all)?.rows.find(({ token }) => token.price)?.token;
  const asset = priced ? deploymentKey(priced) : null;
  const percent = price?.change_24h;
  const day = usd !== null && percent != null ? dayChange(usd, percent) : null;
  const share =
    all.usd !== null && total && total > 0 && !onTestnet(all)
      ? all.usd / total
      : null;
  const scope = tokenHistory(all, chain);
  const details = (
    <DetailSection title="Details">
      <div className="divide-aomi-border-soft divide-y tabular-nums">
        {share !== null && share <= 1 && (
          <Fact label="Share of portfolio">{formatPercent(share)}</Fact>
        )}
        {price && (
          <Fact label="Price source">
            <PriceSource source={price.source} />
          </Fact>
        )}
        {observed != null && <Fact label="Updated">{ago(observed)}</Fact>}
        <Contracts group={all} />
      </div>
    </DetailSection>
  );
  return (
    <DetailSheet
      kind="token"
      mark={
        <TokenMark
          icon={all.icon}
          symbol={all.symbol}
          className="size-6 shrink-0"
        />
      }
      title={all.symbol}
      description={all.name && all.name !== all.symbol ? all.name : "Token"}
      details={scope && details}
      picked={picked}
      onClose={onClose}
      onAsk={
        picked && !selected ? undefined : () => onAsk(group, undefined, picked)
      }
      actions={
        target
          ? VERBS.map((verb) => (
              <AomiButton
                key={verb}
                onClick={() => onAsk(target, verb, picked)}
              >
                {verb}
              </AomiButton>
            ))
          : null
      }
    >
      <DetailColumns
        picked={picked}
        aside={
          <>
            <DetailSection title="Where you hold it">
              <Holdings
                label="Where you hold it"
                items={tokenHoldings(all, (wallet) =>
                  setPicked(wallet === picked ? undefined : wallet),
                )}
                picked={picked}
              />
            </DetailSection>
            {scope ? (
              <SheetHistory
                scope={scope}
                wallets={wallets}
                picked={picked}
                sole={
                  all.wallets.length === 1
                    ? all.wallets[0]!.wallet.id
                    : undefined
                }
                onSeeAll={() => onSeeAll(scope.search, picked)}
                onClose={onClose}
              />
            ) : (
              details
            )}
          </>
        }
      >
        <Hero
          label={
            picked ? (
              <BackToHoldings onBack={() => setPicked(undefined)}>
                {holder ? (
                  <WalletLabel
                    wallet={holder.wallet}
                    address={holder.address}
                    mark={14}
                  />
                ) : (
                  "This wallet no longer holds it"
                )}
              </BackToHoldings>
            ) : (
              "Balance"
            )
          }
          value={usd === null ? "Not priced" : formatUsd(usd)}
          note={gone ? undefined : groupAmount(group)}
          sideLabel="Last 24h"
          side={
            day !== null &&
            !gone && (
              <>
                <span
                  className={cn(
                    "type-section-page",
                    toneText[changeTone(percent!)],
                  )}
                >
                  {signedUsd(day)}
                </span>{" "}
                <span className="text-aomi-muted">
                  ({formatChange(percent!)})
                </span>
              </>
            )
          }
        />
        {networks && (
          <DetailSection title="Networks">
            <Holdings label="Networks" items={networks} />
          </DetailSection>
        )}
        {asset && (
          // Kept while it is out of sight, with the span it shows.
          <div className={networks ? "hidden" : "contents"}>
            <PriceHistory
              key={asset}
              group={all}
              asset={asset}
              load={history}
            />
          </div>
        )}
      </DetailColumns>
    </DetailSheet>
  );
}
