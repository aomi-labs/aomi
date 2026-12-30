import { blades } from "../blades";
import type { Drawing } from "../drawing";
import { seriesOf, type GuidedVisual } from "../series";
import { beam } from "./beam";
import { fan } from "./fan";
import { keys } from "./keys";
import type { Draw } from "./measure";
import { sheet } from "./sheet";

const funding: Draw = (visual) => {
  const series = seriesOf(visual.rows.map(({ value }) => value));
  return series && blades(series, visual);
};

/** The drawing for a relation and event. "relation" alone is the general one,
 * for events without their own and for data that does not fit the special one. */
export const pictures: Record<string, Draw> = {
  comparison: fan,
  "comparison/rates": fan,
  "comparison/odds": beam,
  "share/holders": keys,
  range: sheet,
  "range/breakout": sheet,
  "series/funding": funding,
};

/** Turns checked data into a drawing. Undefined when the relation is not known
 * or the readings cannot be drawn truthfully. */
export function drawPicture(visual: GuidedVisual): Drawing | undefined {
  const { relation, event } = visual;
  const own = (key: string) =>
    Object.hasOwn(pictures, key) ? pictures[key]!(visual) : undefined;
  const drawing = own(`${relation}/${event}`);
  // Prices that do not work as a market say nothing as a plain comparison.
  if (drawing || event === "odds") return drawing;
  return own(relation);
}
