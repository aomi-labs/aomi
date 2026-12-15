/** `+2.40%`, `−0.35 pp`, `0.00%`: signed, and neutral at zero. */
export function formatChange(delta: number, unit: "%" | " pp" = "%"): string {
  const fixed = Math.abs(delta).toFixed(2);
  const sign = Number(fixed) === 0 ? "" : delta > 0 ? "+" : "−";
  return `${sign}${fixed}${unit}`;
}
