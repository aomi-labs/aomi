import type { guidedVisual } from "../guided-evidence";

/** Checked data for one picture, as guided-evidence hands it over. */
export type GuidedVisual = NonNullable<ReturnType<typeof guidedVisual>>;
export type Reading = GuidedVisual["rows"][number]["value"];

/** The reading that plays a role, such as "part" or "whole". */
export const readingAt = ({ rows }: GuidedVisual, role: string) =>
  rows.find((row) => row.role === role)?.value;

/** For geometry only. Text always comes from formatReading. */
export const numberOf = (reading: Reading | undefined) => {
  const value = reading?.value.trim() ? Number(reading.value) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
};

/** Writes a decimal string for reading. Every digit stays as it came. */
export function formatReading({ value, unit }: Reading) {
  const [, sign = "", whole = "", rest = ""] =
    /^([+-]?)(\d+)(\.\d+)?$/.exec(value.trim()) ?? [];
  if (!whole) return `${value} ${unit}`.trim();
  const digits = whole.replace(/\B(?=(\d{3})+$)/g, ",") + rest;
  const minus = sign === "-" ? "−" : "";
  if (/(^|_)(pct|percent)$/i.test(unit) || unit === "%")
    return `${minus}${digits}%`;
  if (/^usd$/i.test(unit)) return `${minus}$${digits}`;
  return `${minus}${digits} ${unit}`;
}

export const formatTime = (asOf: string) =>
  `${new Date(asOf).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  })} UTC`;

export type Blade = {
  /** 0 at the first reading and 1 at the last, by real time. */
  along: number;
  value: number;
};
export type Series = {
  blades: Blade[];
  /** The usual time between two readings, as a share of the whole. */
  pitch: number;
  /** Periods with no reading. Their places stay empty. */
  missing: number;
  /** Earlier readings that do not fit. */
  earlier: number;
};
/** More than this and a blade is too thin to show which way it leans. */
const MOST = 60;

/** Places each reading at its own time. Nothing is filled in between. */
export function seriesOf(readings: readonly Reading[]): Series | undefined {
  const points = readings.flatMap((reading) => {
    const value = numberOf(reading);
    return value === undefined ? [] : [{ at: Date.parse(reading.asOf), value }];
  });
  const unit = readings[0]?.unit;
  if (
    points.length < 2 ||
    points.length < readings.length ||
    readings.some((reading) => reading.unit !== unit) ||
    points.some(({ at }, i) => !(at > (points[i - 1]?.at ?? -Infinity)))
  )
    return;
  const shown = points.slice(-MOST);
  const steps = shown.slice(1).map(({ at }, i) => at - shown[i]!.at);
  const period = [...steps].sort((a, b) => a - b)[(steps.length - 1) >> 1]!;
  const first = shown[0]!.at;
  const whole = shown.at(-1)!.at - first;
  return {
    blades: shown.map(({ at, value }) => ({
      along: (at - first) / whole,
      value,
    })),
    pitch: period / whole,
    missing: steps.reduce(
      (sum, step) => sum + Math.max(0, Math.round(step / period) - 1),
      0,
    ),
    earlier: points.length - shown.length,
  };
}

/** The picture by name, for callers that only need to know which one. */
export type Picture =
  | { kind: "blades"; series: Series; latest: Reading }
  | { kind: "value"; reading: Reading }
  | { kind: "pearl" };

/** The relation and the event choose the picture. A picture that is not drawn
 * yet, or data that does not fit one, leaves a single reading or the pearl. */
export function pictureOf(visual: GuidedVisual | undefined): Picture {
  if (!visual) return { kind: "pearl" };
  const { relation, event, rows } = visual;
  if (relation === "series") {
    const readings = rows.map(({ value }) => value);
    const latest = readings.at(-1);
    if (!latest) return { kind: "pearl" };
    const series = event === "funding" ? seriesOf(readings) : undefined;
    return series
      ? { kind: "blades", series, latest }
      : { kind: "value", reading: latest };
  }
  const single = readingAt(visual, "value");
  return single && single.unit !== "entity"
    ? { kind: "value", reading: single }
    : { kind: "pearl" };
}
