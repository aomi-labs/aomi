/**
 * Series colours. Each reads its `--aomi-chart-N` token when the theme
 * defines one; until then a stepped ramp of the accent stands in, so light
 * and dark both follow the theme.
 */
const RAMP = [100, 86, 73, 61, 50, 41, 34, 28];

export const TONES = RAMP.map(
  (share, index) =>
    `var(--aomi-chart-${index + 1}, color-mix(in oklab, var(--aomi-accent) ${share}%, var(--aomi-bg)))`,
);

/** The single-series colour: lines, and the leading bar. */
export const TONE = TONES[0]!;

/** Every other bar: the same hue, stepped back. */
export const TONE_QUIET = `color-mix(in oklab, ${TONE} 54%, var(--aomi-bg))`;

/** A value typed in the reply beside saved ones: hatched, not solid. */
export const HATCH =
  "repeating-linear-gradient(120deg, var(--aomi-muted) 0 2px, transparent 2px 4px)";
