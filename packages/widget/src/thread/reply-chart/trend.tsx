"use client";

import {
  useMemo,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { cn } from "@/lib/cn";
import { Segmented } from "@/ui/aomi/segmented";

import {
  DAY,
  axisDate,
  formatChange,
  formatCount,
  formatValue,
  niceTicks,
  pointDate,
} from "./format";
import type {
  Candle,
  CandleChart,
  LineChart,
  Metric,
  SeriesPoint,
} from "@aomi-labs/client/trace";
import type { Label } from "./pie";
import { TONE } from "./tones";

const UNIT: Record<Metric, string> = { usd: "USD", pct: "Percent", apy: "APY" };

const WINDOWS = [
  ["1D", DAY],
  ["7D", 7 * DAY],
  ["30D", 30 * DAY],
  ["90D", 90 * DAY],
  ["1Y", 365 * DAY],
] as const;

/** The widest a candle row gets before neighbours merge. */
const MAX_CANDLES = 96;
/** The share of the plot height the prices take above a volume strip. */
const PRICE_BAND = 80;

type Window = { label: string; from: number };

/**
 * The time windows this series can honestly offer: each shorter than the
 * data and holding enough points to draw, then the whole span, named for
 * the window it matches. A series too short for any offers none.
 */
function windowsOf(points: SeriesPoint[]): Window[] {
  const last = points[points.length - 1]!.t;
  const span = last - points[0]!.t;
  const shorter = WINDOWS.filter(([, size]) => size < span * 0.95)
    .map(([label, size]) => ({
      label,
      from: points.findIndex((point) => point.t >= last - size),
    }))
    .filter(({ from }) => points.length - from >= 8)
    .slice(-3);
  if (!shorter.length) return [];
  const whole = WINDOWS.find(
    ([, size]) => Math.abs(span - size) <= size * 0.05,
  );
  return [...shorter, { label: whole?.[0] ?? "All", from: 0 }];
}

const spanWords = (span: number) =>
  span >= DAY ? `${Math.round(span / DAY)}D` : `${Math.round(span / 3.6e6)}H`;

/** Merge runs of candles, newest run whole, until they fit the plot. */
function merged(points: Candle[], volume: boolean): Candle[] {
  const size = Math.ceil(points.length / MAX_CANDLES);
  if (size === 1) return points;
  const out: Candle[] = [];
  for (let end = points.length; end > 0; end -= size) {
    const run = points.slice(Math.max(0, end - size), end);
    out.unshift({
      t: run[0]!.t,
      o: run[0]!.o,
      c: run[run.length - 1]!.c,
      high: Math.max(...run.map((point) => point.high)),
      low: Math.min(...run.map((point) => point.low)),
      vol: volume ? run.reduce((sum, point) => sum + point.vol!, 0) : undefined,
    });
  }
  return out;
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/**
 * Observations over time, as a line or as candles. The plot is one slider:
 * point at it, drag across it or use the arrow keys, Home and End to read
 * any observation in the heading; leaving returns to the latest.
 */
export function Trend({
  chart,
  label,
}: {
  chart: LineChart | CandleChart;
  label: Label;
}) {
  const { metric, entity } = chart;
  const windows = useMemo(() => windowsOf(chart.points), [chart.points]);
  const [picked, setPicked] = useState<string | null>(null);
  const [style, setStyle] = useState<"candles" | "line">("candles");
  const [at, setAt] = useState<number | null>(null);

  const current =
    windows.find((option) => option.label === picked) ?? windows.at(-1);
  const asCandles = chart.kind === "candles" && style === "candles";
  const points = useMemo<SeriesPoint[]>(() => {
    const shown = chart.points.slice(current?.from ?? 0);
    return chart.kind === "candles" && asCandles
      ? merged(shown as Candle[], chart.volume)
      : shown;
  }, [chart, current?.from, asCandles]);

  const count = points.length;
  const latest = count - 1;
  const index = at === null ? latest : clamp(at, latest);
  const point = points[index]!;
  const span = points[latest]!.t - points[0]!.t;
  const intraday = span / latest < DAY;
  const perCandle = Math.ceil(
    (chart.points.length - (current?.from ?? 0)) / count,
  );

  const ticks = niceTicks(
    Math.min(...points.map((p) => (asCandles ? p.low! : p.c))),
    Math.max(...points.map((p) => (asCandles ? p.high! : p.c))),
  );
  const floor = ticks[0]!;
  const ceiling = ticks[ticks.length - 1]!;
  const band = asCandles && chart.volume ? PRICE_BAND : 100;
  // Candles sit inside the plot by half a slot; a line runs edge to edge.
  const inset = asCandles ? 50 / count : 0;
  const x = (i: number) =>
    latest ? inset + (i * (100 - 2 * inset)) / latest : 50;
  const y = (value: number) => (band * (ceiling - value)) / (ceiling - floor);

  const first = points[0]!.c;
  const delta = point.c - first;
  const change =
    metric === "usd"
      ? first > 0
        ? formatChange((delta / first) * 100, "%")
        : formatValue(delta, "usd")
      : formatChange(delta, " pp");
  const when = pointDate(point.t, span, intraday);
  const candle = asCandles ? (point as Candle) : null;
  const facts = candle
    ? ([
        ["O", formatValue(candle.o, "usd")],
        ["H", formatValue(candle.high, "usd")],
        ["L", formatValue(candle.low, "usd")],
        ["C", formatValue(candle.c, "usd")],
        ...(candle.vol === undefined ? [] : [["Vol", formatCount(candle.vol)]]),
      ] as [string, string][])
    : [];

  const nearest = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return latest;
    const share = ((event.clientX - box.left) / box.width) * 100;
    return clamp(
      Math.round(((share - inset) / (100 - 2 * inset)) * latest),
      latest,
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      Home: 0,
      End: latest,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setAt(clamp(next, latest));
  };

  const path = points
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(p.c).toFixed(2)}`)
    .join("");
  const peak = Math.max(...points.map((p) => p.vol ?? 0)) || 1;
  const slot = (100 / count) * 0.62;
  // Five labels evenly along the axis; every point when there are few.
  const stops =
    count <= 5
      ? points.map((_, i) => i)
      : [0, 1, 2, 3, 4].map((step) => Math.round((latest * step) / 4));
  const notes = [
    chart.entered && "Values entered in the reply",
    asCandles &&
      perCandle > 1 &&
      `Each candle covers ${perCandle} observations`,
    intraday && "Times in UTC",
  ].filter(Boolean);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="type-row flex min-w-0 items-center gap-1.5">
          {entity ? label(entity) : null}
          <span className="text-aomi-muted font-normal">
            {entity && metric === "usd" ? "/ USD" : UNIT[metric]}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {chart.kind === "candles" ? (
            <Segmented
              label="Drawn as"
              size="sm"
              value={style}
              onChange={(next) => {
                setStyle(next);
                setAt(null);
              }}
              options={[
                { value: "candles", label: "Candles" },
                { value: "line", label: "Line" },
              ]}
            />
          ) : null}
          {current ? (
            <Segmented
              label="Period"
              size="sm"
              value={current.label}
              onChange={(next) => {
                setPicked(next);
                setAt(null);
              }}
              options={windows.map(({ label: name }) => ({
                value: name,
                label: name,
              }))}
            />
          ) : null}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <b className="type-title-page font-semibold">
          {formatValue(point.c, metric)}
        </b>
        <span className="text-aomi-muted type-meta text-right">
          {at === null ? (
            <>
              <span className="text-aomi-fg font-medium">{change}</span>
              {` · ${current?.label ?? spanWords(span)}`}
            </>
          ) : (
            when
          )}
        </span>
      </div>
      <div className="flex gap-2">
        <div
          role="slider"
          tabIndex={0}
          aria-label={`${asCandles ? "Candles" : "Line"}: inspect observations`}
          aria-valuemin={0}
          aria-valuemax={latest}
          aria-valuenow={index}
          aria-valuetext={[
            when,
            ...(facts.length
              ? facts.map(([name, value]) => `${name} ${value}`)
              : [formatValue(point.c, metric)]),
          ].join(", ")}
          onKeyDown={onKeyDown}
          onBlur={() => setAt(null)}
          onPointerDown={(event) => setAt(nearest(event))}
          onPointerMove={(event) => setAt(nearest(event))}
          onPointerLeave={() => setAt(null)}
          onPointerCancel={() => setAt(null)}
          className="rounded-chip focus-visible:ring-aomi-ring @[32rem]:h-[184px] relative h-[160px] min-w-0 flex-1 cursor-crosshair touch-pan-y select-none outline-none focus-visible:ring-2"
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
            className="pointer-events-none block size-full overflow-visible"
          >
            {ticks.map((tick) => (
              <line
                key={tick}
                x1={0}
                x2={100}
                y1={y(tick)}
                y2={y(tick)}
                strokeDasharray="2 4"
                vectorEffect="non-scaling-stroke"
                className="stroke-aomi-border"
              />
            ))}
            {asCandles ? (
              (points as Candle[]).map((p, i) => {
                const top = y(Math.max(p.o, p.c));
                const volume = ((100 - band - 4) * (p.vol ?? 0)) / peak;
                return (
                  <g
                    key={p.t}
                    fill="currentColor"
                    stroke="currentColor"
                    className={
                      p.c > p.o
                        ? "text-aomi-success"
                        : p.c < p.o
                          ? "text-aomi-danger"
                          : "text-aomi-muted"
                    }
                  >
                    <line
                      x1={x(i)}
                      x2={x(i)}
                      y1={y(p.high)}
                      y2={y(p.low)}
                      vectorEffect="non-scaling-stroke"
                    />
                    <rect
                      x={x(i) - slot / 2}
                      y={top}
                      width={slot}
                      height={Math.max(0.6, y(Math.min(p.o, p.c)) - top)}
                      stroke="none"
                    />
                    {chart.volume ? (
                      <rect
                        x={x(i) - slot / 2}
                        y={100 - volume}
                        width={slot}
                        height={volume}
                        stroke="none"
                        opacity={0.26}
                      />
                    ) : null}
                  </g>
                );
              })
            ) : (
              <g style={{ color: TONE }}>
                <path
                  d={`${path}L${x(latest)} 100L${x(0)} 100Z`}
                  fill="currentColor"
                  fillOpacity={0.08}
                />
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )}
          </svg>
          {at !== null ? (
            <span
              aria-hidden
              className="border-aomi-muted pointer-events-none absolute inset-y-0 border-l border-dashed"
              style={{ left: `${x(index)}%` }}
            />
          ) : null}
          {asCandles
            ? null
            : (chart.entered ? points.map((_, i) => i) : [index]).map((i) => (
                <span
                  key={i}
                  aria-hidden
                  className={cn(
                    "ring-aomi-bg pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2",
                    i === index ? "size-2.5" : "size-2",
                  )}
                  style={{
                    left: `${x(i)}%`,
                    top: `${y(points[i]!.c)}%`,
                    background: TONE,
                  }}
                />
              ))}
        </div>
        <div
          aria-hidden
          className="text-aomi-muted type-label relative w-14 shrink-0 font-normal"
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2 whitespace-nowrap"
              style={{ top: `${y(tick)}%` }}
            >
              {formatValue(tick, metric, true)}
            </span>
          ))}
        </div>
      </div>
      <div
        aria-hidden
        className="text-aomi-muted type-label mr-16 flex justify-between font-normal"
      >
        {stops.map((stop, order) => (
          <span
            key={order}
            className={cn(
              stops.length === 5 && order % 2 === 1 && "@[32rem]:inline hidden",
            )}
          >
            {axisDate(points[stop]!.t, span)}
          </span>
        ))}
      </div>
      {facts.length ? (
        <div className="text-aomi-muted type-meta flex flex-wrap gap-x-3 gap-y-1">
          {facts.map(([name, value]) => (
            <span key={name}>
              {name} <b className="text-aomi-fg font-medium">{value}</b>
            </span>
          ))}
        </div>
      ) : null}
      {notes.length ? (
        <p className="text-aomi-muted type-label m-0 font-normal">
          {notes.join(" · ")}
        </p>
      ) : null}
    </>
  );
}
