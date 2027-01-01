import { useEffect, useRef, type RefObject } from "react";
import { createPad, type PadKey } from "./pad";
import { ball, css, noise, resize, smooth, stroke } from "./paint";
import { blend, mix, paintPearl } from "./pearl";

/** Where a key sits on the board, in key widths from the middle. */
export const keyPlace = (i: number, j: number) => ({
  x: i * 0.92 - j * 0.46,
  y: i * 0.27 + j * 0.66,
});
export type Key = { i: number; j: number; wide: boolean };

/** A keyboard across the page. The answers are its white keys, and the pearl
 * floats where one key is missing. With `pad` the same keyboard runs to the
 * horizon instead, and its white keys are the pad's. */
export function Keyboard({
  anchor,
  ...board
}: {
  anchor: RefObject<HTMLElement | null>;
  active: number;
  keys: readonly Key[];
  gap: { i: number; j: number };
  pad?: readonly PadKey[];
  disabled: boolean;
}) {
  const latest = useRef(board);
  useEffect(() => {
    latest.current = board;
  });
  useEffect(() => {
    const group = anchor.current;
    const page = group?.closest(".aomi-guided-page");
    const view = group?.closest(".aui-thread-viewport");
    if (!group || !page) return;
    // The key caps cover the page independently of the stage's evidence layer.
    const canvas = document.createElement("canvas");
    canvas.className = "aomi-guided-scene";
    canvas.setAttribute("aria-hidden", "true");
    page.append(canvas);
    const context = canvas.getContext("2d");
    if (!context) return () => canvas.remove();
    const down: number[] = [];
    const paintPad = createPad();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let last = 0;
    let request = 0;
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const passed = Math.min(0.06, (now - last) / 1000);
      const { keys, gap, pad, active, disabled } = latest.current;
      // A pressed key goes down at once. A key under the pointer takes its time.
      const speed = pad ? 24 : 7;
      const ease = still.matches || !last ? 1 : 1 - Math.exp(-passed * speed);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      last = now;
      const time = still.matches ? 6 : now / 1000;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      resize(canvas, Math.round(width * scale), Math.round(height * scale));
      context.setTransform(scale, 0, 0, scale, 0, 0);
      const buttons = group.querySelectorAll("button");
      if (!buttons.length) return;
      const bounds = canvas.getBoundingClientRect();
      const box = group.getBoundingClientRect();
      const drawn = pad ?? keys;
      for (let i = 0; i < drawn.length; i++) {
        const target = +(i === active && !disabled);
        down[i] = mix(down[i] ?? target, target, ease);
      }
      if (pad) {
        const room = { x: box.x - bounds.x, y: box.y - bounds.y };
        const { width: w, height: h } = box;
        paintPad(context, { ...room, width: w, height: h }, pad, down, buttons);
        return;
      }
      context.clearRect(0, 0, width, height);
      context.lineJoin = "bevel";
      // A button is one key deep, less the space between keys.
      const size = buttons[0]!.offsetHeight / 0.86;
      const centre = {
        x: box.x - bounds.x + box.width / 2,
        y: box.y - bounds.y + box.height / 2,
      };
      const boardTop = box.y - bounds.y;
      const boardLeft = box.x - bounds.x;
      // Beside the words, not under them.
      const beside = boardLeft > width / 3;
      const base = context.getTransform();
      const cap = (
        x: number,
        y: number,
        units: number,
        scale: number,
        up: number,
      ) => {
        const w = (units - 0.14) * 0.5 - 0.43 * (1 - scale);
        const h = 0.43 * scale;
        context.setTransform(base);
        context.transform(
          0.92 * size,
          0.27 * size,
          -0.46 * size,
          0.66 * size,
          x,
          y - up,
        );
        context.beginPath();
        context.roundRect(-w, -h, 2 * w, 2 * h, 0.13);
      };
      const drawKey = (i: number, j: number, n: number) => {
        const place = keyPlace(i, j);
        const units = n >= 0 && keys[n]!.wide ? 3 : 1;
        const x = centre.x + place.x * size;
        const y = centre.y + place.y * size;
        const reach = size * (units + 1);
        if (
          x < -reach ||
          x > width + reach ||
          y < boardTop - size * 2.2 ||
          y > height + size
        )
          return;
        const own = noise(i, j);
        const pushed = n >= 0 ? down[n]! : 0;
        const lift =
          size *
          (n >= 0
            ? 0.2 - 0.12 * pushed
            : 0.13 + 0.02 * Math.sin(time * (0.3 + own * 0.4) + own * 40));
        const top =
          n >= 0
            ? css(blend([255, 252, 246], [227, 185, 178], pushed * 0.85))
            : css(blend([85, 127, 176], [120, 156, 198], own * 0.75));
        const side =
          n >= 0
            ? css(blend([185, 198, 216], [185, 135, 131], pushed * 0.85))
            : css([59, 101, 150]);
        context.globalAlpha = 0.3;
        context.fillStyle = css([36, 68, 107]);
        cap(x + size * 0.05, y + size * 0.09, units, 1.04, 0);
        context.fill();
        context.globalAlpha = 1;
        context.fillStyle = side;
        for (let q = 0; q <= 8; q++) {
          cap(x, y, units, 1 - (0.14 * q) / 8, (lift * q) / 8);
          context.fill();
        }
        context.fillStyle = top;
        cap(x, y, units, 0.84, lift + 1);
        context.fill();
        stroke(context, n >= 0 ? 0.9 : 0.3, 0.01);
        if (n >= 0) buttons[n]!.style.translate = `0 ${-lift - 1}px`;
      };
      // An even number of long keys sits half a row off the middle.
      const half = keys[0]!.j % 1;
      for (let row = -9; row <= 9; row++) {
        const j = row + half;
        const wide = keys.findIndex((key) => key.wide && key.j === j);
        // A row with a long key slides over so the long keys line up.
        const slide = keys[0]!.wide ? keys[0]!.i + (j - keys[0]!.j) / 2 : 0;
        for (let step = -11; step <= 11; step++) {
          const i = step + slide;
          if (Math.abs(i - gap.i) < 0.1 && j === gap.j) continue;
          if (wide >= 0 && Math.abs(step) < 2) {
            if (step === 0) drawKey(i, j, wide);
            continue;
          }
          drawKey(
            i,
            j,
            keys.findIndex((key) => !key.wide && key.i === i && key.j === j),
          );
        }
      }
      context.setTransform(base);
      // The board comes out of the sky where the words end.
      const comeIn = (...line: [number, number, number, number]) => {
        const fade = context.createLinearGradient(...line);
        for (let i = 0; i <= 8; i++) {
          const f = i / 8;
          fade.addColorStop(f, css([0, 0, 0], smooth(f)));
        }
        context.globalCompositeOperation = "destination-in";
        context.fillStyle = fade;
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = "source-over";
      };
      comeIn(0, boardTop - size * 0.4, 0, boardTop + size * 0.4);
      if (beside) comeIn(boardLeft - size * 0.8, 0, boardLeft, 0);
      const hole = keyPlace(gap.i, gap.j);
      const pearl = {
        x: Math.min(centre.x + hole.x * size, width - size * 0.25),
        y: centre.y + hole.y * size - size * 0.13 + Math.sin(time * 0.8) * 4,
        r: size * 0.18,
      };
      // It is gone before it reaches the message box.
      const end = (view?.getBoundingClientRect().bottom ?? Infinity) - bounds.y;
      context.globalAlpha = smooth((end - pearl.y - pearl.r - 8) / 24);
      ball(context, paintPearl(), pearl.x, pearl.y, pearl.r);
      context.globalAlpha = 1;
    };
    request = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(request);
      canvas.remove();
    };
  }, [anchor]);
  return null;
}
