import { parseAomiReference } from "@aomi-labs/client";

/**
 * The `chart` reply fence, checked into something safe to draw.
 *
 *   chart pie usd|pct
 *   chart bar usd|pct|apy [vertical|horizontal] [principal_usd=<usd>]
 *   chart line [usd|pct|apy] [<entity id>]
 *   chart candles
 *
 * Pie and bar rows are `<entity id or short label> | <decimal or saved value>`.
 * A line is one saved series, or 2–12 `YYYY-MM-DD | <value>` rows. Candles are
 * one saved series with a real open, high, low and close on every point.
 *
 * Anything that fails a check yields `null`: nothing is guessed or repaired.
 */

export type Metric = "usd" | "pct" | "apy";

export type SeriesPoint = {
  /** Milliseconds, UTC. */
  t: number;
  c: number;
  o?: number;
  high?: number;
  low?: number;
  vol?: number;
};

export type Candle = SeriesPoint & { o: number; high: number; low: number };

export type Row = {
  id: string;
  /** A reference the host draws; otherwise `id` is a plain label. */
  entity: boolean;
  /** The exact decimal in the chart's unit. An APY is always in percent. */
  text: string;
  value: number;
  /** Read from a saved result, not written in the reply. */
  sourced: boolean;
};

export type PieChart = {
  kind: "pie";
  metric: "usd" | "pct";
  rows: Row[];
  total: number;
};

export type BarChart = {
  kind: "bar";
  metric: Metric;
  /** Largest first. */
  rows: Row[];
  vertical: boolean;
  /** An exact USD decimal, present only on an APY chart that stated one. */
  principal?: string;
};

type TrendBase = {
  metric: Metric;
  entity?: string;
  /** Written in the reply as dated rows, not read from a saved series. */
  entered: boolean;
};

export type LineChart = TrendBase & { kind: "line"; points: SeriesPoint[] };

export type CandleChart = TrendBase & {
  kind: "candles";
  points: Candle[];
  /** Every point carries a volume. */
  volume: boolean;
};

export type Chart = PieChart | BarChart | LineChart | CandleChart;

export type Resolve = (id: string) => unknown;

const MAX_ROWS = 8;
const MAX_DATED_ROWS = 12;
const MAX_POINTS = 10_000;
// A millisecond timestamp between 1973 and 5138: a series in seconds fails.
const MIN_TIME = 1e11;
const MAX_TIME = 1e14;

const DECIMAL = /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,18})?$/;
const PRINCIPAL = /^[1-9]\d{0,11}(?:\.\d{1,2})?$/;
const isReference = (id: string) => parseAomiReference(id) !== undefined;
const PLAIN_LABEL = /^[\p{L}\d ()_.%+&'/-]{1,32}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const METRICS: readonly string[] = ["usd", "pct", "apy"];
const UNITS: Record<Metric, readonly string[]> = {
  usd: ["usd"],
  pct: ["pct"],
  apy: ["apy_pct", "apy_fraction"],
};

/** `0.0512` shifted two places is `5.12`: exact, on the decimal text. */
export function shiftDecimal(text: string, places: number): string {
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".");
  const digits = (whole + fraction).padEnd(whole.length + places, "0");
  const head = digits.slice(0, whole.length + places).replace(/^0+(?=\d)/, "");
  const tail = digits.slice(whole.length + places).replace(/0+$/, "");
  const shifted = tail ? `${head}.${tail}` : head;
  return negative && /[1-9]/.test(shifted) ? `-${shifted}` : shifted;
}

type Amount = { text: string; value: number; sourced: boolean };

/** A literal decimal, or a saved scalar of the chart's unit and this entity. */
function amount(
  source: string,
  metric: Metric,
  id: string | undefined,
  resolve: Resolve,
): Amount | null {
  if (DECIMAL.test(source))
    return { text: source, value: Number(source), sourced: false };
  if (!isReference(source)) return null;
  const found = resolve(source);
  if (!found || typeof found !== "object") return null;
  const { value, unit, entity } = found as Record<string, unknown>;
  if (typeof value !== "string" || !DECIMAL.test(value)) return null;
  if (typeof unit !== "string" || !UNITS[metric].includes(unit)) return null;
  // A saved value that names its subject can only sit on that subject's row.
  if (entity !== undefined && entity !== id) return null;
  const text = unit === "apy_fraction" ? shiftDecimal(value, 2) : value;
  return { text, value: Number(text), sourced: true };
}

function rows(lines: string[], metric: Metric, resolve: Resolve): Row[] | null {
  if (lines.length < 2 || lines.length > MAX_ROWS) return null;
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const line of lines) {
    const fields = line.split("|").map((field) => field.trim());
    if (fields.length !== 2) return null;
    const [id, source] = fields as [string, string];
    const entity = isReference(id);
    if (!entity && !PLAIN_LABEL.test(id)) return null;
    const key = entity ? id : id.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const found = amount(source, metric, id, resolve);
    if (!found) return null;
    out.push({ id, entity, ...found });
  }
  return out;
}

function pie(
  options: string[],
  lines: string[],
  resolve: Resolve,
): Chart | null {
  const [metric] = options;
  if (options.length !== 1 || (metric !== "usd" && metric !== "pct"))
    return null;
  const parsed = rows(lines, metric, resolve);
  // A share of a whole cannot be zero or negative.
  if (!parsed || parsed.some((row) => row.value <= 0)) return null;
  const total = parsed.reduce((sum, row) => sum + row.value, 0);
  if (metric === "pct" && Math.abs(total - 100) > 1e-6) return null;
  return { kind: "pie", metric, rows: parsed, total };
}

/** The stated principal: a positive USD decimal or a saved USD amount. */
function principalOf(source: string, resolve: Resolve): string | undefined {
  if (PRINCIPAL.test(source)) return source;
  const saved = amount(source, "usd", undefined, resolve);
  return saved?.sourced && saved.value > 0 ? saved.text : undefined;
}

function bar(
  options: string[],
  lines: string[],
  resolve: Resolve,
): Chart | null {
  const [metric, ...rest] = options;
  if (!METRICS.includes(metric ?? "")) return null;
  let direction: string | undefined;
  let principalSource: string | undefined;
  for (const option of rest) {
    if (option === "vertical" || option === "horizontal") {
      if (direction) return null;
      direction = option;
    } else if (option.startsWith("principal_usd=")) {
      // Only a rate has a yearly projection.
      if (principalSource !== undefined || metric !== "apy") return null;
      principalSource = option.slice("principal_usd=".length);
    } else return null;
  }
  const parsed = rows(lines, metric as Metric, resolve);
  if (!parsed || parsed.every((row) => row.value === 0)) return null;
  parsed.sort((a, b) => b.value - a.value);
  return {
    kind: "bar",
    metric: metric as Metric,
    rows: parsed,
    // Columns need room: few rows, short names, one direction from zero.
    vertical:
      direction === "vertical" &&
      parsed.length <= 5 &&
      parsed.every(
        (row) => row.value >= 0 && (row.entity || row.id.length <= 12),
      ),
    // An unusable principal drops the projection, never the rates.
    principal:
      principalSource === undefined
        ? undefined
        : principalOf(principalSource, resolve),
  };
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const optional = (value: unknown): value is number | undefined =>
  value === undefined || finite(value);

function series(
  id: string,
  resolve: Resolve,
): { entity: string; points: SeriesPoint[] } | null {
  if (!isReference(id)) return null;
  const found = resolve(id);
  if (!found || typeof found !== "object") return null;
  const { unit, entity, points } = found as Record<string, unknown>;
  if (unit !== "series" || typeof entity !== "string" || !entity) return null;
  if (!Array.isArray(points)) return null;
  if (points.length < 2 || points.length > MAX_POINTS) return null;
  const out: SeriesPoint[] = [];
  for (const point of points as unknown[]) {
    if (!point || typeof point !== "object") return null;
    const { t, c, o, high, low, vol } = point as Record<string, unknown>;
    if (!finite(t) || t < MIN_TIME || t > MAX_TIME || !finite(c)) return null;
    if (out.length && t <= out[out.length - 1]!.t) return null;
    if (![o, high, low, vol].every(optional)) return null;
    out.push({ t, c, o, high, low, vol } as SeriesPoint);
  }
  return { entity, points: out };
}

function dated(
  lines: string[],
  metric: Metric,
  entity: string | undefined,
  resolve: Resolve,
): SeriesPoint[] | null {
  if (lines.length < 2 || lines.length > MAX_DATED_ROWS) return null;
  const out: SeriesPoint[] = [];
  for (const line of lines) {
    const fields = line.split("|").map((field) => field.trim());
    if (fields.length !== 2) return null;
    const [date, source] = fields as [string, string];
    const t = DATE.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
    // `2026-02-31` parses in some engines: it must round-trip.
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== date)
      return null;
    if (out.length && t <= out[out.length - 1]!.t) return null;
    const found = amount(source, metric, entity, resolve);
    if (!found) return null;
    out.push({ t, c: found.value });
  }
  return out;
}

function line(
  options: string[],
  lines: string[],
  resolve: Resolve,
): Chart | null {
  if (options.length > 2) return null;
  const [unit = "usd", entity] = options;
  if (!METRICS.includes(unit)) return null;
  if (entity !== undefined && !isReference(entity)) return null;
  const metric = unit as Metric;
  if (lines.length === 1 && !lines[0]!.includes("|")) {
    const saved = series(lines[0]!, resolve);
    if (
      metric !== "usd" ||
      !saved ||
      (entity !== undefined && entity !== saved.entity)
    )
      return null;
    return { kind: "line", metric, ...saved, entered: false };
  }
  const points = dated(lines, metric, entity, resolve);
  return points && { kind: "line", metric, entity, points, entered: true };
}

function candles(
  options: string[],
  lines: string[],
  resolve: Resolve,
): Chart | null {
  if (options.length > 1 || (options[0] ?? "usd") !== "usd") return null;
  const saved = lines.length === 1 ? series(lines[0]!, resolve) : null;
  if (!saved) return null;
  // A close-only series can draw a line, never a candle.
  const real = saved.points.every(
    ({ o, c, high, low, vol }) =>
      finite(o) &&
      finite(high) &&
      finite(low) &&
      low <= Math.min(o, c) &&
      high >= Math.max(o, c) &&
      (vol === undefined || vol >= 0),
  );
  if (!real) return null;
  return {
    kind: "candles",
    metric: "usd",
    entity: saved.entity,
    points: saved.points as Candle[],
    volume: saved.points.every((point) => point.vol !== undefined),
    entered: false,
  };
}

const KINDS = { pie, bar, line, candles };

export const isChartLanguage = (language: string) =>
  /^chart(?:\s|$)/.test(language.trim());

export function parseChart(
  language: string,
  body: string,
  resolve: Resolve,
): Chart | null {
  const [fence, kind, ...options] = language.trim().split(/\s+/);
  if (fence !== "chart" || !kind || !Object.hasOwn(KINDS, kind)) return null;
  const lines = body
    .split("\n")
    .map((row) => row.trim())
    .filter(Boolean);
  try {
    return KINDS[kind as keyof typeof KINDS](options, lines, resolve);
  } catch {
    // A resolver that throws is an unavailable value.
    return null;
  }
}
