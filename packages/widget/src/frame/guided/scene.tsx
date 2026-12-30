import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ball, stroke } from "./paint";
import { paintPearl } from "./pearl";

type Frame = {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Seconds. */
  time: number;
  /** How far a value moves towards its target in this frame, 0 to 1. */
  ease: number;
  /** An element's box in the picture's own pixels. */
  boxOf: (element: Element) => {
    x: number;
    y: number;
    width: number;
    height: number;
  };
};
type Draw = (frame: Frame) => void;

/** One picture behind the whole page. It draws around the page's own elements,
 * so the text and the buttons stay ordinary HTML. It moves itself up to
 * .aomi-guided-page, so it fills the page from anywhere inside it. */
function Scene({ draw }: { draw: Draw }) {
  const [page, setPage] = useState<Element | null>(null);
  return (
    <span
      hidden
      ref={(node) => {
        if (node) setPage(node.closest(".aomi-guided-page"));
      }}
    >
      {page && createPortal(<Picture draw={draw} />, page)}
    </span>
  );
}

function Picture({ draw }: { draw: Draw }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  useEffect(() => {
    latest.current = draw;
  });
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let last = 0;
    let request = 0;
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const passed = Math.min(0.06, (now - last) / 1000);
      const ease = still.matches || !last ? 1 : 1 - Math.exp(-passed * 7);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const pixels = [Math.round(width * scale), Math.round(height * scale)];
      if (canvas.width !== pixels[0]) canvas.width = pixels[0]!;
      if (canvas.height !== pixels[1]) canvas.height = pixels[1]!;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      context.lineJoin = "bevel";
      const page = canvas.getBoundingClientRect();
      latest.current({
        context,
        width,
        height,
        time: still.matches ? 6 : now / 1000,
        ease,
        boxOf: (element) => {
          const box = element.getBoundingClientRect();
          return {
            x: box.x - page.x,
            y: box.y - page.y,
            width: box.width,
            height: box.height,
          };
        },
      });
      last = now;
    };
    request = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(request);
  }, []);
  return <canvas ref={ref} aria-hidden="true" className="aomi-guided-scene" />;
}

/** Moves each value towards its target and returns the list. */
const follow = (
  values: number[],
  count: number,
  target: (index: number) => number,
  ease: number,
) => {
  for (let i = 0; i < count; i++)
    values[i] = (values[i] ??= target(i)) + (target(i) - values[i]!) * ease;
  return values;
};

type SceneProps = {
  /** The empty box, or the group of buttons, that the picture belongs to. */
  anchor: RefObject<HTMLElement | null>;
  /** The choice under the pointer or in focus. -1 for none. */
  active: number;
};

/** Where a key sits on the board, in key widths from the middle. */
export const keyPlace = (i: number, j: number) => ({
  x: i * 0.92 - j * 0.46,
  y: i * 0.27 + j * 0.66,
});
export type Key = { i: number; j: number; wide: boolean };

const mixHex = (a: string, b: string, f: number) =>
  `rgb(${[1, 3, 5]
    .map((k) => {
      const [from, to] = [a, b].map((c) => parseInt(c.slice(k, k + 2), 16));
      return Math.round(from! + (to! - from!) * f);
    })
    .join(" ")})`;
const noise = (i: number, j: number) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5;
  return s - Math.floor(s);
};

/** A keyboard across the page. The answers are its white keys, and the pearl
 * floats where one key is missing. */
export function Keyboard({
  anchor,
  active,
  keys,
  gap,
  disabled,
}: SceneProps & {
  keys: readonly Key[];
  gap: { i: number; j: number };
  disabled: boolean;
}) {
  const press = useRef<number[]>([]);
  return (
    <Scene
      draw={({ context, width, height, time, ease, boxOf }) => {
        const group = anchor.current;
        const buttons = group && [...group.querySelectorAll("button")];
        if (!group || !buttons?.length) return;
        // A button is one key deep, less the space between keys.
        const size = buttons[0]!.offsetHeight / 0.86;
        const box = boxOf(group);
        const centre = {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
        };
        const down = follow(
          press.current,
          keys.length,
          (n) => +(n === active && !disabled),
          ease,
        );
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
            y < box.y - size * 2.2 ||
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
              ? mixHex("#FFFCF6", "#E3B9B2", pushed * 0.85)
              : mixHex("#557FB0", "#789CC6", own * 0.75);
          const side =
            n >= 0 ? mixHex("#B9C6D8", "#B98783", pushed * 0.85) : "#3B6596";
          context.globalAlpha = 0.3;
          context.fillStyle = "#24446B";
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
        // The board comes out of the sky below the question.
        const fade = context.createLinearGradient(
          0,
          box.y - size * 0.7,
          0,
          box.y + size * 0.6,
        );
        for (let i = 0; i <= 8; i++) {
          const f = i / 8;
          fade.addColorStop(f, `rgb(0 0 0 / ${f * f * (3 - 2 * f)})`);
        }
        context.globalCompositeOperation = "destination-in";
        context.fillStyle = fade;
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = "source-over";
        const hole = keyPlace(gap.i, gap.j);
        ball(
          context,
          paintPearl(),
          centre.x + hole.x * size,
          centre.y + hole.y * size - size * 0.22 + Math.sin(time * 0.8) * 4,
          size * 0.2,
        );
      }}
    />
  );
}
