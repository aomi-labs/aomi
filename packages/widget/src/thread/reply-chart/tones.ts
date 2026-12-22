/** Alternate lighter and darker accent steps unless the host supplies series colours. */
const RAMP = [100, 57, 81, 40, 68, 32, 90, 48];

export const TONES = RAMP.map(
  (share, index) =>
    `var(--aomi-chart-${index + 1}, color-mix(in oklab, var(--aomi-accent) ${share}%, var(--aomi-bg)))`,
);

/** The single-series colour: lines, and the leading bar. */
export const TONE = TONES[0]!;

/** Every other bar: the same hue, stepped back. */
export const TONE_QUIET = `color-mix(in oklab, ${TONE} 68%, var(--aomi-bg))`;

/** A value typed in the reply beside saved ones: hatched, not solid. */
export const HATCH =
  "repeating-linear-gradient(120deg, var(--aomi-muted) 0 2px, transparent 2px 4px)";
