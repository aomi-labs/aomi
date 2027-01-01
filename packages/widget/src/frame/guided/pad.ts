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
export type PadKey = { x: number; row: number; units: number; coral?: boolean };
export type Pad = {
  keys: readonly PadKey[];
  columns: number;
  /** For a tall page: the board comes down towards the reader, so that five
   * rows of white keys are all tall enough to touch. They stand apart on open
   * ground, with one row of blue keys behind them. */
  slope: boolean;
};

/** The two boards, in keys. */
const FLAT = {
  /** How far the front row is from the eye. */
  near: 3,
  /** How far the board leans towards the reader, as an angle. */
  lean: 0,
  /** A cap's top and foot, over the board. */
  top: 0.44,
  foot: -0.5,
  /** Between a key's foot and the edge of its place, and how much smaller its
   * top is than its foot, on each side. */
  gap: 0.045,
  taper: 0.0956,
  /** How high a white key stands, and how far it goes down. */
  up: 0.2,
  press: 0.24,
};
const SLOPE: typeof FLAT = {
  near: 14,
  lean: 1.25,
  top: 0.3,
  foot: 0,
  gap: 0.085,
  taper: 0.035,
  up: 0.06,
  press: 0.16,
};
/** On a low page, or under long words, a tall pad keeps its room for the keys. */
export const isShort = (height: number, room: Box) =>
  height < 760 || room.height < height * 0.48;
/** Where the sky ends. A tall page has little of it beside the words, so it
 * keeps some free under them for the pearl. */
export const horizonOf = (height: number, room: Box, slope: boolean) =>
  room.y + height * (slope ? (isShort(height, room) ? 0.07 : 0.11) : 0.045);
/** A cap's rounded edge. */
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
const GROUND = blend(DEEP, MID, 0.6);
/** The open ground round a sloping pad. */
const OPEN = blend(HAZE, GROUND, 0.2);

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
    { keys, columns, slope }: Pad,
    down: readonly number[],
    buttons: NodeListOf<HTMLButtonElement>,
  ) => {
    const { canvas } = context;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const geometry = [
      slope,
      canvas.width,
      canvas.height,
      ...Object.values(room),
    ];
    const wide = geometry.join();
    const state = [
      wide,
      ...keys.map(({ x, units }) => x + ":" + units),
      ...keys.map((_, n) => down[n]!.toFixed(3)),
    ].join();
    if (state === painted) return;
    painted = state;

    const { near, lean, top, foot, gap, taper, up, press } = slope
      ? SLOPE
      : FLAT;
    // The horizon is under the words, and the front row above the message box.
    const middle = width / 2;
    const short = slope && isShort(height, room);
    const horizon = Math.round(horizonOf(height, room, slope));
    const flat = Math.min(width - 120, height * 1.2);
    // The feet of a flat board leave the page, but stand clear of the message
    // box when that is under them.
    const bottom = room.y + room.height;
    const box = !slope && height - bottom > height * 0.05;
    const end =
      bottom -
      (box
        ? (flat / columns) * (0.62 - up - foot)
        : height * (slope ? 0.012 : 0.035));
    const rows = Math.max(...keys.map(({ row }) => row)) + 1;
    const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
    /** The height of the white keys when the board slopes. */
    const tall = Math.min(end - horizon - height * (short ? 0.032 : 0.08), 500);
    const front = slope
      ? Math.min(width - 28, (tall / rows / 0.53) * columns)
      : flat;
    const lens = (front * near) / columns;
    /** How deep a row is, in keys. On a slope the rows fill the height. */
    const depth = slope
      ? Math.min(0.85, (tall * near) / (lens * sin - tall * cos) / rows)
      : 1;
    // The eye is level with the front of a slope, and high over a flat board.
    const eye = slope ? 0 : ((end - horizon) * near) / lens + 0.62;
    const sight = slope ? end : horizon;
    /** A point `y` above the board and `d` behind the near edge of a row. */
    const at = (x: number, y: number, row: number, d: number) => {
      const back = row * depth + d;
      const far = near + back * cos - y * sin;
      const low = eye - back * sin - y * cos;
      return [middle + (lens * x) / far, sight + (lens * low) / far] as const;
    };
    const furthest = slope ? rows - Number(short) : 39;
    /** 1 for the near keys, 0 where they are lost in the haze. */
    const clearAt = (row: number) =>
      slope
        ? 0.5 ** Math.max(0, row - rows + 1)
        : smooth((40 - near - row) / 27);
    const mistAt = (y: number) =>
      blend(HAZE, DUSK, Math.exp(-(((y - horizon) / height / 0.036) ** 2)));

    const stand = (n: number) => up - press * down[n]!;
    const key = (
      on: CanvasRenderingContext2D,
      x: number,
      row: number,
      units: number,
      up: number,
      paint: Paint,
    ) => {
      const z = near + row * depth * cos + 0.5;
      const wide = lens / z;
      const centre = x + units / 2;
      const clear = clearAt(row);
      const mist = slope ? OPEN : mistAt(at(0, up, row, 0.5)[1]);
      const colour = (up: number, side: number, high: number) =>
        css(blend(mist, lit(paint, up, side, high), clear));
      /** One level of the cap, from its foot to its top. */
      const level = (y: number, inset: number) => {
        const k = (y - foot) / (top - foot);
        const edge = taper * k * k * (1.6 - 0.6 * k) + gap + inset;
        const w = units / 2 - edge;
        const d = depth / 2 - edge;
        const r = Math.max(0.02, EDGE - inset * 0.5);
        const p = (a: number, b: number) =>
          at(centre + a, up + y, row, depth / 2 + b);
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
        if (wide < 32) on.fillStyle = colour(rise, 0.3, high);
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
      if (slope)
        for (let i = 6; i >= 0; i--) {
          level(foot, -0.03 * i);
          on.fillStyle = css(DEEP, 0.09 * clear);
          on.fill();
        }
      const shoulder = top - EDGE;
      const levels = Math.ceil(clamp(wide / 90) * 44) + 1;
      for (let i = 0; i <= levels; i++)
        body(mix(foot, shoulder, i / levels), 0, 0.2);
      const turns = wide > 62 ? 16 : wide > 32 ? 4 : 1;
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
          blend(DEEP, MID, 0.95),
          blend(MID, AIR, 0.5),
          own * 0.75 + 0.12,
        ),
        shade: [1.04, 1.05, 1.06],
        lip: 0.6 * smooth((lens / (near + row) - 28) / 60),
      });
    };
    /** From both ends to the middle, so a nearer key covers the next one. */
    const line = (on: CanvasRenderingContext2D, row: number) => {
      const own = keys.flatMap((k, n) => (k.row === row ? [{ ...k, n }] : []));
      const out = Math.ceil((middle * (near + row + 1)) / lens) + 1;
      const cells: { x: number; units: number; draw: () => void }[] = own.map(
        ({ x, units, coral, n }) => ({
          x,
          units,
          draw: () =>
            key(on, x, row, units, stand(n), {
              base: coral ? CORAL : PAPER,
              shade: coral ? [0.8, 0.66, 0.72] : [0.76, 0.8, 0.9],
              lip: 0.8,
            }),
        }),
      );
      for (let i = -out; i < out; i++) {
        const x = i + (columns % 2) / 2;
        if (slope && row < rows) break;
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
        const above = (1 - i / 24) * 0.16;
        dusk.addColorStop(
          i / 24,
          css(
            DUSK,
            0.9 * Math.exp(-((above / 0.028) ** 2)) +
              0.1 * Math.exp(-above * 14) * smooth(i / 8),
          ),
        );
      }
      on.fillStyle = dusk;
      on.fillRect(0, horizon - reach, width, reach);
      const ground = on.createLinearGradient(0, horizon, 0, height);
      const stop = (y: number, clear: number) =>
        ground.addColorStop(
          clamp((y - horizon) / (height - horizon)),
          css(blend(mistAt(y), GROUND, clear)),
        );
      const edge = slope ? height : at(0, foot, furthest, 0)[1];
      for (let i = 0; i < 12; i++) {
        const y = mix(horizon, edge, i / 12);
        stop(y, slope ? 0.5 * smooth(i / 11) : 0);
      }
      for (let row = furthest; !slope && row > -3; row--)
        stop(at(0, foot, row, 0)[1], clearAt(row));
      on.fillStyle = ground;
      on.fillRect(0, horizon, width, height - horizon);
      for (let row = furthest; row >= rows; row--) line(on, row);
    }
    context.clearRect(0, 0, width, height);
    context.drawImage(back, 0, 0, width, height);
    for (let row = rows - 1; row > (slope ? -1 : -3); row--) line(context, row);

    // The browser lays each button on its key with the same perspective.
    const x = middle - room.x;
    const y = sight - room.y;
    const k = 1 / GRAIN;
    keys.forEach((place, n) => {
      const button = buttons[n];
      if (!button) return;
      const inset = gap + taper;
      // The far left corner of the cap's top. The button runs from it to the
      // right, and along the board to the reader.
      const face = stand(n) + top;
      const back = (place.row + 1) * depth - inset;
      const far = near + back * cos - face * sin;
      const low = eye - back * sin - face * cos;
      const left = place.x + inset;
      button.style.width = `${(place.units - 2 * inset) * GRAIN}px`;
      button.style.height = `${(depth - 2 * inset) * GRAIN}px`;
      button.style.transform = `matrix3d(${[
        ...[lens * k, 0, 0, 0],
        ...[-x * cos * k, (lens * sin - y * cos) * k, 0, -cos * k],
        ...[0, 0, 1, 0],
        ...[x * far + lens * left, y * far + lens * low, 0, far],
      ].join()})`;
    });
  };
}
