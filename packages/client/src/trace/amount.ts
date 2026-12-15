/** Digits an amount keeps, counted from its first non-zero one. */
const SIGNIFICANT = 4;
/** The finest step shown; anything smaller reads "<0.00000001". */
const MAX_DECIMALS = 8;
/** Abbreviations, largest first; an amount takes the first it exceeds, so
 * from 1M up (16,857,679 reads 16.86M). */
const UNITS = [
  { digits: 12, suffix: "T" },
  { digits: 9, suffix: "B" },
  { digits: 6, suffix: "M" },
] as const;

const grouped = (integer: string) =>
  integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** An exact value as it shows on hover or tap: every digit kept, the whole
 * part of each plain number grouped ("16857679.464198 USDC" reads
 * "16,857,679.464198 USDC"); fractions and hex are left alone. */
export const groupedExact = (text: string): string =>
  text.replace(
    /(^|[^\w.,])(\d{4,})(?!\w)/g,
    (_, lead: string, integer: string) => lead + grouped(integer),
  );

/** Which way a cut amount moves: to the nearest step, or away from / toward
 * zero so a bound never reads stricter than it is (a cap "up", a minimum
 * "down"). */
export type Rounding = "nearest" | "up" | "down";

/** `integer.fraction` rounded to `decimals` places by `round`, trailing
 * zeros dropped, except where an inexact amount rounded up keeps them, so a
 * cap shows the precision it was cut at (54.790992 reads "54.80"). */
function roundTo(
  integer: string,
  fraction: string,
  decimals: number,
  round: Rounding,
) {
  const rest = fraction.slice(decimals);
  const inexactUp = round === "up" && /[1-9]/.test(rest);
  const carry = round === "nearest" ? (rest[0] ?? "0") >= "5" : inexactUp;
  const value = (
    BigInt(`${integer}${fraction.padEnd(decimals, "0").slice(0, decimals)}`) +
    BigInt(carry ? 1 : 0)
  )
    .toString()
    .padStart(decimals + 1, "0");
  const whole = value.slice(0, value.length - decimals);
  const digits = value.slice(value.length - decimals);
  return { whole, cut: inexactUp ? digits : digits.replace(/0+$/, "") };
}

/**
 * A decimal amount the widget totals or decodes itself (trace sums, the
 * review card), by the host's chip rule: four significant digits with
 * thousands separators ("3.21", "0.000347", "50,000", "999,999"), never more
 * than eight decimals (smaller reads "<0.00000001"), abbreviated from 1M
 * ("16.86M", "1.2B"; past "T" the digits group: "1,000,000T").
 * Host chips arrive formatted. Callers put the exact value on hover and tap.
 * `round` rounds the magnitude (see `Rounding`). Anything that is not a plain
 * decimal is returned as given.
 */
export function shownAmount(
  exact: string,
  round: Rounding = "nearest",
): string {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(exact.trim());
  if (!match) return exact;
  const [, minus, digits, fraction = ""] = match;
  const integer = digits!.replace(/^0+(?=\d)/, "");
  const unit = UNITS.find(({ digits }) => integer.length > digits);
  const head = unit ? integer.slice(0, integer.length - unit.digits) : integer;
  const rest = unit ? integer.slice(head.length) + fraction : fraction;
  const cut = cutAmount(head, rest, round);
  // A carry into the next unit reads again: 999,999.9 is 1M, 999.96M is 1B.
  const whole = cut.split(".")[0]!.replace(/,/g, "");
  if (unit ? whole.length > 3 && unit !== UNITS[0] : whole.length > 6)
    return shownAmount(
      `${minus}${whole}${"0".repeat(unit?.digits ?? 0)}`,
      round,
    );
  return `${minus}${cut}${unit?.suffix ?? ""}`.replace(/^-(?=0$)/, "");
}

/** A whole-and-fraction magnitude to four significant digits, grouped. */
function cutAmount(integer: string, fraction: string, round: Rounding) {
  const zeros = integer === "0" ? /^0*/.exec(fraction)![0].length : 0;
  if (round === "nearest" && zeros >= MAX_DECIMALS && /[1-9]/.test(fraction))
    return `<0.${"0".repeat(MAX_DECIMALS - 1)}1`;
  const decimals =
    integer === "0"
      ? Math.min(MAX_DECIMALS, zeros + SIGNIFICANT)
      : Math.max(0, SIGNIFICANT - integer.length);
  const { whole, cut } = roundTo(integer, fraction, decimals, round);
  return cut ? `${grouped(whole)}.${cut}` : grouped(whole);
}

const usdFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const usdWhole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** `$107,272.24`; `whole` drops the cents (`$107,272`). */
export function formatUsd(value: number, whole = false): string {
  const shown = (whole ? usdWhole : usdFormat).format(Math.abs(value));
  return value < 0 && Math.abs(value) >= (whole ? 0.5 : 0.005)
    ? `-${shown}`
    : shown;
}
