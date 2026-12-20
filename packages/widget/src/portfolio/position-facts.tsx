import type {
  PortfolioLeg,
  PortfolioPerp,
  PortfolioRange,
} from "@aomi-labs/client";
import { formatUsd } from "@aomi-labs/client/trace";
import { cn } from "@/lib/cn";
import { Fact } from "./detail-sheet";
import { detailAmount, formatPrice, legSymbol } from "./model";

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

export function Margin({ quote }: { quote: PortfolioPerp }) {
  const change = quote.equity_usd - quote.collateral_usd;
  return (
    <div className="divide-aomi-border-soft divide-y pt-1 tabular-nums">
      <Fact label="Position size">{formatUsd(quote.size_usd)}</Fact>
      <Fact label="Collateral">{formatUsd(quote.collateral_usd)}</Fact>
      <Fact label="Net P&L">
        <span
          className={cn(
            change > 0 && "text-aomi-success",
            change < 0 && "text-aomi-danger",
          )}
        >
          {change > 0 && "+"}
          {formatUsd(change)}
        </span>
      </Fact>
      <Fact label="Entry price">{formatPrice(quote.entry_usd)}</Fact>
      <Fact label="Mark price">{formatPrice(quote.mark_usd)}</Fact>
      <Fact label="Est. liquidation price">
        {quote.liquidation_usd == null
          ? "Unavailable"
          : formatPrice(quote.liquidation_usd)}
      </Fact>
    </div>
  );
}

// A tick quotes the start of an interval, so its price is approximate.
// The pool's token order includes the side with zero balance.
export function PoolRange({
  range,
  legs,
}: {
  range: PortfolioRange;
  legs: PortfolioLeg[];
}) {
  const { lower, upper, current, bin_step_bps: step } = range;
  const [base, quote] = legs.filter((leg) => leg.role === "underlying");
  const scale =
    base?.decimals != null && quote?.decimals != null
      ? 10 ** (base.decimals - quote.decimals)
      : null;
  const price = (index: number) => {
    if (scale == null) return null;
    const value = scale * (1 + (step ?? 1) / 10000) ** index;
    return Number.isFinite(value) && value > 0
      ? value.toLocaleString("en-US", {
          maximumSignificantDigits: 6,
          notation: value < 1e-6 || value >= 1e9 ? "scientific" : "standard",
        })
      : null;
  };
  const spot = current == null ? null : price(current);
  const unit = step ? "Bin" : "Tick";
  const percent =
    current == null || lower === upper
      ? 50
      : Math.max(0, Math.min(100, (100 * (current - lower)) / (upper - lower)));
  return (
    <div className="type-meta flex flex-col gap-3 pt-3 tabular-nums">
      {spot && (
        <Fact label={`${legSymbol(quote)} per ${legSymbol(base)}`}>
          <span className="type-section-page">
            {!step && "≈ "}
            {spot}
          </span>
        </Fact>
      )}
      {current != null && lower < upper && (
        <div
          aria-hidden
          className="bg-aomi-accent-strong/20 relative mx-1.5 my-1 h-1.5 rounded-full"
        >
          <span
            className="ring-aomi-raised bg-aomi-accent-strong absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2"
            style={{ left: `${percent}%` }}
          />
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        {[lower, upper].map((bound, i) => (
          <div key={i} className={cn("min-w-0", i && "text-right")}>
            <div className="text-aomi-muted type-label">
              {i ? "Upper" : "Lower"}
            </div>
            {spot && <div className="type-row">{price(bound)}</div>}
            <div className="text-aomi-muted type-label">
              {unit} {bound}
            </div>
          </div>
        ))}
      </div>
      {current != null && (
        <div className="border-aomi-border-soft border-t pt-1">
          <Fact label={step ? "Active bin" : "Current tick"}>{current}</Fact>
          {step != null && <Fact label="Bin step">{step} bps</Fact>}
        </div>
      )}
    </div>
  );
}
