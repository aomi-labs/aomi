import type { Box, Layer } from "../canvas";
import { css, smooth, WHITE } from "../paint";
import { blend, clamp, type Colour } from "../pearl";
import { middle, say, shareOf, type Draw } from "./measure";

const SIDE = 10;
const RIGHT = [0.92, 0.25] as const;
const NEAR = [-0.52, 0.52] as const;
const SHADE: Colour = [36, 68, 107];
const size = (room: Box) => Math.min(room.height / 9.2, room.width / 15.4);

/** How far each of the 100 keys is up. A share between two whole keys lifts
 * the last one part of the way. */
export const liftsOf = (share: number) =>
  Array.from({ length: SIDE * SIDE }, (_, i) =>
    // Rounded, so that 0.29 of 100 is 29 keys and not a hair more.
    clamp(Math.round(share * 1e6) / 1e4 - i),
  );

const keysLayer = (share: number): Layer => {
  const lifts = liftsOf(share);
  return {
    kind: "picture",
    rest(_, room) {
      const key = size(room);
      const { x, y } = middle(room);
      return { x: x + key * 4.9, y: y - key * 2.9, r: key * 0.62, turn: 0 };
    },
    draw({ context, time }, room, shown) {
      const seen = smooth((shown - 0.3) / 0.65);
      const key = size(room);
      if (seen <= 0 || key <= 0) return;
      const { x, y } = middle(room);
      const half = (SIDE - 1) / 2;
      const left = x - half * (RIGHT[0] + NEAR[0]) * key;
      const top = y + key * 0.5 - half * (RIGHT[1] + NEAR[1]) * key;
      const cap = (px: number, py: number, scale: number, paint: string) => {
        const a = 0.43 * scale;
        context.save();
        context.transform(
          RIGHT[0] * key,
          RIGHT[1] * key,
          NEAR[0] * key,
          NEAR[1] * key,
          px,
          py,
        );
        context.beginPath();
        context.roundRect(-a, -a, 2 * a, 2 * a, 0.13);
        context.fillStyle = paint;
        context.fill();
        return () => context.restore();
      };
      for (let row = 0; row < SIDE; row++)
        for (let col = 0; col < SIDE; col++) {
          const n = (SIDE - 1 - row) * SIDE + col;
          const lift = lifts[n]! * smooth(seen * 3.2 - 1.1 - n * 0.011);
          const px = left + (col * RIGHT[0] + row * NEAR[0]) * key;
          const py = top + (col * RIGHT[1] + row * NEAR[1]) * key;
          const sway = 0.05 * Math.sin(time * 1.1 - col * 0.55 - row * 0.6);
          const up = key * (0.12 + lift * (0.42 + sway));
          context.globalAlpha = 0.26 * seen;
          cap(px + key * 0.05, py + key * 0.08, 1.03, css(SHADE))();
          context.globalAlpha = seen;
          const side = css(blend([59, 101, 150], [180, 194, 214], lift));
          const layers = Math.max(6, Math.ceil(up * 1.5));
          for (let i = 0; i <= layers; i++)
            cap(px, py - (up * i) / layers, 1 - (0.13 * i) / layers, side)();
          const done = cap(
            px,
            py - up,
            0.85,
            css(blend([106, 146, 192], WHITE, lift)),
          );
          context.strokeStyle = css(WHITE, 0.32 + 0.55 * lift);
          context.lineWidth = 0.02;
          context.stroke();
          done();
        }
      context.globalAlpha = 1;
    },
  };
};

export const keys: Draw = (visual) => {
  const found = shareOf(visual);
  return (
    found && {
      name: "keys",
      layer: keysLayer(found.share),
      label: `A board of 100 keys for the whole. The raised keys are the part. ${say(found.part)}. ${say(found.whole)}.`,
      reading: found.part,
    }
  );
};
