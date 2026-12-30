import type { Layer } from "../canvas";
import { css, smooth, TAU, WHITE } from "../paint";
import { mix } from "../pearl";
import { measured, middle, say, settle, unitIn, type Draw } from "./measure";

export type Place = {
  /** -1 to 1. Below 0 the value is under the range, above 0 it is over it. */
  leave: number;
  /** 0 at the low and 1 at the high, for a value inside. */
  along: number;
};

/** Where a value is, seen from its range. */
export function placeOf(low: number, high: number, current: number): Place {
  const width = high - low;
  if (current >= low && current <= high)
    return { leave: 0, along: width ? (current - low) / width : 0.5 };
  const edge = current < low ? low : high;
  // A price is measured in percent of the edge it crossed. A range at or
  // under zero has no such percent, so its own width is the measure.
  const size = low > 0 ? edge : width || Math.abs(edge) || Math.abs(current);
  return {
    leave: settle((current / size - edge / size) * 100, 5.65),
    along: 0.5,
  };
}

const LINES = 27;
const STEPS = 150;
const FAR = 2.7;
const WIDE = 1.02;
const BINS = 1200;
/** How far to each side of the middle the range reaches. */
const REACH = 0.55;
const shift = (leave: number) => (leave > 0 ? 0.13 : 0.34) * leave;
const level = (leave: number) =>
  0.02 - (1.02 * leave - 0.8) * 0.62 - 0.42 + shift(leave);

/** The flat sheet is the range. A pearl inside it rests on the sheet, left for
 * the low and right for the high. A pearl outside pushes the sheet down or
 * lifts it up, by how far it has gone. */
const sheetLayer = ({ leave, along }: Place): Layer => {
  const aside = (along * 2 - 1) * REACH;
  return {
    kind: "picture",
    rest({ rem }, room) {
      const unit = unitIn(room, rem, 2, 1.24);
      const { x, y } = middle(room);
      const r = 0.135 * unit;
      return {
        x: x + aside * unit,
        y: y + level(leave) * unit - r * 0.97,
        r,
        turn: 0,
      };
    },
    draw({ context, rem, time, pearl }, room, shown) {
      const unit = unitIn(room, rem, 2, 1.24);
      if (!unit) return;
      const { x, y } = middle(room);
      const bend = leave * smooth(shown * 1.1 - 0.1);
      const line = (1.15 * rem) / 16 / unit;
      context.globalAlpha = shown;
      context.translate(x, y);
      context.scale(unit, unit);
      const height = (px: number, depth: number) => {
        const away = px * px * 10 + depth * depth * 5.5;
        return (
          1.02 * bend * Math.exp(-away) +
          0.01 *
            Math.sin(px * 4 + depth * 3 + time * 0.7) *
            (1 - Math.exp(-away * 1.5))
        );
      };
      // The highest and lowest line so far in each column. What lies between
      // them is hidden, because the lines are drawn from near to far.
      const up = new Float32Array(BINS).fill(9);
      const low = new Float32Array(BINS).fill(-9);
      const bin = (px: number) =>
        Math.max(
          0,
          Math.min(
            BINS - 1,
            Math.round(((px / WIDE) * 0.42 + 0.5) * (BINS - 1)),
          ),
        );
      for (let j = 0; j < LINES; j++) {
        const part = j / (LINES - 1);
        const depth = mix(-0.95, 1.25, part);
        const near = FAR / (FAR + depth);
        const points: [number, number][] = [];
        for (let i = 0; i <= STEPS; i++) {
          const px = (mix(-WIDE, WIDE, i / STEPS) / near) * 0.93;
          const z = height(px, depth);
          points.push([
            px * near,
            0.02 - (z - 0.8) * near * 0.62 - 0.42 + shift(bend),
          ]);
        }
        context.save();
        if (depth > -0.02) {
          context.beginPath();
          context.rect(-3, -3, 6, 6);
          context.arc(
            (pearl.x - x) / unit,
            (pearl.y - y) / unit,
            (pearl.r * 0.99) / unit,
            0,
            TAU,
            true,
          );
          context.clip("evenodd");
        }
        context.beginPath();
        let pen = false;
        for (const point of points) {
          const at = bin(point[0]);
          const seen =
            point[1] <= up[at]! + 0.0015 || point[1] >= low[at]! - 0.0015;
          if (seen && pen) context.lineTo(...point);
          else if (seen) context.moveTo(...point);
          pen = seen;
        }
        for (let i = 0; i < STEPS; i++) {
          const [from, to] = [bin(points[i]![0]), bin(points[i + 1]![0])];
          for (let at = from; at <= to; at++) {
            const own = mix(
              points[i]![1],
              points[i + 1]![1],
              to > from ? (at - from) / (to - from) : 0,
            );
            up[at] = Math.min(up[at]!, own);
            low[at] = Math.max(low[at]!, own);
          }
        }
        const light = mix(0.95, 0.16, part ** 0.8);
        const fade = context.createLinearGradient(-WIDE, 0, WIDE, 0);
        fade.addColorStop(0, css(WHITE, 0));
        fade.addColorStop(0.3, css(WHITE, light));
        fade.addColorStop(0.7, css(WHITE, light));
        fade.addColorStop(1, css(WHITE, 0));
        context.strokeStyle = fade;
        context.lineWidth = line * mix(1.25, 0.85, part);
        context.stroke();
        context.restore();
      }
    },
  };
};

export const sheet: Draw = (visual) => {
  const found = measured(visual, ["low", "high", "current"]);
  if (!found) return;
  const [low, high, current] = found.numbers as [number, number, number];
  if (low > high) return;
  const place = placeOf(low, high, current);
  const where =
    current < low
      ? "The pearl has sunk below it"
      : current > high
        ? "The pearl has risen above it"
        : "The pearl rests on it";
  return {
    name: "sheet",
    layer: sheetLayer(place),
    label: `A flat sheet for the range. ${where}. ${found.readings.map(say).join(". ")}.`,
    reading: found.readings[2],
  };
};
