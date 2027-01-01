import type { Box } from "./canvas";
import { css, noise, resize, smooth } from "./paint";
import {
  AIR,
  blend,
  clamp,
  DEEP,
  LIGHT,
  MID,
  mix,
  WARM,
  type Colour,
} from "./pearl";

/** A white key. Lengths are in keys, and `x` is its left side from the middle
 * of the board. Row 0 is the nearest. */
export type PadKey = { x: number; row: 0 | 1; units: number; coral?: boolean };
/** How many keys wide the pad is. */
export const PAD = 7;

/** How far the front row is from the eye. */
const NEAR = 3;
const FAR = 42;
/** A cap above and below the board's own level, and its rounded edge. */
const TOP = 0.44;
const FOOT = -0.5;
const EDGE = 0.1;
/** Pixels of a button for one key's width. */
const GRAIN = 128;

const scaled = (colour: Colour, by: Colour | number): Colour => {
  const f = typeof by === "number" ? ([by, by, by] as const) : by;
  return [colour[0] * f[0], colour[1] * f[1], colour[2] * f[2]];
};
const PAPER: Colour = [244, 238, 236];
const CORAL: Colour = [223, 165, 155];
const DUSK = blend(WARM, LIGHT, 0.1);
const HAZE = blend(MID, AIR, 0.35);
const GROUND = scaled(blend(DEEP, MID, 0.25), 0.86);
type Paint = { base: Colour; shade: Colour; lip: number };

/** A face that looks up by `up`, with the evening light from the upper left.
 * `side` is how much of it the face gets when it stands upright. */
const lit = (
  { base, shade, lip: bright }: Paint,
  up: number,
  side: number,
  high: number,
): Colour => {
  const light =
    0.66 + 0.38 * Math.max(0, Math.sqrt(1 - up * up) * side + up * 0.84);
  const lip =
    bright * smooth((up - 0.35) / 0.4) * (1 - smooth((up - 0.86) / 0.125));
  const body = scaled(
    scaled(base, blend(shade, [1, 1, 1], smooth((up - 0.45) / 0.5))),
    light * mix(0.8, 1, smooth(high / 0.75)),
  );
  return [body[0] + 41 * lip, body[1] + 43 * lip, body[2] + 48 * lip];
};

/** Draws the keyboard of the amount page: keys to the horizon, with the pad's
 * white keys in front. It lays each button over its key. What is behind the
 * pad never moves, so it is painted once for each size. */
export function createPad() {
  const back = document.createElement("canvas");
  let size = "";
  let painted = "";
  return (
    context: CanvasRenderingContext2D,
    room: Box,
    keys: readonly PadKey[],
    down: readonly number[],
    buttons: NodeListOf<HTMLButtonElement>,
  ) => {
    const { canvas } = context;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const geometry = [canvas.width, canvas.height, ...Object.values(room)];
    const wide = geometry.join();
    const state = [
      wide,
      ...keys.map(({ x, units }) => x + ":" + units),
      ...keys.map((_, n) => down[n]!.toFixed(3)),
    ].join();
    if (state === painted) return;
    painted = state;

    // The horizon is under the words, and the front row above the message box.
    const middle = width / 2;
    const horizon = Math.round(room.y + height * 0.045);
    const end = room.y + room.height - height * 0.035;
    const lens = (Math.min(width - 120, height * 1.2) * NEAR) / PAD;
    const eye = ((end - horizon) * NEAR) / lens + 0.62;
    const at = (x: number, y: number, z: number) =>
      [middle + (lens * x) / z, horizon + (lens * (eye - y)) / z] as const;

    const key = (
      on: CanvasRenderingContext2D,
      x: number,
      row: number,
      units: number,
      up: number,
      paint: Paint,
    ) => {
      const z = row + 0.5;
      const centre = x + units / 2;
      const clear = smooth((40 - z) / 27);
      const mist = blend(
        HAZE,
        DUSK,
        Math.exp(-(((at(0, up, z)[1] - horizon) / height / 0.036) ** 2)),
      );
      const colour = (up: number, side: number, high: number) =>
        css(blend(mist, lit(paint, up, side, high), clear));
      /** One level of the cap, from its foot to its top. */
      const level = (y: number, inset: number) => {
        const k = (y - FOOT) / (TOP - FOOT);
        const lean = 0.0956 * k * k * (1.6 - 0.6 * k) + 0.045 + inset;
        const w = units / 2 - lean;
        const d = 0.5 - lean;
        const r = Math.max(0.02, EDGE - inset * 0.5);
        const p = (a: number, b: number) => at(centre + a, up + y, z + b);
        on.beginPath();
        on.moveTo(...p(-w + r, -d));
        for (const [a, b, c, e] of [
          [w, -d, 0, 1],
          [w, d, -1, 0],
          [-w, d, 0, -1],
          [-w, -d, 1, 0],
        ] as const) {
          on.lineTo(...p(a - (e ? e * r : 0), b - (c ? -c * r : 0)));
          on.quadraticCurveTo(...p(a, b), ...p(a + c * r, b + e * r));
        }
        on.closePath();
        return { left: p(-w, -d)[0], right: p(w, -d)[0], r: (lens * r) / z };
      };
      /** Light from the left, the front, and the side in the shade. */
      const body = (y: number, inset: number, rise: number) => {
        const { left, right, r } = level(y, inset);
        const high = (y + 0.62) / 1.06;
        if (row > 14) on.fillStyle = colour(rise, 0.3, high);
        else {
          const fill = on.createLinearGradient(left - r, 0, right + r, 0);
          const turn = (2 * r) / (right - left + 2 * r);
          fill.addColorStop(0, colour(rise, 0.45, high));
          fill.addColorStop(turn, colour(rise, 0.3, high));
          fill.addColorStop(1 - turn, colour(rise, 0.3, high));
          fill.addColorStop(1, colour(rise, -0.45, high));
          on.fillStyle = fill;
        }
        on.fill();
      };
      const shoulder = TOP - EDGE;
      const levels = Math.ceil(clamp(lens / z / 90) * 44) + 1;
      for (let i = 0; i <= levels; i++)
        body(mix(FOOT, shoulder, i / levels), 0, 0.2);
      const turns = row < 7 ? 16 : row < 14 ? 4 : 1;
      for (let i = 1; i <= turns; i++) {
        const a = (i / turns) * (Math.PI / 2);
        body(
          shoulder + EDGE * Math.sin(a),
          EDGE * (1 - Math.cos(a)) * 0.8,
          Math.sin(a),
        );
      }
    };
    const blue = (on: CanvasRenderingContext2D, x: number, row: number) => {
      const own = noise(x, row);
      key(on, x, row, 1, 0.05 * noise(row, x), {
        base: blend(
          blend(DEEP, MID, 0.55),
          blend(MID, AIR, 0.32),
          own * 0.75 + 0.12,
        ),
        shade: [0.74, 0.78, 0.86],
        lip: 0.6 * smooth((16 - row) / 12),
      });
    };
    /** From both ends to the middle, so a nearer key covers the next one. */
    const line = (on: CanvasRenderingContext2D, row: number) => {
      const own = keys.flatMap((k, n) =>
        k.row === row - NEAR ? [{ ...k, n }] : [],
      );
      const out = Math.ceil((middle * (row + 1)) / lens) + 1;
      const cells: { x: number; units: number; draw: () => void }[] = own.map(
        ({ x, units, coral, n }) => ({
          x,
          units,
          draw: () =>
            key(on, x, row, units, 0.2 - 0.24 * down[n]!, {
              base: coral ? CORAL : PAPER,
              shade: coral ? [0.8, 0.66, 0.72] : [0.76, 0.8, 0.9],
              lip: 0.8,
            }),
        }),
      );
      for (let i = -out; i < out; i++) {
        const x = i + (PAD % 2) / 2;
        if (own.some((k) => x >= k.x && x < k.x + k.units)) continue;
        cells.push({ x, units: 1, draw: () => blue(on, x, row) });
      }
      const far = (c: { x: number; units: number }) =>
        Math.abs(c.x + c.units / 2);
      cells.sort((a, b) => far(b) - far(a)).forEach(({ draw }) => draw());
    };

    if (size !== wide) {
      size = wide;
      resize(back, canvas.width, canvas.height);
      const on = back.getContext("2d")!;
      on.setTransform(context.getTransform());
      on.clearRect(0, 0, width, height);
      // The last light over the horizon.
      const reach = height * 0.16;
      const dusk = on.createLinearGradient(0, horizon - reach, 0, horizon);
      for (let i = 0; i <= 24; i++) {
        const over = (1 - i / 24) * 0.16;
        dusk.addColorStop(
          i / 24,
          css(
            DUSK,
            0.9 * Math.exp(-((over / 0.028) ** 2)) +
              0.1 * Math.exp(-over * 14) * smooth(i / 8),
          ),
        );
      }
      on.fillStyle = dusk;
      on.fillRect(0, horizon - reach, width, reach);
      const ground = on.createLinearGradient(0, horizon, 0, height);
      for (let i = 0; i <= 48; i++) {
        const f = (i / 48) ** 2;
        const under = f * (height - horizon);
        const z = (lens * (eye - FOOT)) / Math.max(under, 0.01);
        const mist = blend(
          HAZE,
          DUSK,
          Math.exp(-((under / height / 0.036) ** 2)),
        );
        ground.addColorStop(f, css(blend(mist, GROUND, smooth((40 - z) / 27))));
      }
      on.fillStyle = ground;
      on.fillRect(0, horizon, width, height - horizon);
      for (let row = FAR; row > NEAR + 1; row--) line(on, row);
    }
    context.clearRect(0, 0, width, height);
    context.drawImage(back, 0, 0, width, height);
    for (let row = NEAR + 1; row > 0; row--) line(context, row);

    // The browser lays each button on its key with the same perspective.
    const x = middle - room.x;
    const y = horizon - room.y;
    const k = 1 / GRAIN;
    keys.forEach((place, n) => {
      const button = buttons[n];
      if (!button) return;
      const inset = 0.14;
      const z = NEAR + place.row + 1 - inset;
      const left = place.x + inset;
      const deep = eye - (0.2 - 0.24 * down[n]! + TOP);
      button.style.width = `${(place.units - 2 * inset) * GRAIN}px`;
      button.style.height = `${(1 - 2 * inset) * GRAIN}px`;
      button.style.transform = `matrix3d(${[
        ...[lens * k, 0, 0, 0],
        ...[-x * k, -y * k, 0, -k],
        ...[0, 0, 1, 0],
        ...[x * z + lens * left, y * z + lens * deep, 0, z],
      ].join()})`;
    });
  };
}
