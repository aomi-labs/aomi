import { useEffect, useRef } from "react";

export type Colour = readonly [number, number, number];

const sq = (x: number) => x * x;
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const mix = (a: number, b: number, f: number) => a + (b - a) * f;

export const blend = (a: Colour, b: Colour, f: number): Colour => [
  mix(a[0], b[0], f),
  mix(a[1], b[1], f),
  mix(a[2], b[2], f),
];
const smooth = (from: number, to: number, x: number) => {
  const f = clamp((x - from) / (to - from));
  return f * f * (3 - 2 * f);
};

/** One point of the pearl. x runs right and y runs down, both from -1 to 1. */
function pearlAt(x: number, y: number, shiny = 1): Colour {
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  const light = clamp(0.62 + 0.79 * (-0.56 * x - 0.73 * y + 0.36 * z));
  const shine =
    shiny *
    (Math.exp(-(sq(x + 0.36) + sq(y + 0.54)) * 12) * 49 +
      Math.exp(-(sq(x + 0.39) + sq(y + 0.54)) * 155) * 170);
  const band = 0.5 + 0.5 * Math.sin(z * 12 + x * 3 + y * 4);
  const film = Math.sin(6 * z + 3 * y + 2 * x);
  const coral =
    Math.exp(-sq(y - 0.65 + x * 0.32) * 28) * (0.4 + 0.6 * z) * 0.82;
  const rose = Math.exp(-sq(0.6 * x + 0.8 * y - 0.25) * 19) * 0.68;
  const sky = Math.exp(-sq(y + 0.2 - x * 0.34) * 29) * 0.37;
  let paint: Colour = [
    49 + 194 * light + 17 * band + 21 * film,
    82 + 149 * light + 18 * band - 6 * film,
    139 + 71 * light + 29 * band - 13 * film,
  ];
  paint = blend(paint, [255, 158, 128], coral);
  paint = blend(paint, [249, 206, 204], rose);
  paint = blend(paint, [174, 219, 244], sky);
  paint = blend(paint, [255, 241, 211], sq(1 - z) * 0.98);
  return [paint[0] + shine, paint[1] + shine, paint[2] + shine];
}

export const DEEP: Colour = [56, 96, 143];
export const MID: Colour = [74, 116, 166];
export const AIR: Colour = [143, 176, 210];
export const WARM: Colour = [194, 156, 159];
export const LIGHT: Colour = [251, 244, 234];
const INK = blend([28, 23, 29], DEEP, 0.25);
const HAZE = blend(MID, AIR, 0.3);

/** One point of the chrome ball: sky, one bright line, sea. */
function chromeAt(x: number, y: number, horizon: number): Colour {
  const height = -y - horizon;
  const up = height / (1 - horizon);
  const down = -height / (1 + horizon);
  let paint: Colour;
  if (height > 0) {
    paint = blend(
      [255, 255, 255],
      blend(WARM, LIGHT, 0.72),
      smooth(0, 0.05, up),
    );
    paint = blend(paint, AIR, smooth(0.04, 0.2, up));
    paint = blend(paint, HAZE, smooth(0.18, 0.55, up));
    paint = blend(paint, INK, smooth(0.52, 1.05, up) * 0.35);
  } else {
    paint = blend(INK, blend(DEEP, MID, 0.25), smooth(0, 0.22, down));
    paint = blend(paint, HAZE, smooth(0.2, 0.54, down));
    paint = blend(paint, WARM, smooth(0.5, 0.9, down));
    paint = blend(paint, LIGHT, smooth(0.86, 1.02, down));
  }
  return blend(paint, pearlAt(x, y, 0), 0.16);
}

function paintBall(
  size: number,
  colourAt: (x: number, y: number) => Colour,
): HTMLCanvasElement | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  const image = context.createImageData(size, size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = ((col + 0.5) * 2) / size - 1;
      const y = ((row + 0.5) * 2) / size - 1;
      const d = x * x + y * y;
      if (d > 1) continue;
      const at = (row * size + col) * 4;
      image.data.set(colourAt(x, y), at);
      image.data[at + 3] = 255 * clamp((1 - d) * size * 0.27);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** The small warm bead. */
function coralAt(x: number, y: number): Colour {
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  const light = clamp(0.5 + 0.6 * (-0.56 * x - 0.73 * y + 0.36 * z));
  const shine = Math.exp(-(sq(x + 0.36) + sq(y + 0.5)) * 9) * 0.5;
  const body = blend([164, 104, 104], [226, 178, 170], light);
  return blend(blend(body, LIGHT, shine), [240, 206, 198], sq(1 - z) * 0.6);
}

let coral: HTMLCanvasElement | undefined;
export const paintCoral = () => (coral ??= paintBall(160, coralAt));

/** The coral pearl that rides the dial. */
function blushAt(x: number, y: number): Colour {
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  const light = clamp(0.62 + 0.79 * (-0.56 * x - 0.73 * y + 0.36 * z));
  const shine =
    Math.exp(-(sq(x + 0.36) + sq(y + 0.54)) * 12) * 76 +
    Math.exp(-(sq(x + 0.39) + sq(y + 0.54)) * 155) * 170;
  const body: Colour = [142 + 88 * light, 78 + 96 * light, 80 + 86 * light];
  const paint = blend(body, [255, 241, 211], sq(1 - z) * 0.98);
  return [paint[0] + shine, paint[1] + shine, paint[2] + shine];
}

let blush: HTMLCanvasElement | undefined;
export const paintBlush = () => (blush ??= paintBall(220, blushAt));

let pearl: HTMLCanvasElement | undefined;
/** The Aomi pearl. Computed once per page, then copied. */
export const paintPearl = () =>
  (pearl ??= paintBall(440, (x, y) => pearlAt(x, y)));

export function Pearl() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const source = paintPearl();
    if (source) ref.current?.getContext("2d")?.drawImage(source, 0, 0);
  }, []);
  return (
    <canvas
      ref={ref}
      width={440}
      height={440}
      aria-hidden="true"
      className="aomi-guided-pearl"
    />
  );
}

/** horizon is the height of the bright line, from -1 (bottom) to 1 (top). */
export function Chrome({ horizon }: { horizon: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ball = paintBall(720, (x, y) => chromeAt(x, y, horizon));
    const context = ref.current?.getContext("2d");
    context?.clearRect(0, 0, 720, 720);
    if (ball) context?.drawImage(ball, 0, 0);
  }, [horizon]);
  return (
    <canvas
      ref={ref}
      width={720}
      height={720}
      aria-hidden="true"
      className="aomi-guided-chrome"
    />
  );
}
