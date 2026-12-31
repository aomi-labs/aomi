import { blades } from "../blades";
import type { Layer } from "../canvas";
import { circle, smooth, stroke } from "../paint";
import { readingAt, type GuidedVisual } from "../series";
import { beam } from "./beam";
import { fan } from "./fan";
import { keys } from "./keys";
import { pearlRest, type Drawing, type Draw } from "./measure";
import { ring } from "./ring";
import { sheet } from "./sheet";

/** What the backend sends, by relation and event. */
const pictures: Record<string, Draw> = {
  "comparison/odds": beam,
  "comparison/rates": fan,
  range: sheet,
  "range/breakout": sheet,
  "series/funding": blades,
  "share/holders": keys,
  "share/rewards": ring,
};

/** Turns checked data into a drawing. Undefined for any other relation or
 * event, and for readings that cannot be drawn truthfully. */
export function drawPicture(visual: GuidedVisual): Drawing | undefined {
  const { relation, event } = visual;
  const key = event ? `${relation}/${event}` : relation;
  return Object.hasOwn(pictures, key) ? pictures[key]!(visual) : undefined;
}

/** Nothing to measure: the pearl at rest, with slow rings that leave it. */
const restingPearl: Layer = {
  kind: "picture",
  rest: pearlRest,
  reach: 2.12,
  draw({ context, pearl, time, lean, rem }, _, shown) {
    for (let i = 0; i < 6; i++) {
      const out = (i + ((time * 0.1) % 1)) / 6;
      circle(
        context,
        pearl.x + lean * pearl.r * 0.1 * out,
        pearl.y,
        pearl.r * (1.1 + 1.02 * out ** 1.25) * (0.94 + 0.06 * smooth(shown)),
      );
      stroke(
        context,
        shown * 0.72 * smooth(out * 6) * (1 - out) ** 1.4,
        (1.3 * rem) / 16,
      );
    }
  },
};

/** A caption only applies to its picture. If we cannot draw it, show the
 * last reading of a series or the standalone value, then the pearl alone. */
export function drawingOf(visual: GuidedVisual | undefined): Drawing {
  const drawing = visual && drawPicture(visual);
  if (drawing) return { ...drawing, caption: visual.caption ?? undefined };
  const value =
    visual?.relation === "series"
      ? visual.rows.at(-1)?.value
      : visual && readingAt(visual, "value");
  const reading = value?.unit === "entity" ? undefined : value;
  return { name: reading ? "single" : "pearl", layer: restingPearl, reading };
}
