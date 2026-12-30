import { blades } from "./blades";
import type { Layer } from "./canvas";
import { pictureOf, type GuidedVisual, type Reading } from "./series";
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
/** Turns checked data into a drawing. */
export function drawingOf(
  visual: GuidedVisual | undefined,
): Drawing & { caption?: string } {
  const picture = pictureOf(visual);
  // A caption describes its picture, so it goes when the picture does.
  return picture.kind === "blades"
    ? {
        ...blades(picture.series, visual!),
        caption: visual!.caption ?? undefined,
      }
    : single(picture.kind === "value" ? picture.reading : undefined);
}
