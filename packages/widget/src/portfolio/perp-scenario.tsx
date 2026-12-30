"use client";

import { useEffect, useState } from "react";
import { formatUsd } from "@aomi-labs/client/trace";
import { ago, formatChange, formatPrice } from "@/lib/format";
import { Fact } from "@/ui/aomi/fact";
import { toneText } from "@/ui/aomi/status-pill";
import {
  positionSource,
  chainReading,
  changeTone,
  FRESH_ENOUGH_MS,
  type PositionRow,
} from "./model";

const LIMIT = 20;

function unavailableReason({ position, chainRead }: PositionRow, now: number) {
  if (!chainRead) return "Position coverage is unknown.";
  const reader = chainRead.packages?.find(
    (pkg) => pkg.package === position.package,
  );
  if (
    chainRead.coverage !== "full" ||
    chainReading(chainRead) ||
    (reader && reader.coverage !== "full")
  )
    return "Position coverage is incomplete.";
  if (now - position.updated_at * 1000 >= FRESH_ENOUGH_MS)
    return "Position data is stale.";
  if (!Number.isFinite(position.usd))
    return "Position valuation is unavailable.";
  return null;
}

export function PerpScenario({ row }: { row: PositionRow }) {
  const { position } = row;
  const { market, side, size, mark_usd: mark } = position.perp ?? {};
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const updated = position.updated_at;
  const knownTime =
    Number.isFinite(updated) && updated > 0 && updated * 1000 <= now;
  const reason = knownTime
    ? unavailableReason(row, now)
    : "Position freshness is unknown.";
  return (
    <section className="type-meta flex flex-col gap-3 pt-4 tabular-nums">
      <h3 className="type-row">What if the mark price changes?</h3>
      <p className="text-aomi-muted">
        {positionSource(position.source)} ·{" "}
        {knownTime ? ago(updated, now) : "Update time unknown"}
      </p>
      {reason ? (
        <p className="text-aomi-warning-ink">
          {reason} Refresh the portfolio to try again.
        </p>
      ) : !market ||
        size == null ||
        size <= 0 ||
        mark == null ||
        mark <= 0 ||
        !Number.isFinite(size * mark) ||
        !Number.isFinite(mark * (1 + LIMIT / 100)) ? (
        <p className="text-aomi-muted">
          A known quantity and mark price are required.
        </p>
      ) : (
        <PriceShock
          symbol={market}
          mark={mark}
          units={side === "short" ? -size : size}
        />
      )}
    </section>
  );
}

function PriceShock({
  symbol,
  mark,
  units,
}: {
  symbol: string;
  mark: number;
  units: number;
}) {
  const [shock, setShock] = useState(0);
  // The underlying quantity already reflects leverage. Venue size may be at entry.
  const move = mark * (shock / 100);
  const delta = units * move;
  return (
    <>
      <div className="bg-aomi-surface-2 rounded-card p-4">
        <div className="flex items-baseline justify-between gap-2">
          <span>
            {symbol} {units < 0 ? "short" : "long"} · {formatChange(shock)}
          </span>
          <button
            type="button"
            className="text-aomi-accent-strong disabled:text-aomi-muted"
            disabled={!shock}
            onClick={() => setShock(0)}
          >
            Reset
          </button>
        </div>
        <input
          type="range"
          min={-LIMIT}
          max={LIMIT}
          step={1}
          value={shock}
          aria-label={`${symbol} price change`}
          aria-valuetext={formatChange(shock)}
          className="accent-aomi-accent my-3 w-full"
          onChange={(event) => setShock(event.currentTarget.valueAsNumber)}
        />
        <div
          aria-hidden
          className="type-label text-aomi-muted flex justify-between"
        >
          <span>−{LIMIT}%</span>
          <span>0%</span>
          <span>+{LIMIT}%</span>
        </div>
        <Fact label="Mark price">
          {formatPrice(mark)} → {formatPrice(mark + move)}
        </Fact>
        <Fact label="Est. P&L change">
          <output className={toneText[changeTone(delta)]}>
            {delta >= 0.005 && "+"}
            {formatUsd(delta)}
          </output>
        </Fact>
      </div>
      <p className="text-aomi-muted">
        Illustrative only. Assumes fixed quantity and linear P&L. Excludes fees,
        funding and liquidation. Your holdings stay unchanged.
      </p>
    </>
  );
}
