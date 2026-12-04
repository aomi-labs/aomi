/**
 * A decimal amount as chips and the review card show it: at most six
 * decimals, cut (never rounded up); dust reads "<0.000001". Anything that is
 * not a plain decimal is returned as given.
 */
export function shownAmount(whole: string): string {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(whole.trim());
  if (!match) return whole;
  const [, sign, integer, fraction = ""] = match;
  const cut = fraction.slice(0, 6).replace(/0+$/, "");
  if (/^0+$/.test(integer!) && !cut && /[1-9]/.test(fraction))
    return `${sign ? "-" : ""}<0.000001`;
  return cut ? `${sign}${integer}.${cut}` : `${sign}${integer}`;
}
