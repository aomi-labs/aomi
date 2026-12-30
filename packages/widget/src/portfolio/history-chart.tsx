"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { PriceHistorySpan } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { formatChange, formatDate, formatDateTime } from "@/lib/format";
import { LoadingLine, loadingIn } from "@/ui/aomi/loading-pane";
import { Segmented } from "@/ui/aomi/segmented";
import { toneText } from "@/ui/aomi/status-pill";
import { useChartCursor } from "@/ui/aomi/use-chart-cursor";
import { changeTone } from "./model";

export const SPANS: {
  value: PriceHistorySpan;
  label: string;
  words: string;
}[] = [
  { value: "7d", label: "7d", words: "7 days" },
  { value: "30d", label: "30d", words: "30 days" },
  { value: "1y", label: "1y", words: "1 year" },
];
export const spanWords = (span: PriceHistorySpan) =>
  SPANS.find((item) => item.value === span)!.words;

export type HistoryPoint = [unix: number, value: number];

/** A hovered point's date, with the hour on 7d. */
export const pointDate = (unix: number, span: PriceHistorySpan) =>
  span === "7d" ? formatDateTime(unix) : formatDate(unix);

export type SpanRead<T> = {
  span: PriceHistorySpan;
  setSpan: (span: PriceHistorySpan) => void;
  /** The answer to draw; null while the first loads or when `span` failed. */
  shown: { span: PriceHistorySpan; value: T } | null;
  /** The last answer, whatever became of the span picked since. */
  last: T | null;
  loading: boolean;
};

/** Reads one span at a time. The last answer stays while the next one loads,
 * and a span that failed leaves the others to go back to. */
export function useSpanRead<T>(
  load: ((span: PriceHistorySpan) => Promise<T>) | null,
): SpanRead<T> {
  const [span, setSpan] = useState<PriceHistorySpan>("30d");
  const [shown, setShown] = useState<SpanRead<T>["shown"]>(null);
  const [failed, setFailed] = useState<ReadonlySet<PriceHistorySpan>>(
    new Set(),
  );
  useEffect(() => {
    if (!load || failed.has(span)) return;
    let live = true;
    load(span).then(
      (value) => live && setShown({ span, value }),
      () => live && setFailed((spans) => new Set(spans).add(span)),
    );
    return () => {
      live = false;
    };
  }, [load, span, failed]);
  return {
    span,
    setSpan,
    shown: failed.has(span) ? null : shown,
    last: shown?.value ?? null,
    loading: !!load && !shown && !failed.has(span),
  };
}

const W = 360;
const H = 88;

/** The line and its slider. Nothing eases: the dot and the guide land on the
 * hovered point on every move, so a dense span keeps up with the pointer. */
export function HistoryPlot({
  points,
  span,
  cursor: { active, index, x, slider },
  label,
  format,
  pad = 0.05,
  testId,
  className,
  dotClass = "bg-aomi-fg size-2",
}: {
  points: readonly HistoryPoint[];
  span: PriceHistorySpan;
  cursor: ReturnType<typeof useChartCursor>;
  /** What the line shows, e.g. "ETH price". */
  label: string;
  format: (value: number) => string;
  /** Room over and under the line, as a share of its own height. */
  pad?: number;
  testId: string;
  className?: string;
  dotClass?: string;
}) {
  // The geometry is drawn once per history, not on every pointer move.
  const { y, line } = useMemo(() => {
    const values = points.map(([, value]) => value);
    const [high, low] = [Math.max(...values), Math.min(...values)];
    const room = (high - low) * pad || Math.abs(high) * 0.1 || 1;
    const [top, bottom] = [high + room, low - room];
    const y = (value: number) => ((top - value) / (top - bottom)) * H;
    return {
      y,
      line: values
        .map((value, i) => `${(i / (values.length - 1)) * W},${y(value)}`)
        .join(" "),
    };
  }, [points, pad]);
  const [unix, value] = points[index]!;
  return (
    <div
      data-testid={testId}
      {...slider}
      aria-label={`${label}, ${spanWords(span)}`}
      aria-valuetext={pointDate(unix, span) + ", " + format(value)}
      className={cn(
        "text-aomi-accent focus-visible:ring-aomi-ring relative cursor-default touch-pan-y outline-none select-none focus-visible:ring-2",
        className,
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
          style={{ left: `${x(index)}%` }}
        />
      ) : null}
      <span
        aria-hidden
        className={cn(
          "ring-aomi-raised pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2",
          dotClass,
        )}
        style={{ left: `${x(index)}%`, top: `${(y(value) / H) * 100}%` }}
      />
    </div>
  );
}

/** The plot fills what its column has left. Its own size is the minimum, so
 * it never makes the popup taller; the maximum keeps a long list beside it
 * from stretching it. */
const PLOT = "min-h-[212px] max-h-[420px] flex-1 max-md:min-h-[160px]";

/**
 * A value over 7d, 30d or 1y: its figure, the span picker, the line and its
 * dates. Moving the pointer or a finger across the line, or the arrow keys,
 * show that point's value and date in place of today's.
 */
export function HistoryBlock<T>({
  read,
  points,
  now,
  caption,
  change = false,
  ...plot
}: {
  read: SpanRead<T>;
  /** The shown answer's points. */
  points: readonly HistoryPoint[];
  /** Today's figure. */
  now: ReactNode;
  /** After the figure while no point is picked. */
  caption?: ReactNode;
  /** Say how far the value moved since the span began. */
  change?: boolean;
} & Pick<
  Parameters<typeof HistoryPlot>[0],
  "label" | "format" | "pad" | "testId"
>) {
  const { span, setSpan, shown, loading } = read;
  const cursor = useChartCursor(points.length, { captureTouch: true });
  const drawn = shown && points.length > 1;
  const point = drawn && cursor.active ? points[cursor.index] : undefined;
  const end = point ?? points.at(-1);
  const moved =
    drawn && change ? (end![1] / points[0]![1] - 1) * 100 : undefined;
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="type-meta flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span data-testid={plot.testId + "-value"} className="type-section">
            {point ? plot.format(point[1]) : now}
          </span>
          <span className="text-aomi-muted">
            {moved !== undefined && Number.isFinite(moved) && (
              <span className={toneText[changeTone(moved)]}>
                {formatChange(moved)}{" "}
              </span>
            )}
            {point
              ? pointDate(point[0], shown!.span)
              : (caption ?? (drawn ? "in " + spanWords(shown.span) : null))}
          </span>
        </div>
        <Segmented
          label={plot.label + " span"}
          size="sm"
          value={span}
          onChange={(next) => {
            cursor.clear();
            setSpan(next);
          }}
          options={SPANS}
        />
      </div>
      {/* The same rows in every state, so nothing moves when a line arrives. */}
      {drawn ? (
        <HistoryPlot
          {...plot}
          points={points}
          span={shown.span}
          cursor={cursor}
          className={PLOT}
        />
      ) : loading ? (
        <div
          role="status"
          aria-label="Loading history"
          className={cn("flex", PLOT, loadingIn)}
        >
          <LoadingLine className="rounded-control block h-auto w-full" />
        </div>
      ) : (
        <div
          className={cn(
            "bg-aomi-surface rounded-control text-aomi-muted type-meta flex items-center justify-center",
            PLOT,
          )}
        >
          No history for {spanWords(span)}
        </div>
      )}
      <div className="text-aomi-muted type-label -mt-1.5 flex min-h-4 justify-between gap-2 tabular-nums">
        {drawn && (
          <>
            <span>{formatDate(points[0]![0])}</span>
            <span>{formatDate(points.at(-1)![0])}</span>
          </>
        )}
      </div>
    </div>
  );
}
