import type { Layer } from "./canvas";
import { drawPicture } from "./pictures";
import { readingAt, type GuidedVisual, type Reading } from "./series";
import { single } from "./single";

export type Drawing = {
  /** For styles and tests, as data-picture. */
  name: string;
  layer: Layer;
  /** What the picture says, for people who do not see it. */
  label?: string;
  /** The reading written under the picture when it has no caption. */
  reading?: Reading;
};

/** The one reading that is left when no picture fits: the newest of a series,
 * or the value itself. */
function valueOf(visual: GuidedVisual) {
  const value =
    visual.relation === "series"
      ? visual.rows.at(-1)?.value
      : readingAt(visual, "value");
  return value?.unit === "entity" ? undefined : value;
}

/** Turns checked data into a drawing. A caption describes its picture, so it
 * goes when the picture does. */
export function drawingOf(
  visual: GuidedVisual | undefined,
): Drawing & { caption?: string } {
  const drawing = visual && drawPicture(visual);
  return drawing
    ? { ...drawing, caption: visual.caption ?? undefined }
    : single(visual && valueOf(visual));
}
