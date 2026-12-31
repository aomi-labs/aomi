import type { Box, Layer, View } from "../canvas";
import { ball, css, cut, smooth, stroke, WHITE } from "../paint";
import { mix, paintBlush, paintPearl } from "../pearl";
import { formatReading, type Reading } from "../series";
import { plainMetric, plainPair } from "../words";
import { measured, type Draw, type Ends } from "./measure";

const THREADS = 9;

type Pair = readonly [number, number];

/** Both values as shares of the larger one, and the heights they span. */
function scaleOf(values: Pair) {
  const most = Math.max(...values.map(Math.abs)) || 1;
  // Divided first, so that the largest numbers do not overflow.
  const [chosen, other] = values.map((value) => value / most) as [
    number,
    number,
  ];
  const top = Math.max(0, chosen, other);
  const bottom = Math.min(0, chosen, other);
  const spread = Math.max(top - bottom, 0.5);
  return { chosen, other, spread, centre: (top + bottom) / 2 };
}

/** Two values leave the same pearl, which stands at zero. How far each end is
 * above or below the pearl is the value itself, so the two stay in proportion. */
const fanLayer = (values: Pair): Layer => {
  const { chosen, other, spread, centre } = scaleOf(values);

  // .aomi-guided-ends in stage.css puts the words beside the ends by the same
  // sizes. Change both together.
  const measure = (room: Box, rem: number) => {
    const width = Math.min(room.width * 0.86, 34 * rem);
    const height = Math.min(room.height * 0.7, width * 0.78, 28 * rem);
    const r = Math.min(1.875 * rem, room.height * 0.07);
    const x = room.x + (room.width - width) / 2 + r;
    const end = room.x + (room.width + width) / 2 - 0.7 * rem;
    const rise = height / spread;
    const zero = room.y + room.height / 2 + centre * rise;
    return { x, end, r, zero, at: (value: number) => zero - value * rise };
  };
  return {
    kind: "picture",
    rest({ rem }: View, room) {
      const { x, zero, r } = measure(room, rem);
      return { x, y: zero, r, turn: 0 };
    },
    draw({ context, rem, pearl }, room, shown) {
      const { end, at } = measure(room, rem);
      const { x, y, r } = pearl;
      const line = rem / 16;
      const open = smooth(shown * 1.15);
      const across = (gradient: CanvasGradient, width: number) => {
        context.strokeStyle = gradient;
        context.lineWidth = width;
        context.stroke();
      };
      for (let i = 0; i <= THREADS; i++) {
        const target = at(mix(other, chosen, i / THREADS));
        context.beginPath();
        for (let step = 0; step <= 70; step++) {
          const along = (step / 70) * open;
          context.lineTo(
            x + (end - x) * along,
            y + (target - y) * along ** 1.3,
          );
        }
        if (i === 0 || i === THREADS) stroke(context, shown, 2 * line);
        else {
          const fade = context.createLinearGradient(x, 0, end, 0);
          fade.addColorStop(0.12, css(WHITE, 0));
          fade.addColorStop(0.6, css(WHITE, 0.42 * shown));
          across(fade, line);
        }
      }
      const zero = context.createLinearGradient(x, 0, end, 0);
      zero.addColorStop(0, css(WHITE, 0.5 * shown));
      zero.addColorStop(1, css(WHITE, 0.15 * shown));
      context.beginPath();
      context.moveTo(x + r, y);
      context.lineTo(end, y);
      across(zero, line);

      cut(context, x, y, r);
      context.globalAlpha = shown * smooth((open - 0.8) * 5);
      const bead = 0.5625 * rem;
      ball(context, paintBlush(), end, at(other), bead);
      ball(context, paintPearl(), end, at(chosen), bead);
      context.globalAlpha = 1;
    },
  };
};

export const fan: Draw = (visual) => {
  const pair = measured(visual, ["chosen", "other"]);
  if (!pair) return;
  const readings = pair.readings as [Reading, Reading];
  const values = pair.numbers as [number, number];
  const { chosen, other, spread, centre } = scaleOf(values);
  const { names, where } = plainPair(readings);
  const rows = readings.map((reading, i) => ({
    name: names[i]!,
    value: formatReading(reading),
  }));
  if (other > chosen) rows.reverse();
  const [older] = [...readings].sort(
    (a, b) => Date.parse(a.asOf) - Date.parse(b.asOf),
  );
  const ends: Ends = {
    rows,
    middle: (centre - (chosen + other) / 2) / spread,
    half: Math.abs(chosen - other) / 2 / spread,
    note: [where, plainMetric(readings[0].metric)].filter(Boolean).join(" · "),
    asOf: older!.asOf,
  };
  return {
    name: "fan",
    layer: fanLayer(values),
    label: "Two lines leave one pearl at zero and end at their values.",
    ends,
  };
};
