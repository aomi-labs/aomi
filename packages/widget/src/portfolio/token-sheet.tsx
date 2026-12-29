"use client";
import { SectionTabs } from "@/ui/aomi/section-tabs";

import {
  formatChange,
  ago,
  formatAmount,
  formatDate,
  formatDateTime,
  formatPrice,
} from "@/lib/format";
import { useEffect, useMemo, useState } from "react";
import {
  type PriceHistoryResponse,
  type PriceHistorySpan,
  shortAddress,
} from "@aomi-labs/client";
import { useChartCursor } from "@/ui/aomi/use-chart-cursor";
import { cn } from "@/lib/cn";
import { ChainDistribution, WalletDistribution, WalletFact } from "./holdings";
import { Fact } from "@/ui/aomi/fact";
import {
  BackToHoldings,
  DetailBody,
  DetailSection,
  DetailSheet,
  useTwoColumns,
} from "./detail-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import {
  deploymentKey,
  isAccountHolding,
  oldest,
  changeTone,
  tokenGroups,
  type TokenGroup,
  type ServiceRow,
} from "./model";
import { formatUsd, plural } from "@aomi-labs/client/trace";
import {
  Change,
  ChainLabel,
  GroupMark,
  GroupChains,
  groupAmount,
  tokenTitle,
} from "./parts";
import { CopyButton } from "@/ui/aomi/copy-button";
import { LoadingLine, loadingIn } from "@/ui/aomi/loading-pane";
import { toneText } from "@/ui/aomi/status-pill";

const SPANS: { value: PriceHistorySpan; label: string; words: string }[] = [
  { value: "7d", label: "7d", words: "7 days" },
  { value: "30d", label: "30d", words: "30 days" },
  { value: "1y", label: "1y", words: "1 year" },
];

/** The request each button writes before the token's tag. */
const VERBS = ["Swap", "Send", "Bridge"] as const;

/** A price source as people know it. */
const sourceName = (source: string) =>
  source === "defillama"
    ? "DefiLlama"
    : source.charAt(0).toUpperCase() + source.slice(1);

/** A hovered point's date, with the hour on 7d. */
const pointDate = (unix: number, span: PriceHistorySpan) =>
  span === "7d" ? formatDateTime(unix) : formatDate(unix);

const W = 360;
const H = 88;

/** The two-column plot fills what its column has left. Its own size is always
 * the minimum, so it never makes the popup taller; the maximum keeps a long
 * wallet list from stretching it. */
const WIDE_PLOT = "min-h-[220px] max-h-[420px] flex-1";

/**
 * The token's price, its 24h change, then the price over 7d, 30d or 1y from
 * the history endpoint. Moving the pointer (or a finger) across the chart
 * moves a dot and a guide to the nearest point, and the price and the line
 * beside it show that point's price, its change since the span began and
 * its date; leaving returns to now. Nothing eases: the number, the dot and
 * the guide land on the hovered point on every move, so a dense span (168
 * or 365 points) keeps up with the pointer.
 * An empty span leaves the other spans available.
 */
export function PriceBlock({
  compact = false,
  wide = false,
  group,
  asset,
  load,
}: {
  compact?: boolean;
  /** The two-column sheet: a quieter price on the chart's own line, a taller
   * chart, and the 24h change left to the details. */
  wide?: boolean;
  group: Pick<TokenGroup, "price" | "symbol">;
  /** The priced deployment the history is read for; none, no chart. */
  asset: string | null;
  load: (
    asset: string,
    span: PriceHistorySpan,
  ) => Promise<PriceHistoryResponse>;
}) {
  const { price, symbol } = group;
  const [span, setSpan] = useState<PriceHistorySpan>("30d");
  const [shown, setShown] = useState<PriceHistoryResponse | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<PriceHistorySpan>>(
    new Set(),
  );
  useEffect(() => {
    if (!asset || failed.has(span)) return;
    let live = true;
    load(asset, span).then(
      (history) => live && setShown(history),
      () => live && setFailed((spans) => new Set(spans).add(span)),
    );
    return () => {
      live = false;
    };
  }, [asset, load, span, failed]);
  // The last chart stays while the next span loads; a span that failed
  // after another one read keeps the tabs, so the person can go back.
  const current = failed.has(span) ? null : shown;
  const points = current?.points ?? [];
  const {
    active,
    index: dot,
    clear,
    x,
    slider,
  } = useChartCursor(points.length, { captureTouch: true });
  const point = active ? points[dot] : undefined;
  const first = points[0];
  // The geometry is drawn once per history, not on every pointer move.
  const chart = useMemo(() => {
    if (points.length < 2) return null;
    const prices = points.map(([, usd]) => usd);
    const high = Math.max(...prices);
    const low = Math.min(...prices);
    const pad = (high - low) * 0.08 || 1;
    const [top, bottom] = [high + pad, low - pad];
    const y = (usd: number) => ((top - usd) / (top - bottom)) * H;
    const line = prices
      .map((usd, i) => `${(i / (prices.length - 1)) * W},${y(usd)}`)
      .join(" ");
    return { prices, high, low, y, line };
  }, [points]);
  const words = (value: PriceHistorySpan) =>
    SPANS.find((item) => item.value === value)!.words;

  const last = current?.points.at(-1);
  const head = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span
        data-testid="token-price"
        className={
          compact
            ? "type-title font-medium tracking-tight tabular-nums"
            : wide
              ? "type-body font-medium tabular-nums"
              : "type-amount tabular-nums"
        }
      >
        {point
          ? formatPrice(point[1])
          : price
            ? formatPrice(price.usd)
            : compact && last
              ? formatPrice(last[1])
              : "Not priced"}
      </span>
      {wide || (compact && current && chart) ? null : point &&
        first &&
        first[1] > 0 ? (
        <span className="type-meta flex items-center gap-2 tabular-nums">
          <ChangePill percent={(point[1] / first[1] - 1) * 100} />
          <span className="text-aomi-muted">
            {pointDate(point[0], current!.span)}
          </span>
        </span>
      ) : price?.change_24h != null ? (
        <span className="type-meta flex items-center gap-2 tabular-nums">
          <ChangePill percent={price.change_24h} />
          <span className="text-aomi-muted">24h</span>
        </span>
      ) : null}
    </div>
  );

  if (!asset) return (compact || wide) && !price ? null : head;
  if (compact && !shown) return price ? head : null;
  const loading = !shown && !failed.has(span);
  if (loading && !wide)
    return (
      <div className="flex flex-col gap-4">
        {head}
        <div
          role="status"
          aria-label="Loading price history"
          className={loadingIn}
        >
          <LoadingLine className="rounded-control block h-[148px] w-full" />
        </div>
      </div>
    );
  const tabs = (
    <Segmented
      label="Price chart span"
      size="sm"
      value={span}
      onChange={(next) => {
        clear();
        setSpan(next);
      }}
      options={SPANS}
    />
  );
  // The same rows as the drawn chart, so nothing moves when one arrives.
  if (wide && (!current || !chart))
    return (
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          {head}
          {tabs}
        </div>
        {loading ? (
          <div
            role="status"
            aria-label="Loading price history"
            className={cn("flex", WIDE_PLOT, loadingIn)}
          >
            <LoadingLine className="rounded-control block h-auto w-full" />
          </div>
        ) : (
          <div
            className={cn(
              "bg-aomi-surface rounded-control text-aomi-muted type-meta flex items-center justify-center",
              WIDE_PLOT,
            )}
          >
            No price history for {words(span)}
          </div>
        )}
        <div aria-hidden className="type-label">
          &nbsp;
        </div>
      </div>
    );
  if (!current || !chart)
    return (
      <div className="flex flex-col gap-4">
        {head}
        <div className="flex items-center justify-between gap-3">
          <span className="text-aomi-muted type-meta">
            No price history for {words(span)}
          </span>
          {tabs}
        </div>
      </div>
    );
  const { prices, high, low, y, line } = chart;
  const change =
    (((compact || wide) && point ? point[1] : prices.at(-1)!) / prices[0]! -
      1) *
    100;
  return (
    <div
      className={cn(
        "flex flex-col",
        compact ? "gap-2" : "gap-4",
        wide && "flex-1",
      )}
    >
      {compact ? (
        <div className="flex items-center justify-between gap-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            {head}
            {Number.isFinite(change) && (
              <span className={toneText[changeTone(change)]}>
                {formatChange(change)}
              </span>
            )}
          </div>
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
                  clear();
                  setSpan(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : wide ? null : (
        head
      )}
      <div className={cn("flex flex-col gap-2", wide && "flex-1")}>
        {!compact && (
          <div className="flex items-center justify-between gap-3">
            <div
              className={cn(
                "type-meta tabular-nums",
                wide && "flex flex-wrap items-baseline gap-x-1.5",
              )}
            >
              {wide && head}
              <span className={toneText[changeTone(change)]}>
                {Number.isFinite(change) ? formatChange(change) : "–"}
              </span>
              <span className="text-aomi-muted">
                {" "}
                {wide && point
                  ? pointDate(point[0], current.span)
                  : "in " + words(current.span)}
              </span>
            </div>
            {tabs}
          </div>
        )}
        <div
          data-testid="token-chart"
          {...slider}
          aria-label={`${symbol} price, ${words(current.span)}`}
          aria-valuetext={
            pointDate(points[dot]![0], current.span) +
            ", " +
            formatPrice(prices[dot]!)
          }
          className={cn(
            "text-aomi-accent focus-visible:ring-aomi-ring relative cursor-default touch-none outline-none select-none focus-visible:ring-2",
            compact
              ? "h-[44px] [@media(max-height:480px)]:h-9"
              : wide
                ? WIDE_PLOT
                : "h-[88px]",
          )}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            aria-hidden
            className="pointer-events-none absolute inset-0 block size-full overflow-visible"
          >
            <path
              className="aui-draw-fill"
              d={`M0,${H} L${line.replaceAll(" ", " L")} L${W},${H} Z`}
              fill="currentColor"
              fillOpacity={0.06}
            />
            <polyline
              className="aui-draw"
              points={line}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {active ? (
            <span
              aria-hidden
              className="bg-aomi-fg pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 opacity-25"
              style={{ left: `${x(dot)}%` }}
            />
          ) : null}
          <span
            aria-hidden
            className={cn(
              "ring-aomi-raised pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2",
              compact
                ? "bg-aomi-accent size-1.5"
                : "bg-aomi-accent-strong size-2",
            )}
            style={{
              left: `${x(dot)}%`,
              top: `${(y(prices[dot]!) / H) * 100}%`,
            }}
          />
        </div>
        {!compact && (
          <div className="text-aomi-muted type-label flex flex-wrap justify-between gap-2 tabular-nums">
            <span>{formatDate(points[0]![0])}</span>
            <span>
              High {formatPrice(high)} · Low {formatPrice(low)}
            </span>
            <span>{formatDate(points.at(-1)![0])}</span>
          </div>
        )}
      </div>
    </div>
  );
}

const TINT = {
  neutral: "bg-aomi-surface",
  success: "bg-aomi-success-tint",
  warning: "bg-aomi-warning-tint",
  danger: "bg-aomi-danger-tint",
} as const;

/** A change as a soft pill beside the price: tinted by its direction. */
function ChangePill({ percent }: { percent: number }) {
  const tone = changeTone(percent);
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 font-medium",
        TINT[tone],
        toneText[tone],
      )}
    >
      {formatChange(percent)}
    </span>
  );
}

function TokenContracts({ group }: { group: TokenGroup }) {
  const contracts = new Map(
    group.rows
      .filter(({ token }) => token.address !== "native")
      .map(({ token }) => [deploymentKey(token), token] as const),
  );
  if (!contracts.size) return null;
  return (
    <section className="pt-3">
      <h3 className="type-row mb-1">Contracts</h3>
      {[...contracts].map(([key, token]) => (
        <div
          key={key}
          className="type-meta flex items-center justify-between gap-3 py-1"
        >
          <ChainLabel chain={token.chain} />
          <span className="type-address inline-flex items-center gap-1">
            {shortAddress(token.address)}
            <CopyButton
              value={token.address}
              label="Copy token address"
              className="-mr-1.5"
            />
          </span>
        </div>
      ))}
    </section>
  );
}

export function TokenSheet({
  group: all,
  balancesAt,
  history,
  onAsk,
  onClose,
  onAccount,
}: {
  group: TokenGroup;
  onAccount?: (row: ServiceRow) => void;
  balancesAt: number | null;
  history: (
    asset: string,
    span: PriceHistorySpan,
  ) => Promise<PriceHistoryResponse>;
  onAsk: (group: TokenGroup, text?: string, walletId?: string) => void;
  onClose: () => void;
}) {
  const wide = useTwoColumns();
  const [tab, setTab] = useState<"Holdings" | "Price" | "Details">("Holdings");
  const [returnTo, setReturnTo] = useState<string>();
  const [picked, setPicked] = useState<string>();
  const selected = picked
    ? tokenGroups(
        all.rows.filter((row) => row.wallet.id === picked),
        all.serviceRows.filter((row) => row.wallet.id === picked),
      )[0]
    : undefined;
  const group = selected ?? all;
  const holder = group.wallets.length === 1 ? group.wallets[0] : undefined;
  const onBack = picked
    ? () => {
        setReturnTo(picked);
        setPicked(undefined);
        setTab("Holdings");
      }
    : undefined;
  const { symbol, price } = group;
  const serviceBalance = group.serviceRows.length > 0;
  const observed =
    oldest(
      [...group.rows, ...group.serviceRows].map(
        ({ token }) => token.updated_at,
      ),
    ) ?? balancesAt;
  const linked = group.rows.filter(isAccountHolding);
  const target = tokenGroups(linked)[0];
  const priced = group.rows.find(({ token }) => token.price)?.token;
  const asset = priced ? `${priced.chain}/${priced.address}` : null;
  const gone = picked && !selected && onBack && (
    <BackToHoldings onBack={onBack}>
      Holding unavailable. Back to holdings
    </BackToHoldings>
  );
  const holdings = gone || (
    <>
      {holder ? (
        <ChainDistribution
          holder={holder}
          onBack={onBack}
          services={group.serviceRows}
          onAccount={onAccount}
          chains={group.chains.map((held) => ({
            ...held,
            subtitle:
              held.amount === null
                ? "Amount unknown"
                : formatAmount(held.amount) + " " + symbol,
          }))}
        />
      ) : (
        <WalletDistribution
          group={group}
          onSelect={setPicked}
          returnKey={returnTo}
        />
      )}
      {group.dust > 0 && (
        <p className="type-label text-aomi-muted mt-2">
          {plural(group.dust, "holding")} under $0.01 not listed
        </p>
      )}
    </>
  );
  const chart = (
    <PriceBlock
      key={asset}
      wide={wide}
      group={group}
      asset={asset}
      load={history}
    />
  );
  const details = (
    <div className="divide-aomi-border-soft divide-y">
      {wide && price?.change_24h != null && (
        <Fact label="24h change">
          <Change percent={price.change_24h} />
        </Fact>
      )}
      {!wide && group.rows.length > 0 && (
        <Fact label="Price">
          {price ? formatPrice(price.usd) : "Not priced"}
        </Fact>
      )}
      {price && (
        <>
          <Fact label="Price source">{sourceName(price.source)}</Fact>
          {price.observed_at != null && (
            <Fact label="Price updated">{ago(price.observed_at)}</Fact>
          )}
        </>
      )}
      {observed != null && (
        <Fact label="Balances updated">{ago(observed)}</Fact>
      )}
      {serviceBalance ? (
        <Fact label="Held on">
          <GroupChains group={group} />
        </Fact>
      ) : (
        <Fact label="Networks">{plural(group.chains.length, "chain")}</Fact>
      )}
      <Fact label="Wallets">{plural(group.wallets.length, "wallet")}</Fact>
      <TokenContracts group={group} />
    </div>
  );
  return (
    <DetailSheet
      kind="token"
      mark={<GroupMark group={group} className="size-6 shrink-0" />}
      title={tokenTitle(all)}
      description={all.name && all.name !== all.symbol ? all.name : "Token"}
      wallet={!!holder || !!picked}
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
      <DetailBody
        label="Balance"
        value={
          serviceBalance
            ? groupAmount(group)
            : group.usd === null
              ? "Not priced"
              : formatUsd(group.usd)
        }
        side={
          !serviceBalance && (
            <span className="type-meta text-aomi-muted break-words tabular-nums">
              {groupAmount(group)}
            </span>
          )
        }
        aside={
          wide && (
            <>
              <DetailSection title="Holdings">{holdings}</DetailSection>
              <DetailSection title="Details">{details}</DetailSection>
            </>
          )
        }
      >
        {wide ? (
          group.rows.length > 0 && (
            <div className="flex flex-1 flex-col pt-2">{chart}</div>
          )
        ) : (
          <>
            <div className="border-aomi-border border-b">
              <SectionTabs
                label="Token"
                items={
                  group.rows.length
                    ? ["Holdings", "Price", "Details"]
                    : ["Holdings", "Details"]
                }
                value={tab}
                onChange={setTab}
              />
            </div>
            {tab === "Holdings"
              ? holdings
              : gone ||
                (holder && onBack && (
                  <WalletFact holder={holder} onBack={onBack} />
                ))}
            {tab === "Price" && <div className="pt-4">{chart}</div>}
            {tab === "Details" && <div className="pt-2">{details}</div>}
          </>
        )}
      </DetailBody>
    </DetailSheet>
  );
}
