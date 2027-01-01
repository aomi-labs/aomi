import { clamp, type Colour } from "./pearl";

export const TAU = Math.PI * 2;
/** Every line is this white. */
export const WHITE: Colour = [255, 252, 246];

export const css = (colour: Colour, opacity = 1) =>
  `rgb(${colour.map(Math.round).join(" ")} / ${clamp(opacity)})`;

/** 0 to 1 with a soft start and a soft end. */
export const smooth = (x: number) => {
  const f = clamp(x);
  return f * f * (3 - 2 * f);
};

/** 0 to 1, always the same for the same key. */
export const noise = (i: number, j: number) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5;
  return s - Math.floor(s);
};

/** Setting a canvas size also clears it, so only do it when it changes. */
export function resize(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

export function circle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
) {
  context.beginPath();
  context.arc(x, y, Math.max(0, radius), 0, TAU);
}

export function stroke(
  context: CanvasRenderingContext2D,
  opacity: number,
  width: number,
) {
  if (opacity < 0.01) return;
  context.strokeStyle = css(WHITE, opacity);
  context.lineWidth = width;
  context.stroke();
}

/** Takes a disc out of the lines, so they pass behind what goes there. */
export function cut(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
) {
  context.globalCompositeOperation = "destination-out";
  circle(context, x, y, radius);
  context.fill();
  context.globalCompositeOperation = "source-over";
}

export function ball(
  context: CanvasRenderingContext2D,
  image: HTMLCanvasElement | undefined,
  x: number,
  y: number,
  radius: number,
) {
  if (image && radius > 0)
    context.drawImage(image, x - radius, y - radius, 2 * radius, 2 * radius);
}
