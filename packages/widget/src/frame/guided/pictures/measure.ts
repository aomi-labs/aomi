import type { Box, View, Layer } from "../canvas";
import {
  formatReading,
  formatTime,
  numberOf,
  readingAt,
  type GuidedVisual,
  type Reading,
  type Series,
} from "../series";
import { plainMetric, plainSubject } from "../words";

export type Drawing = {
  /** For styles and tests, as data-picture. */
  name: string;
  layer: Layer;
  /** What the picture says, for people who do not see it. */
  label?: string;
  /** The reading written under the picture when it has no caption. */
  reading?: Reading;
  caption?: string;
  /** Words beside two ends of the drawing, the upper one first. */
  ends?: Ends;
};
export type Ends = {
  rows: { name: string; value: string }[];
  /** How far the middle of the two is below the middle of the room, and half
   * the way between them, both as shares of the drawing's height. */
  middle: number;
  half: number;
  /** What the two share, and when the older one was read. */
  note: string;
  asOf: string;
};

/** Turns checked data into a drawing. Undefined when the readings cannot be
 * drawn truthfully. */
export type Draw = (visual: GuidedVisual) => Drawing | undefined;
type Measured = { readings: Reading[]; numbers: number[] };

/** The numbers behind some roles, in one unit. Undefined when a role is
 * missing, is not a number, or is counted in another unit. */
export function measured(
  visual: GuidedVisual,
  roles: readonly string[],
): Measured | undefined {
  const readings: Reading[] = [];
  const numbers: number[] = [];
  for (const role of roles) {
    const reading = readingAt(visual, role);
    const value = numberOf(reading);
    if (!reading || value === undefined || reading.unit === "entity") return;
    if (readings[0] && reading.unit !== readings[0].unit) return;
    readings.push(reading);
    numbers.push(value);
  }
  return { readings, numbers };
}

/** How much of the whole a part is, from 0 to 1. A part that is negative or
 * larger than its whole is not a share of it. */
export function shareOf(visual: GuidedVisual) {
  const found = measured(visual, ["part", "whole"]);
  if (!found) return;
  const [some, all] = found.numbers as [number, number];
  if (!(all > 0) || some < 0 || some > all) return;
  const [first, second] = found.readings as [Reading, Reading];
  return { share: some / all, part: first, whole: second };
}

/** A number of any size as a turn or a height from -1 to 1. It is 1 - 1/e of
 * the way at `scale`. */
export const settle = (value: number, scale: number) =>
  Math.sign(value) * (1 - Math.exp(-Math.abs(value) / scale));

/** One reading in words. */
export const say = (reading: Reading) =>
  `${plainSubject(reading)}, ${plainMetric(reading.metric)}: ${formatReading(reading)}`;

export const saySeries = (
  { blades, missing, earlier }: Series,
  readings: readonly Reading[],
) => {
  const latest = readings.at(-1)!;
  return [
    `${plainSubject(latest)}, ${plainMetric(latest.metric)}: ${blades.length} readings from ${formatTime(readings[earlier]!.asOf)} to ${formatTime(latest.asOf)}.`,
    `The latest is ${formatReading(latest)}.`,
    missing > 0 &&
      `${missing} ${missing === 1 ? "period has" : "periods have"} no reading.`,
    earlier > 0 && `${earlier} earlier readings are not drawn.`,
  ]
    .filter(Boolean)
    .join(" ");
};

export const middle = (room: Box) => ({
  x: room.x + room.width / 2,
  y: room.y + room.height / 2,
});

export const pearlRest = (_: View, room: Box) => ({
  ...middle(room),
  r: Math.min(room.height * 0.205, room.width * 0.18),
  turn: 0,
});

/** Pictures that need no pearl leave it hidden behind them. */
export const noPearl = (_: View, room: Box) => ({
  ...middle(room),
  r: 0.5,
  turn: 0,
});

/** Pixels in one unit of a picture that is `width` by `height` units. */
export const unitIn = (room: Box, rem: number, width: number, height: number) =>
  Math.max(
    0,
    Math.min(Math.min(room.width, 40 * rem) / width, room.height / height),
  );
