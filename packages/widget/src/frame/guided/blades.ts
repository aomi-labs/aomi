import type { Layer } from "./canvas";
import { css, smooth, WHITE } from "./paint";
import { blend, clamp, type Colour } from "./pearl";
import {
  formatReading,
  formatTime,
  type GuidedVisual,
  type Reading,
  type Series,
} from "./series";
import type { Drawing } from "./drawing";

type Point = readonly [number, number];
const BLUE: Colour = [43, 79, 128];
const LAST: Colour = [221, 167, 159];
const LAST_LOW: Colour = [189, 130, 123];
const LAST_EDGE: Colour = [235, 196, 186];
/** Half a blade's height, the camera's distance and the camera's height. */
const HALF = 0.52;
const FAR = 2.6;
const EYE = 0.16;

/** How far each blade turns, from -1 to 1. 0 is edge on. The largest reading
 * always turns the same way far, and the rest follow it. */
export function turnsOf({ blades }: Series) {
  const most = Math.max(...blades.map(({ value }) => Math.abs(value)));
  return blades.map(({ value }) =>
    most
      ? Math.sign(value) * (1 - Math.exp(-Math.abs(value) / (most * 0.786)))
      : 0,
  );
}

const at = (x: number, y: number, z: number): Point => {
  const near = FAR / (FAR + z);
  return [x * near, -(y - EYE) * near - EYE + 0.02];
};

/** One blade for each reading, at its own time. It leans one way above zero
 * and the other way below, and the newest one is coral. A period with no
 * reading leaves its place empty. */
export const bladesLayer = (series: Series): Layer => {
  const turns = turnsOf(series);
  const reach = Math.min(0.84, 0.11 / series.pitch);
  const width = reach * series.pitch * 0.96;
  return {
    kind: "picture",
    rest: (_, room) => ({
      x: room.x + room.width / 2,
      y: room.y + room.height / 2,
      r: 0.5,
      turn: 0,
    }),
    draw({ context, rem, time, lean }, room, shown) {
      const unit = Math.min(
        Math.min(room.width, 40 * rem) / 2.12,
        room.height / 1.36,
      );
      if (unit <= 0) return;
      const open = smooth(shown * 1.2 - 0.2);
      const last = turns.at(-1)!;
      context.globalAlpha = smooth(shown * 2);
      context.translate(room.x + room.width / 2, room.y + room.height / 2);
      context.scale(unit, unit);
      const path = (points: readonly Point[]) => {
        context.beginPath();
        for (const point of points) context.lineTo(...point);
        context.closePath();
      };
      const placed = series.blades.map(({ along }, i) => {
        // The blades start together and turn to their readings, left to right.
        const turn =
          turns[i]! - last * smooth((along - 0.12) / 0.88) * (1 - open);
        const angle =
          clamp((turn + 1) / 2) * Math.PI * 0.94 -
          Math.PI * 0.47 +
          0.025 * Math.sin(time * 0.6 - i * 0.32) +
          0.1 * lean * Math.sin(along * Math.PI);
        return {
          turn,
          face: Math.abs(Math.sin(angle)),
          x: (along * 2 - 1) * reach,
          dx: width * Math.sin(angle),
          dz: width * Math.cos(angle) * 2.2,
        };
      });

      for (const { x, dx, dz } of placed) {
        const shadow = [
          at(x - dx, -HALF, -dz),
          at(x + dx, -HALF, dz),
          at(x + dx + 0.3, -HALF, dz - 0.62),
          at(x - dx + 0.3, -HALF, -dz - 0.62),
        ];
        const fade = context.createLinearGradient(
          0,
          shadow[1]![1],
          0,
          shadow[2]![1],
        );
        fade.addColorStop(0, css(BLUE, 0.63));
        fade.addColorStop(1, css(BLUE, 0));
        path(shadow);
        context.fillStyle = fade;
        context.fill();
      }
      context.lineWidth = 0.9 / unit;
      placed.forEach(({ x, dx, dz, face, turn }, i) => {
        const newest = i === placed.length - 1;
        const above = turn >= 0;
        const paint = context.createLinearGradient(0, -HALF, 0, HALF);
        paint.addColorStop(
          0,
          css(
            newest
              ? LAST
              : above
                ? blend([197, 211, 230], WHITE, face)
                : blend([110, 147, 192], [58, 98, 147], face),
          ),
        );
        paint.addColorStop(
          1,
          css(
            newest
              ? LAST_LOW
              : above
                ? blend([143, 170, 204], [217, 224, 234], face)
                : blend([86, 121, 159], [47, 84, 130], face),
          ),
        );
        path([
          at(x - dx, HALF, -dz),
          at(x + dx, HALF, dz),
          at(x + dx, -HALF, dz),
          at(x - dx, -HALF, -dz),
        ]);
        context.fillStyle = paint;
        context.fill();
        context.strokeStyle = newest
          ? css(LAST_EDGE)
          : css(WHITE, above ? 0.95 : 0.75);
        context.stroke();
      });
    },
  };
};

/** What the blades say, for people who do not see them. */
function describe({ blades, missing, earlier }: Series, readings: Reading[]) {
  const first = readings[earlier]!;
  const latest = readings.at(-1)!;
  return [
    `${latest.subject}, ${latest.metric}: ${blades.length} readings from ${formatTime(first.asOf)} to ${formatTime(latest.asOf)}.`,
    `The latest is ${formatReading(latest)}.`,
    missing > 0 &&
      `${missing} ${missing === 1 ? "period has" : "periods have"} no reading.`,
    earlier > 0 && `${earlier} earlier readings are not drawn.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function blades(series: Series, { rows }: GuidedVisual): Drawing {
  const readings = rows.map(({ value }) => value);
  return {
    name: "blades",
    layer: bladesLayer(series),
    label: describe(series, readings),
    reading: readings.at(-1),
  };
}
