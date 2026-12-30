import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { paintCoral, paintPearl } from "./pearl";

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
 * .aomi-guided-page, so it fills the page from anywhere inside it.
 *
 * With `band`, the canvas is only as tall as that element needs, with a quarter
 * to spare on each side. It glides when the element moves. */
type PictureProps = { draw: Draw; band?: RefObject<HTMLElement | null> };
const BAND = 1.5;

function Scene({ draw, band }: PictureProps) {
  const [page, setPage] = useState<Element | null>(null);
  return (
    <span
      hidden
      ref={(node) => {
        if (node)
          setPage(
            node.closest(".aomi-guided-page") ??
              node.closest(".aomi-guided-stage"),
          );
      }}
    >
      {page && createPortal(<Picture draw={draw} band={band} />, page)}
    </span>
  );
}

function Picture({ draw, band }: PictureProps) {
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
    const place: number[] = [];
    let last = 0;
    let request = 0;
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const passed = Math.min(0.06, (now - last) / 1000);
      const ease = still.matches || !last ? 1 : 1 - Math.exp(-passed * 7);
      if (band) {
        if (!band.current) return;
        const box = band.current.getBoundingClientRect();
        const top = canvas.parentElement!.getBoundingClientRect().y;
        const [middle, tall] = follow(
          place,
          2,
          (i) => (i ? box.height : box.y - top + box.height / 2),
          ease,
        ) as [number, number];
        const reach = Math.round(tall * BAND);
        canvas.style.height = `${reach}px`;
        canvas.style.top = `${Math.round(middle - reach / 2)}px`;
      }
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
  }, [band]);
  return <canvas ref={ref} aria-hidden="true" className="aomi-guided-scene" />;
}

const line = (context: Frame["context"], opacity: number, width = 1.3) => {
  context.strokeStyle = `rgb(255 252 246 / ${Math.min(1, opacity)})`;
  context.lineWidth = width;
  context.stroke();
};
const ball = (
  context: Frame["context"],
  x: number,
  y: number,
  radius: number,
  pearl = paintPearl(),
) => {
  if (pearl && radius > 0)
    context.drawImage(pearl, x - radius, y - radius, 2 * radius, 2 * radius);
};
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

const STRANDS = [
  [4.3, 0.4, 0.15, 1.1],
  [5.4, 2.6, 0.6, 2],
  [3.7, 4.6, 0.88, 0.85],
  [4.8, 1.5, 0.37, 0.8],
  [5.9, 3.5, 0.76, 1.2],
] as const;

/** One bundle of lines and one pearl for each story. */
export function Stories({
  anchor,
  active,
  count,
}: SceneProps & { count: number }) {
  const weight = useRef<number[]>([]);
  return (
    <Scene
      band={anchor}
      draw={({ context, width, height, time, ease }) => {
        const middle = height / 2;
        const tall = height / BAND;
        const swing = tall * 0.36;
        const shown = Math.min(count, STRANDS.length);
        const seen = follow(
          weight.current,
          shown,
          (i) => (active < 0 ? 1 : active === i ? 1.6 : 0.45),
          ease,
        );
        for (let i = 0; i < shown; i++) {
          const [speed, phase, along, size] = STRANDS[i]!;
          const at = (x: number) =>
            middle + Math.sin(x * speed + phase + time * 0.16) * swing;
          for (let j = -2; j <= 2; j++) {
            context.beginPath();
            for (let x = -16; x <= width + 16; x += 16)
              context.lineTo(
                x,
                at(x / width) +
                  j *
                    tall *
                    0.034 *
                    (1 + 0.8 * Math.sin((x / width) * 4 + i + time * 0.1)),
              );
            line(context, 0.5 * seen[i]!);
          }
          const x = along + 0.012 * Math.sin(time * 0.22 + i * 2);
          ball(
            context,
            x * width,
            at(x),
            Math.min(tall * 0.11, 20) * size * (0.8 + 0.2 * seen[i]!),
            i === 2 ? paintCoral() : undefined,
          );
        }
      }}
    />
  );
}

/** The past on the left, now in the middle, what could happen on the right. */
export function PriceLine({
  anchor,
  active,
  history,
  leads,
}: SceneProps & {
  history: readonly number[];
  leads: readonly ("down" | "flat" | "up" | undefined)[];
}) {
  const state = useRef<number[]>([]);
  return (
    <Scene
      band={anchor}
      draw={({ context, width, height, time, ease }) => {
        const tall = height / BAND;
        const lead = leads[active];
        const target = [
          lead === "down" ? 0.28 : lead === "up" ? -0.28 : 0,
          lead ? (lead === "flat" ? 0.05 : 0.2) : 0.46,
        ];
        const [middle, spread] = follow(
          state.current,
          2,
          (i) => target[i]!,
          ease,
        );
        const y = height / 2;
        const now = width / 2;
        const last = history[history.length - 1]!;
        const range = Math.max(...history.map((v) => Math.abs(v - last))) || 1;
        context.beginPath();
        history.forEach((value, i) =>
          context.lineTo(
            -8 + ((now + 8) * i) / (history.length - 1),
            y - ((value - last) / range) * tall * 0.42,
          ),
        );
        line(context, 1, 2);
        for (let i = 0; i < 21; i++) {
          const side = i / 10 - 1;
          context.beginPath();
          for (let step = 0; step <= 50; step++) {
            const f = step / 50;
            context.lineTo(
              now + (width + 8 - now) * f,
              y +
                (middle! + side * spread!) * f ** 1.4 * tall +
                Math.sin(f * 7 + i * 1.9 + time * 0.5) * tall * 0.018 * f,
            );
          }
          line(context, 0.5 + 0.3 * (1 - Math.abs(side)), 1.2);
        }
        ball(context, now, y, Math.min(24, tall * 0.1));
      }}
    />
  );
}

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
          line(context, n >= 0 ? 0.9 : 0.3, 0.01);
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
          centre.x + hole.x * size,
          centre.y + hole.y * size - size * 0.22 + Math.sin(time * 0.8) * 4,
          size * 0.2,
        );
      }}
    />
  );
}
