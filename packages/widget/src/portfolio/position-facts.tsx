import type {
  PortfolioLeg,
  PortfolioPerp,
  PortfolioRange,
} from "@aomi-labs/client";
import { formatUsd } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { ArrowRightIcon } from "@/icons/ui-icons";
import { formatChange } from "@/lib/format-change";
import { LegMark } from "./parts";
import { Distribution } from "./holdings";
import { Fact } from "./detail-sheet";
import {
  detailAmount,
  formatPrice,
  legSymbol,
  type perpMarket,
  rangeState,
} from "./model";

/** One underlying per share can be quoted only for a single-asset vault. */
export function Shares({ legs }: { legs: PortfolioLeg[] }) {
  const held = legs.find((leg) => leg.role === "held");
  if (!held?.amount) return null;
  const assets = legs.filter((leg) => leg.role === "underlying");
  const unit = legSymbol(held);
  return (
    <div className="border-aomi-border-soft mt-2 border-t pt-2 tabular-nums">
      <Fact label="Shares held">
        {detailAmount(held.amount)} {unit}
      </Fact>
      {assets.length === 1 && assets[0].amount != null && (
        <Fact label={`1 ${unit}`}>
          {detailAmount(assets[0].amount / held.amount)} {legSymbol(assets[0])}
        </Fact>
      )}
    </div>
  );
}

export function PerpOverview({
  quote,
  market,
}: {
  quote: PortfolioPerp;
  market: NonNullable<ReturnType<typeof perpMarket>>;
}) {
  const { amount, symbol } = market;
  const {
    mark_usd: mark,
    entry_usd: entry,
    liquidation_usd: liquidation,
  } = quote;
  const move =
    liquidation != null && mark > 0 ? (liquidation / mark - 1) * 100 : null;
  return (
    <div className="type-meta flex flex-col gap-5 pt-4 tabular-nums">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <div className="text-aomi-muted">
            {market.location ? "Quantity" : "Position size"}
          </div>
          <div className="type-section-page mt-1">
            {market.location && amount != null
              ? `${detailAmount(amount)} ${symbol}`
              : formatUsd(quote.size_usd)}
          </div>
          {!market.location && amount != null && (
            <div className="text-aomi-muted mt-0.5">
              {detailAmount(amount)} {symbol}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-aomi-muted">
            {market.location ? "Margin used" : "Collateral"}
          </div>
          <div className="type-section-page mt-1">
            {formatUsd(quote.collateral_usd)}
          </div>
          {market.leverage != null && (
            <div className="text-aomi-muted mt-0.5">
              {market.leverage}× leverage
            </div>
          )}
        </div>
      </div>
      <div className="bg-aomi-surface-2 rounded-card flex items-center justify-between gap-2 p-4">
        <div>
          <div className="text-aomi-muted">Entry price</div>
          <div className="type-section mt-1">{formatPrice(entry)}</div>
        </div>
        <div className="text-aomi-muted type-label flex flex-col items-center gap-1">
          {entry > 0 && formatChange((mark / entry - 1) * 100)}
          <ArrowRightIcon className="size-4" aria-hidden />
        </div>
        <div className="text-right">
          <div className="text-aomi-muted">Mark price</div>
          <div className="type-section mt-1">{formatPrice(mark)}</div>
        </div>
      </div>
      {liquidation != null && (
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="type-row">Est. liquidation price</h3>
            <span className="type-section">{formatPrice(liquidation)}</span>
          </div>
          {move != null && (
            <>
              <div className="text-aomi-muted mt-1 flex flex-wrap items-baseline justify-between gap-1">
                <span>Distance to liquidation</span>
                <span className="text-aomi-fg font-medium">
                  {move === 0
                    ? "At mark"
                    : `${Math.abs(move).toFixed(2)}% ${move < 0 ? "below" : "above"} mark`}
                </span>
              </div>
              <div aria-hidden className="mt-4">
                <div className="bg-aomi-fill-hover relative h-3.5 rounded-sm [mask-image:repeating-linear-gradient(to_right,black_0_5px,transparent_5px_8px)]">
                  <div
                    className="from-aomi-danger to-aomi-accent h-full bg-linear-to-r to-45%"
                    style={{
                      clipPath: `inset(0 ${Math.max(0, 100 - Math.abs(move))}% 0 0)`,
                    }}
                  />
                </div>
                <div className="type-label text-aomi-muted mt-1.5 flex justify-between">
                  <span>0%</span>
                  <span>50%</span>
                  <span>100%+</span>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function poolPrice(value: number) {
  return value.toLocaleString("en-US", {
    maximumSignificantDigits: 6,
    notation: value < 1e-6 || value >= 1e9 ? "scientific" : "standard",
  });
}

/** One linear price axis with room for the market on either side of the band. */
function PriceBand({
  low,
  high,
  spot,
}: {
  low: number;
  high: number;
  spot: number;
}) {
  const start = Math.min(low, spot);
  const span = Math.max(high, spot) - start;
  const at = (n: number) => `${span ? 10 + 80 * ((n - start) / span) : 50}%`;
  return (
    <div aria-hidden className="relative mt-9 mb-3 h-14">
      <div
        className="absolute inset-0 grid [mask-image:repeating-linear-gradient(to_right,black_0_8px,transparent_8px_11px)]"
        style={{
          gridTemplateColumns: `${at(low)} 1fr calc(100% - ${at(high)})`,
        }}
      >
        <span className="bg-aomi-fill-hover h-1/2 self-end" />
        <span className="from-aomi-accent to-aomi-accent-outline bg-linear-to-b" />
        <span className="bg-aomi-fill-hover h-1/2 self-end" />
      </div>
      {[low, high].map((n, i) => (
        <span
          key={i}
          className="border-aomi-accent-strong absolute -inset-y-1 border-l border-dashed"
          style={{ left: at(n) }}
        />
      ))}
      <div
        className="bg-aomi-fg absolute -inset-y-1 w-0.5 -translate-x-1/2"
        style={{ left: at(spot) }}
      >
        <span className="bg-aomi-fg text-aomi-raised type-label absolute bottom-full left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 font-medium">
          Now
        </span>
      </div>
    </div>
  );
}

export function PoolRange({
  range,
  legs,
}: {
  range: PortfolioRange;
  legs: PortfolioLeg[];
}) {
  // Pool order includes the side with zero balance. A tick gives an approximate price.
  const [base, quote] = legs.filter((leg) => leg.role === "underlying");
  const { lower, upper, current, bin_step_bps: step } = range;
  const scale =
    base?.decimals != null && quote?.decimals != null
      ? 10 ** (base.decimals - quote.decimals)
      : NaN;
  const price = (index: number) => scale * (1 + (step ?? 1) / 10000) ** index;
  const low = price(lower),
    high = price(upper);
  const value = current == null ? NaN : price(current);
  const spot = value > 0 && Number.isFinite(value) ? value : null;
  if (!(low > 0 && high >= low && Number.isFinite(high))) {
    return (
      <p className="type-meta text-aomi-muted pt-4">
        Price range unavailable for this pool.
      </p>
    );
  }
  const outside = rangeState(range)?.tone === "warning";
  return (
    <div className="type-meta flex flex-col gap-3 pt-4 tabular-nums">
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <span className="text-aomi-muted">
            Current {legSymbol(base)} price
          </span>
          <span className="type-section-page">
            {spot ? (
              <>
                {!step && "≈ "}
                {poolPrice(spot)} {legSymbol(quote)}
              </>
            ) : (
              "Current price unavailable"
            )}
          </span>
        </div>
        {spot != null && <PriceBand low={low} high={high} spot={spot} />}
        <div className="mt-3 flex justify-between gap-2">
          {[low, high].map((bound, i) => (
            <div key={i} className={cn("min-w-0", i && "text-right")}>
              <div className="text-aomi-muted type-label">
                {i ? "Max price" : "Min price"}
              </div>
              <div className="type-section">{poolPrice(bound)}</div>
              {spot != null && (
                <div className="text-aomi-muted type-label">
                  {formatChange((bound / spot - 1) * 100)} from current
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      {spot != null && range.liquidity !== "0" && (
        <p
          className={cn(
            "rounded-control px-3 py-2",
            outside
              ? "bg-aomi-warning-tint text-aomi-warning-ink"
              : "bg-aomi-surface-2 text-aomi-muted",
          )}
        >
          {outside && current === upper
            ? "The price must fall below the upper limit for your liquidity to earn swap fees again."
            : outside
              ? `${legSymbol(base)} would need to ${spot < low ? "rise" : "fall"} ${(Math.abs((spot < low ? low : high) / spot - 1) * 100).toFixed(2)}% to reach your range.`
              : "Your liquidity can earn swap fees while the price is in range."}
        </p>
      )}
      <Distribution
        heading={<h3 className="type-row mb-2">Token mix</h3>}
        items={[base, quote].map((leg) => ({
          key: leg.asset,
          name: (
            <span className="inline-flex items-center gap-2">
              <LegMark leg={leg} className="size-4" />
              {leg.amount != null && detailAmount(leg.amount)} {legSymbol(leg)}
            </span>
          ),
          usd: leg.usd,
        }))}
      />
    </div>
  );
}
