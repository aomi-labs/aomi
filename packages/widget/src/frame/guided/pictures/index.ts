import { blades } from "../blades";
import type { Drawing } from "../drawing";
import { seriesOf, type GuidedVisual } from "../series";
import { beam } from "./beam";
import { fan } from "./fan";
import { keys } from "./keys";
import type { Draw } from "./measure";
import { ring } from "./ring";
import { sheet } from "./sheet";

const funding: Draw = (visual) => {
  const series = seriesOf(visual.rows.map(({ value }) => value));
  return series && blades(series, visual);
};

/** What the backend sends, by relation and event. */
const pictures: Record<string, Draw> = {
  "comparison/odds": beam,
  "comparison/rates": fan,
  range: sheet,
  "range/breakout": sheet,
  "series/funding": funding,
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
