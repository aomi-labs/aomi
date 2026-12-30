import type { Layer } from "./canvas";
import { circle, smooth, stroke } from "./paint";
import type { Reading } from "./series";
import type { Drawing } from "./drawing";

/** Nothing to measure: the pearl at rest, with slow rings that leave it. */
const restingPearl: Layer = {
  kind: "picture",
  rest: (_, room) => ({
    x: room.x + room.width / 2,
    y: room.y + room.height / 2,
    r: Math.min(room.height * 0.205, room.width * 0.18),
    turn: 0,
  }),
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

/** One reading under the pearl, or the pearl alone. */
export const single = (reading?: Reading): Drawing => ({
  name: reading ? "single" : "pearl",
  layer: restingPearl,
  reading,
});
