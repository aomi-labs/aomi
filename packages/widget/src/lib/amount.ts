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

/** `integer.fraction` rounded half up to `decimals` places, trailing zeros
 * dropped. */
function rounded(integer: string, fraction: string, decimals: number) {
  const digits = `${integer}${fraction.padEnd(decimals + 1, "0").slice(0, decimals + 1)}`;
  const value = ((BigInt(digits) + BigInt(5)) / BigInt(10))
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
 * from 100M ("123.5M", "1.2B"). Host chips arrive formatted. Callers put the
 * exact value on hover. Anything that is not a plain decimal is returned as
 * given.
 */
export function shownAmount(exact: string): string {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(exact.trim());
  if (!match) return exact;
  const [, minus, digits, fraction = ""] = match;
  const integer = digits!.replace(/^0+(?=\d)/, "");
  if (integer.length >= ABBREVIATE_DIGITS) {
    const unit = UNITS.find(({ digits }) => integer.length > digits)!;
    const head = integer.slice(0, integer.length - unit.digits);
    const tail = integer.slice(integer.length - unit.digits);
    return `${minus}${shownAmount(`${head}.${tail}`)}${unit.suffix}`;
  }
  const zeros = integer === "0" ? /^0*/.exec(fraction)![0].length : 0;
  if (zeros >= MAX_DECIMALS && /[1-9]/.test(fraction))
    return `${minus}<0.${"0".repeat(MAX_DECIMALS - 1)}1`;
  const decimals =
    integer === "0"
      ? Math.min(MAX_DECIMALS, zeros + SIGNIFICANT)
      : Math.max(0, SIGNIFICANT - integer.length);
  const { whole, cut } = rounded(integer, fraction, decimals);
  const sign = whole === "0" && !cut ? "" : minus;
  return cut ? `${sign}${grouped(whole)}.${cut}` : `${sign}${grouped(whole)}`;
}
