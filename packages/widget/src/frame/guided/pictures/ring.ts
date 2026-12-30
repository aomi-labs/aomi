import type { Layer } from "../canvas";
import { ball, circle, smooth, stroke, TAU } from "../paint";
import { paintBlush } from "../pearl";
import { middle, say, shareOf, type Draw } from "./measure";

const START = -Math.PI / 2;

/** The whole ring is all of it. The bright part goes as far round as the
 * share does, and a coral bead marks where it ends. */
const ringLayer = (share: number): Layer => ({
  kind: "picture",
  rest: (_, room) => ({
    ...middle(room),
    r: Math.min(room.height * 0.205, room.width * 0.18),
    turn: 0,
  }),
  draw({ context, rem, pearl: { x, y, r } }, _, shown) {
    const line = rem / 16;
    const radius = r * 1.62;
    const end = START + smooth(shown * 1.1) * share * TAU;
    circle(context, x, y, radius);
    stroke(context, shown * 0.28, line);
    if (share > 0)
      for (let i = 0; i < 4; i++) {
        context.beginPath();
        context.arc(x, y, radius + i * r * 0.075, START, end);
        stroke(context, shown * (i ? 0.5 - 0.11 * i : 1), (i ? 1 : 2.2) * line);
      }
    context.globalAlpha = shown;
    ball(
      context,
      paintBlush(),
      x + radius * Math.cos(end),
      y + radius * Math.sin(end),
      Math.max(6, r * 0.1),
    );
    context.globalAlpha = 1;
  },
});

export const ring: Draw = (visual) => {
  const found = shareOf(visual);
  return (
    found && {
      name: "ring",
      layer: ringLayer(found.share),
      label: `A ring for the whole. The bright part of it is the part. ${say(found.part)}. ${say(found.whole)}.`,
      reading: found.part,
    }
  );
};
