/** Digits an amount keeps, counted from its first non-zero one. */
const SIGNIFICANT = 4;
/** The finest step shown; anything smaller reads "<0.00000001". */
const MAX_DECIMALS = 8;
/** Whole digits from which an amount abbreviates: 100,000,000 reads 100M. */
const ABBREVIATE_DIGITS = 9;
const UNITS = [
  { digits: 12, suffix: "T" },
  { digits: 9, suffix: "B" },
  { digits: 6, suffix: "M" },
] as const;

const grouped = (integer: string) =>
  integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Which way a cut amount moves: to the nearest step, or away from / toward
 * zero so a bound never reads stricter than it is (a cap "up", a minimum
 * "down"). */
export type Rounding = "nearest" | "up" | "down";

/** `integer.fraction` rounded to `decimals` places by `round`, trailing
 * zeros dropped. */
function rounded(
  integer: string,
  fraction: string,
  decimals: number,
  round: Rounding,
) {
  const rest = fraction.slice(decimals);
  const carry =
    round === "nearest"
      ? (rest[0] ?? "0") >= "5"
      : round === "up" && /[1-9]/.test(rest);
  const value = (
    BigInt(`${integer}${fraction.padEnd(decimals, "0").slice(0, decimals)}`) +
    BigInt(carry ? 1 : 0)
  )
    .toString()
    .padStart(decimals + 1, "0");
  const whole = value.slice(0, value.length - decimals);
  const cut = value.slice(value.length - decimals).replace(/0+$/, "");
  return { whole, cut };
}

/**
 * A decimal amount the widget totals or decodes itself (trace sums, the
 * review card), by the host's chip rule: four significant digits with
 * thousands separators ("3.21", "0.000347", "50,000", "17,099,677"), never
 * more than eight decimals (smaller reads "<0.00000001"), abbreviated only
 * from 100M ("123.5M", "1.2B"; past "T" the digits group: "1,000,000T").
 * Host chips arrive formatted. Callers put the exact value on hover. `round`
 * rounds the magnitude (see `Rounding`). Anything that is not a plain decimal
 * is returned as given.
 */
export function shownAmount(
  exact: string,
  round: Rounding = "nearest",
): string {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(exact.trim());
  if (!match) return exact;
  const [, minus, digits, fraction = ""] = match;
  const integer = digits!.replace(/^0+(?=\d)/, "");
  if (integer.length >= ABBREVIATE_DIGITS) {
    const unit = UNITS.find(({ digits }) => integer.length > digits)!;
    const head = integer.slice(0, integer.length - unit.digits);
    const tail = integer.slice(integer.length - unit.digits);
    return `${minus}${cutAmount(head, tail + fraction, round)}${unit.suffix}`;
  }
  return `${minus}${cutAmount(integer, fraction, round)}`.replace(
    /^-(?=0$)/,
    "",
  );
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
  const { whole, cut } = rounded(integer, fraction, decimals, round);
  return cut ? `${grouped(whole)}.${cut}` : grouped(whole);
}
