import type { Metric } from "@aomi-labs/client/trace";

export const DAY = 86_400_000;

/** A real minus sign, so a negative never reads as a hyphenated label. */
const MINUS = "−";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const small = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 12,
});
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

function dollars(value: number, short: boolean): string {
  if (short && value >= 1e6) return compact.format(value);
  if (value > 0 && value < 1) return small.format(Number(value.toPrecision(3)));
  return (Number.isInteger(value) ? whole : cents).format(value);
}

/**
 * `$2,810`, `$56.2B` (short), `5.12%` for an APY, `12.5%` for a share. The
 * sign is kept; a value that rounds to zero carries none.
 */
export function formatValue(value: number, metric: Metric, short = false) {
  const size = Math.abs(value);
  if (metric === "usd")
    return `${value < 0 ? MINUS : ""}$${dollars(size, short)}`;
  const fixed = size.toFixed(2);
  const shown = metric === "apy" ? fixed : String(Number(fixed));
  return `${value < 0 && Number(fixed) > 0 ? MINUS : ""}${shown}%`;
}

/** `+2.40%`, `−0.35 pp`, `0.00%`: signed, and neutral at zero. */
export function formatChange(delta: number, unit: "%" | " pp"): string {
  const fixed = Math.abs(delta).toFixed(2);
  const sign = Number(fixed) === 0 ? "" : delta > 0 ? "+" : MINUS;
  return `${sign}${fixed}${unit}`;
}

/** A volume or count with no unit: `1,204`, `3.4M`. */
export const formatCount = (value: number) =>
  value >= 1e6 ? compact.format(value) : whole.format(value);

/**
 * One year of a constant APY on a USD principal, to the cent, on the exact
 * decimals: $5,000 at 5.12% is `$256`.
 */
export function yearlyGain(principal: string, apyPercent: string): string {
  const parts = (text: string) => {
    const [units, fraction = ""] = text.split(".");
    return { digits: BigInt(units + fraction), scale: fraction.length };
  };
  const usd = parts(principal);
  const apy = parts(apyPercent);
  // Dollars × percent ÷ 100 is already a count of cents.
  const scale = BigInt(10) ** BigInt(usd.scale + apy.scale);
  const product = usd.digits * apy.digits;
  const size =
    ((product < BigInt(0) ? -product : product) + scale / BigInt(2)) / scale;
  const fraction = size % BigInt(100);
  return [
    product < BigInt(0) && size > BigInt(0) ? MINUS : "",
    "$",
    (size / BigInt(100)).toLocaleString("en-US"),
    fraction ? `.${String(fraction).padStart(2, "0")}` : "",
  ].join("");
}

/** Round axis values covering `low`–`high`, lowest first. */
export function niceTicks(low: number, high: number, count = 4): number[] {
  if (low === high) {
    const pad = Math.abs(low) * 0.05 || 1;
    low -= pad;
    high += pad;
  }
  const rough = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((unit) => unit * magnitude)
      .find((s) => s >= rough) ?? 10 * magnitude;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, index) =>
    Number(((first + index) * step).toPrecision(12)),
  );
}

const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });

const clock = utc({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const day = utc({ month: "short", day: "numeric" });
const dayYear = utc({ month: "short", day: "numeric", year: "numeric" });
const monthYear = utc({ month: "short", year: "numeric" });
const dayClock = utc({
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** An axis label sized to the span drawn: `14:00`, `Dec 7`, `Dec 2026`. */
export function axisDate(t: number, span: number): string {
  if (span <= 2 * DAY) return clock.format(t);
  return (span > 400 * DAY ? monthYear : day).format(t);
}

/** One observation's time: `Dec 7, 14:00`, `Dec 7`, `Dec 7, 2026`. */
export function pointDate(t: number, span: number, intraday: boolean): string {
  if (intraday) return dayClock.format(t);
  return (span > 300 * DAY ? dayYear : day).format(t);
}
