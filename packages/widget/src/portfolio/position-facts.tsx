import type { ReactNode } from "react";
import type {
  PortfolioBacking,
  PortfolioHealth,
  PortfolioLeg,
  PortfolioPerp,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { ArrowRightIcon } from "@/icons/ui-icons";
import {
  formatAmount,
  formatChange,
  formatDate,
  formatPercent,
  formatPrice,
  formatSmallUsd,
  formatUsd,
  shortAddress,
} from "@/lib/format";
import { Fact } from "@/ui/aomi/fact";
import { toneText } from "@/ui/aomi/status-pill";
import { DetailSection, Figure } from "./detail-sheet";
import { Holdings, ShareBar } from "./holdings";
import {
  amountTone,
  claimLegs,
  healthTone,
  legSymbol,
  perpSize,
  signedUsd,
  type liquidationPrice,
  type rangePrices,
} from "./model";
import { LegMark, TokenMark } from "./parts";

/** Two figures in a card, the first on its way to the second. */
function Move({
  from,
  to,
  change,
}: {
  from: [label: string, price: number | null];
  to: [label: string, price: number | null];
  change?: string;
}) {
  const figure = ([label, price]: typeof from, className?: string) =>
    price !== null && (
      <Figure label={label} className={className}>
        {formatPrice(price)}
      </Figure>
    );
  if (from[1] === null && to[1] === null) return null;
  return (
    <div className="bg-aomi-surface-2 rounded-card flex items-center justify-between gap-2 p-4">
      {figure(from)}
      {from[1] !== null && to[1] !== null && (
        <div className="text-aomi-muted type-label flex flex-col items-center tabular-nums">
          {change}
          <ArrowRightIcon className="size-4" aria-hidden />
        </div>
      )}
      {figure(to, "text-right")}
    </div>
  );
}

export function PerpFacts({ perp }: { perp: PortfolioPerp }) {
  const size = perpSize(perp);
  const {
    size_usd,
    collateral_usd,
    margin_mode,
    mark_usd: mark,
    entry_usd: entry,
    liquidation_usd: liquidation,
  } = perp;
  const move =
    liquidation !== null && mark !== null && mark > 0
      ? liquidation / mark - 1
      : null;
  const figure = (
    label: string,
    usd: number | null,
    note: string | null | undefined,
    className?: string,
  ) =>
    (usd !== null || note) && (
      <div className={className}>
        <div className="text-aomi-muted">{label}</div>
        {usd !== null && (
          <div className="type-section-page mt-1">{formatUsd(usd)}</div>
        )}
        {note && <div className="text-aomi-muted mt-0.5">{note}</div>}
      </div>
    );
  return (
    <>
      <div className="border-aomi-border type-meta flex flex-wrap justify-between gap-3 border-t pt-4 tabular-nums">
        {figure("Position size", size_usd, size)}
        {figure(
          "Collateral",
          collateral_usd,
          margin_mode && (margin_mode === "cross" ? "Cross" : "Isolated"),
          "ml-auto text-right",
        )}
      </div>
      <Move
        from={["Entry price", entry]}
        to={["Mark price", mark]}
        change={
          entry && mark !== null
            ? formatChange((mark / entry - 1) * 100)
            : undefined
        }
      />
      {liquidation !== null && (
        <section className="type-meta tabular-nums">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="type-row">Est. liquidation price</h3>
            <span className="type-section">{formatPrice(liquidation)}</span>
          </div>
          {move !== null && (
            <>
              <div className="text-aomi-muted mt-1 flex flex-wrap items-baseline justify-between gap-1">
                <span>Distance to liquidation</span>
                <span className="text-aomi-fg font-medium">
                  {move === 0
                    ? "At mark"
                    : `${formatPercent(Math.abs(move))} ${move < 0 ? "below" : "above"} mark`}
                </span>
              </div>
              <div aria-hidden className="mt-4">
                <div className="bg-aomi-surface-2 relative h-3.5 [mask-image:repeating-linear-gradient(to_right,black_0_5px,transparent_5px_8px)]">
                  <div
                    className="from-aomi-danger to-aomi-accent h-full bg-linear-to-r to-45%"
                    style={{
                      clipPath: `inset(0 ${Math.max(0, 100 - Math.abs(move) * 100)}% 0 0)`,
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
    </>
  );
}

/** What holding the trade costs or brings in. */
export function Funding({ perp }: { perp: PortfolioPerp }) {
  const { funding_day_usd: day, funding_usd: sum } = perp;
  if (day == null && sum == null) return null;
  return (
    <DetailSection title="Funding">
      <div className="divide-aomi-border-soft divide-y tabular-nums">
        {day != null && (
          <Fact label="Now">
            <span>
              <span className={toneText[amountTone(day)]}>
                {signedUsd(day, formatSmallUsd)}
              </span>{" "}
              a day
            </span>
          </Fact>
        )}
        {sum != null && (
          <Fact label={sum > 0 ? "Received so far" : "Paid so far"}>
            {signedUsd(sum, formatSmallUsd)}
          </Fact>
        )}
      </div>
    </DetailSection>
  );
}

/** Where the one supplied asset's price would have to fall to. */
export function Liquidation({
  leg,
  price,
  at,
}: NonNullable<ReturnType<typeof liquidationPrice>>) {
  return (
    <Move
      from={[legSymbol(leg) + " price", price]}
      to={["Liquidated at", at]}
      change={`−${Math.round((1 - at / price) * 100)}%`}
    />
  );
}

export function Health({ factor }: { factor: number }) {
  const tone = toneText[healthTone(factor)];
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="type-row">Health</h3>
        <span className={cn("type-section-page tabular-nums", tone)}>
          {factor.toFixed(2)}
        </span>
      </div>
      <div aria-hidden className="mt-3.5">
        <div className="relative h-2">
          <div className="bg-aomi-surface-2 absolute inset-0 overflow-hidden rounded-full">
            <div className="bg-aomi-danger h-full w-[40%] opacity-35" />
          </div>
          <span className="bg-aomi-danger absolute -inset-y-1 left-[40%] w-px" />
          <span
            className={cn(
              "ring-aomi-raised absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2",
              tone,
            )}
            style={{ left: Math.min(98, Math.max(2, factor * 40)) + "%" }}
          />
        </div>
        <div className="text-aomi-muted type-label relative mt-2 flex justify-between">
          <span>0</span>
          <span className="absolute left-[40%] -translate-x-2.5">
            1.00 liquidated
          </span>
          <span>2.50+</span>
        </div>
      </div>
    </section>
  );
}

export const debtRatio = (health: PortfolioHealth | null) =>
  health?.debt && health.debt_to_supply != null
    ? formatPercent(health.debt_to_supply)
    : null;

const poolPrice = (value: number, digits = 6) =>
  value.toLocaleString("en-US", {
    maximumSignificantDigits: digits,
    notation: value < 1e-6 || value >= 1e9 ? "scientific" : "standard",
  });

const BARS = 44;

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
  const at = (n: number) => (span ? 10 + 80 * ((n - start) / span) : 50);
  return (
    <div
      aria-hidden
      className="relative mt-9 flex h-[148px] items-end gap-[3px]"
    >
      {Array.from({ length: BARS }, (_, i) => {
        const center = ((i + 0.5) / BARS) * 100;
        const inside = center > at(low) && center < at(high);
        return (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-[2px]",
              inside ? "bg-aomi-accent h-full" : "bg-aomi-surface-2 h-[42%]",
              inside && (center < at(spot) ? "opacity-80" : "opacity-45"),
            )}
          />
        );
      })}
      <div
        className="bg-aomi-fg absolute -top-1.5 -bottom-1 w-0.5 -translate-x-1/2"
        style={{ left: at(spot) + "%" }}
      >
        <span className="bg-aomi-fg text-aomi-raised type-label absolute bottom-full left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5">
          Now
        </span>
      </div>
    </div>
  );
}

export function PoolRange({
  range: { base, quote, low, high, spot },
  exact,
}: {
  range: NonNullable<ReturnType<typeof rangePrices>>;
  /** A bin states the price; a tick only comes close to it. */
  exact: boolean;
}) {
  return (
    <section aria-label="Range" className="tabular-nums">
      {spot !== null && (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-aomi-muted type-meta">
              {legSymbol(base)} price now
            </span>
            <span className="type-section">
              {exact ? poolPrice(spot) : "≈ " + poolPrice(spot, 5)}{" "}
              {legSymbol(quote)}
            </span>
          </div>
          <PriceBand low={low} high={high} spot={spot} />
        </>
      )}
      <div
        className={cn("flex justify-between gap-2", spot !== null && "mt-3.5")}
      >
        {[low, high].map((bound, i) => {
          const away = spot === null ? null : (bound / spot - 1) * 100;
          return (
            <div key={i} className={cn("min-w-0", i && "text-right")}>
              <div className="text-aomi-muted type-meta">
                {i ? "Max price" : "Min price"}
              </div>
              <div className="type-section-page">{poolPrice(bound)}</div>
              {away !== null && Math.abs(away) < 100_000 && (
                <div className="text-aomi-muted type-label">
                  {formatChange(away)} from now
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** What the pool turns the position into once the price leaves the range. */
export function PoolEnds({
  range: { base, quote, below, above },
}: {
  range: NonNullable<ReturnType<typeof rangePrices>>;
}) {
  if (below === null || above === null) return null;
  const end = (
    label: string,
    leg: PortfolioLeg,
    amount: number,
    className?: string,
  ) => (
    <Figure label={label} className={className}>
      <span className="inline-flex items-center gap-1.5">
        <LegMark leg={leg} className="size-3.5 shrink-0" />
        {formatAmount(amount)} {legSymbol(leg)}
      </span>
    </Figure>
  );
  return (
    <div className="border-aomi-border mt-auto flex flex-wrap justify-between gap-3 border-t pt-4">
      {end("Below min you hold", base, below)}
      {end("Above max you hold", quote, above, "ml-auto text-right")}
    </div>
  );
}

/** Small lines: a mark with its text, and what it comes to. */
export function Lines({
  items,
}: {
  items: { key: string; mark: ReactNode; text: string; value: string }[];
}) {
  return (
    <div className="divide-aomi-border-soft divide-y tabular-nums">
      {items.map(({ key, mark, text, value }) => (
        <div
          key={key}
          className="type-meta flex min-h-8 items-center justify-between gap-3 py-1"
        >
          <span className="flex min-w-0 items-center gap-2">
            {mark}
            <span className="truncate">{text}</span>
          </span>
          <span>{value}</span>
        </div>
      ))}
    </div>
  );
}

export function Backing({ backing }: { backing: readonly PortfolioBacking[] }) {
  const shown = backing.filter(({ share }) => share >= 0.0005);
  if (!shown.length) return null;
  return (
    <DetailSection title="Lent against">
      <ShareBar shares={shown.map(({ share }) => share)} />
      <Lines
        items={shown.map(({ asset, symbol, icon, share }) => ({
          key: asset,
          mark: (
            <TokenMark
              icon={icon}
              symbol={symbol}
              className="size-4 shrink-0"
            />
          ),
          text: symbol ?? shortAddress(asset),
          value: formatPercent(share),
        }))}
      />
    </DetailSection>
  );
}

export function Claims({ legs }: { legs: readonly PortfolioLeg[] }) {
  const { ready, waiting } = claimLegs(legs);
  const row = (name: string) => (leg: PortfolioLeg, i: number) => ({
    key: name + i,
    mark: <LegMark leg={leg} className="size-5 shrink-0" />,
    name,
    usd: leg.usd,
    subtitle: [
      leg.amount === null
        ? legSymbol(leg)
        : `${formatAmount(leg.amount)} ${legSymbol(leg)}`,
      leg.since && `asked ${formatDate(leg.since)}`,
    ]
      .filter(Boolean)
      .join(" · "),
  });
  return (
    <section aria-label="Requests" className="-mt-2">
      <Holdings
        items={[
          ...ready.map(row("Ready to claim")),
          ...waiting.map(row("Waiting")),
        ]}
      />
    </section>
  );
}
