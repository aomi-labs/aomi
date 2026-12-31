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

const isPercent = (unit: string) => /(^|_)(pct|percent)$|^%$/i.test(unit);

/** Percentages and dollars get two decimals. A percentage below 0.1, such as a
 * funding rate, and an estimated amount get three digits instead, and a price
 * below a dollar gets four. Every other reading keeps each digit as it came. */
function roundedValue({ value, unit, metric }: Reading) {
  const number = Number(value);
  const estimate = metric === "estimated_output";
  const dollars = /^usd$/i.test(unit);
  if (
    !number ||
    !Number.isFinite(number) ||
    (!estimate && !dollars && !isPercent(unit))
  )
    return value;
  const size = Math.abs(number);
  const digits = (count: number) => count - 1 - Math.floor(Math.log10(size));
  let places = 2;
  if (estimate || (!dollars && size < 0.1)) places = digits(3);
  else if (dollars && size < 1) places = digits(4);
  const text = number.toFixed(Math.min(100, Math.max(0, places)));
  if (dollars && size >= 1) return text.replace(/\.00$/, "");
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/** The token a quote pays out, from a subject such as "USDC → NVDAx on Solana". */
const paidIn = (subject: string) =>
  /^\S+ → (\S+)(?: on \S+)?$/.exec(subject)?.[1];

/** Writes a reading with its unit. */
export function formatReading(reading: Reading) {
  if (reading.unit === "entity") return reading.value;
  const estimate = reading.metric === "estimated_output";
  const unit =
    (estimate && reading.unit === "tokens" && paidIn(reading.subject)) ||
    reading.unit;
  const text = withUnit(roundedValue(reading), unit);
  return estimate ? `≈ ${text}` : text;
}

function withUnit(value: string, unit: string) {
  const [, sign = "", whole = "", rest = ""] =
    /^([+-]?)(\d+)(\.\d+)?$/.exec(value.trim()) ?? [];
  if (!whole) return `${value} ${unit}`.trim();
  const digits = whole.replace(/\B(?=(\d{3})+$)/g, ",") + rest;
  const minus = sign === "-" ? "−" : "";
  if (isPercent(unit)) return `${minus}${digits}%`;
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

type Blade = {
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
