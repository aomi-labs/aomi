import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import { clamp, mix, paintPearl } from "./pearl";
import { ball, resize } from "./paint";
import { createSky, type Sky } from "./sky";

export type Box = { x: number; y: number; width: number; height: number };
export type Pearl = { x: number; y: number; r: number; turn: number };

/** What a picture needs to draw one frame. All lengths are CSS pixels. */
export type View = {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** One rem of the guided page, which grows a little on large screens. */
  rem: number;
  /** Seconds. */
  time: number;
  /** How far a value moves to its target in this frame at a speed. */
  ease: (speed: number) => number;
  /** Nothing moves. Each change is drawn once, finished. */
  still: boolean;
  /** -1 to 1, where the pointer is across the picture. */
  lean: number;
  /** Where the one large pearl is now. */
  pearl: Pearl;
  /** An element's box on the canvas. An element that has left the page keeps
   * its last box, so its picture can fade where it was. */
  box: (element: Element) => Box;
};

/** One picture on the canvas. The newest one in view is shown. */
export type Layer = {
  kind: "home" | "wait" | "picture";
  /** Where the large pearl belongs. A radius of 0 hides it. */
  rest: (view: View, room: Box) => Pearl;
  /** How far the lines round the pearl go, in radii of the pearl. */
  reach?: number;
  /** shown runs from 0 to 1 as the picture arrives, and back as it leaves. */
  draw: (view: View, room: Box, shown: number) => void;
};
type Entry = {
  host: Element;
  layer: () => Layer;
  shown: number;
  /** False once its page has left. It then only fades. */
  mounted: boolean;
  /** Where the message box begins, under the words that scroll. */
  floor: number;
};

/** Between the top of its room and the message box the pearl gets smaller, so
 * it never goes under the box. Where only a dot would fit, there is none. */
function keepClear(
  pearl: Pearl,
  top: number,
  floor: number,
  reach: number,
): Pearl {
  if (pearl.y + pearl.r * reach <= floor) return pearl;
  const fits = Math.min(pearl.r, (floor - top) / 2 / reach);
  const r = fits < 14 ? 0 : fits;
  return { ...pearl, r, y: Math.min(pearl.y, floor - r * reach) };
}

/** The newest picture that is at least half in view, or else the one that
 * shows most. One that covers another gives the page back when it leaves. */
function newestInView(
  entries: Iterable<Entry>,
  { box, width, height }: View,
): Entry | undefined {
  let best: Entry | undefined;
  let most = 0;
  for (const entry of entries) {
    if (!entry.mounted) continue;
    const room = box(entry.host);
    const across = Math.min(room.x + room.width, width) - Math.max(room.x, 0);
    const down = Math.min(room.y + room.height, height) - Math.max(room.y, 0);
    const seen =
      across > 0 && down > 0
        ? Math.min(0.5, (across * down) / (room.width * room.height))
        : 0;
    if (seen < most) continue;
    best = entry;
    most = seen;
  }
  return best;
}

export type GuidedScene = "home" | "wait" | "result";
const PALE: Record<GuidedScene, number> = {
  home: 0,
  wait: 0.02,
  result: 0.04,
};

/** The canvas behind a guided page. Pictures join it and leave it. With `sky`
 * it paints the whole background, without it only the picture. */
export function createGuidedCanvas({ sky: wantsSky }: { sky: boolean }) {
  const entries = new Set<Entry>();
  const boxes = new WeakMap<Element, Box>();
  let active: Entry | undefined;
  let idle: Layer | undefined;
  let scene: GuidedScene = "home";
  /** Goes up when something was drawn differently, so a still page redraws. */
  let version = 0;
  let snap = true;

  return {
    /** Shows a picture until the returned function is called. */
    add(host: Element, layer: () => Layer) {
      const entry: Entry = {
        host,
        layer,
        shown: 0,
        mounted: true,
        floor: Infinity,
      };
      entries.add(entry);
      version++;
      return () => {
        entry.mounted = false;
        version++;
      };
    },
    touch() {
      version++;
    },
    setScene(next: GuidedScene, bare?: Layer) {
      scene = next;
      idle = bare;
      version++;
    },
    /** Starts drawing behind everything in `root`. */
    attach(root: HTMLElement) {
      const holder = document.createElement("div");
      holder.className = "aomi-guided-canvas";
      holder.setAttribute("aria-hidden", "true");
      const art = document.createElement("canvas");
      const back = wantsSky ? document.createElement("canvas") : undefined;
      if (back) holder.append(back);
      holder.append(art);
      root.prepend(holder);
      const context = art.getContext("2d");
      let sky: Sky | undefined = back && createSky(back);
      const showSky = () => {
        if (back) back.hidden = !sky;
      };
      showSky();

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
      const pearl: Pearl = { x: 0, y: 0, r: 0, turn: 0 };
      let pale = 0;
      let lean = 0;
      let leanTo = 0;
      let quality = 1;
      let slow = 0.016;
      let calm = 0;
      let last = 0;
      let drawn = "";
      /** The active picture's room in the last frame. */
      let place: Box | undefined;
      let request = 0;
      let seen = true;
      snap = true;

      const paint = (now: number) => {
        request = requestAnimationFrame(paint);
        const page = holder.getBoundingClientRect();
        const { width, height } = page;
        if (!context || !width || !height) return;
        const since = (now - last) / 1000;
        const passed = Math.min(0.06, since);
        last = now;
        // Without WebGL there is no moving light, so the page rests too.
        const still = reduced.matches || (wantsSky && !sky);
        const jump = still || snap;
        snap = false;
        const ease = (speed: number) =>
          jump ? 1 : 1 - Math.exp(-passed * speed);
        lean += (leanTo - lean) * ease(3.4);
        const style = getComputedStyle(root);
        const view: View = {
          context,
          width,
          height,
          rem: parseFloat(style.getPropertyValue("--guided-rem")) || 16,
          time: still ? 6 : now / 1000,
          ease,
          still,
          lean: still ? 0 : lean,
          pearl,
          box(element) {
            const known = boxes.get(element);
            if (!element.isConnected && known) return known;
            const box = element.getBoundingClientRect();
            const own = {
              x: box.x - page.x,
              y: box.y - page.y,
              width: box.width,
              height: box.height,
            };
            boxes.set(element, own);
            return own;
          },
        };

        const next = newestInView(entries, view);
        if (next !== active) {
          version++;
          place = undefined;
        }
        active = next;
        const layer = active?.layer() ?? idle;
        const room = active
          ? view.box(active.host)
          : { x: 0, y: 0, width, height };
        for (const entry of entries) {
          const words = entry.host.closest(".aui-thread-viewport");
          if (!words) continue;
          const { y, height } = view.box(words);
          entry.floor = y + height - 8;
        }
        const floor =
          active && layer?.kind !== "home" ? active.floor : Infinity;
        const reach = layer?.reach ?? 1.35;
        // The pearl stays on its room when words above it open or close. The
        // planet under the stories glides to its new height instead.
        if (place && layer?.kind !== "home") {
          const clear = pearl.y + pearl.r * reach <= floor;
          pearl.x += room.x - place.x;
          pearl.y += room.y - place.y;
          if (clear)
            Object.assign(pearl, keepClear(pearl, room.y, floor, reach));
        }
        place = active && room;
        // Without a picture it fades where it is, and later grows in place.
        const rest = layer
          ? keepClear(layer.rest(view, room), room.y, floor, reach)
          : { ...pearl, r: 0 };
        if (pearl.r < 1) {
          pearl.x = rest.x;
          pearl.y = rest.y;
        }
        const dense = Math.min(2, window.devicePixelRatio || 1);
        if (still) {
          const key = [
            version,
            width,
            height,
            dense,
            scene,
            document.fonts?.status,
            ...Object.values(rest),
            ...Object.values(room),
          ].join();
          if (key === drawn) return;
          drawn = key;
        } else drawn = "";

        // The waiting pearl leaves before a picture comes in, so the two are
        // never on top of each other. A still page changes in one frame.
        const waiting =
          !still &&
          [...entries].some(
            (entry) =>
              entry !== active &&
              entry.shown > 0.12 &&
              entry.layer().kind === "wait",
          );
        const move = ease(waiting && layer?.kind === "picture" ? 7 : 3.4);
        for (const part of ["x", "y", "r", "turn"] as const)
          pearl[part] = mix(pearl[part], rest[part], move);
        pale = mix(pale, PALE[scene], ease(1.6));

        if (sky) {
          slow = slow * 0.9 + passed * 0.1;
          // On a slow computer the sky gets softer instead of late.
          if (++calm > 25 && slow > 0.03 && quality > 0.45 && !still) {
            quality *= 0.8;
            calm = 0;
          }
          sky.paint({
            width,
            height,
            time: view.time,
            pale,
            pearl,
            quality: still ? 1 : quality,
          });
        }

        resize(art, Math.round(width * dense), Math.round(height * dense));
        context.setTransform(dense, 0, 0, dense, 0, 0);
        context.clearRect(0, 0, width, height);
        context.lineCap = context.lineJoin = "round";
        context.imageSmoothingQuality = "high";
        // A picture that leaves is gone before the next page's words can be
        // read over it. Words appear in real time, so slow frames count whole.
        const gone = jump ? 1 : 1 - Math.exp(-since * 12);
        let empty = true;
        for (const entry of entries) {
          const own = entry.layer();
          const held = waiting && own.kind === "picture" && entry === active;
          if (!held)
            entry.shown = mix(
              entry.shown,
              +(entry === active),
              entry !== active && own.kind === "picture"
                ? gone
                : ease(waiting && own.kind === "wait" ? 7 : 3.4),
            );
          if (entry !== active && entry.shown < 0.01) {
            if (!entry.mounted) entries.delete(entry);
            continue;
          }
          context.save();
          if (own.kind !== "home" && entry.floor < height) {
            context.beginPath();
            context.rect(0, 0, width, entry.floor);
            context.clip();
          }
          own.draw(view, view.box(entry.host), entry.shown);
          context.restore();
          empty = false;
        }
        if (!active && idle) {
          idle.draw(view, room, 1);
          empty = false;
        }
        if (!sky && pearl.r > 1) {
          empty = false;
          context.globalCompositeOperation = "destination-over";
          ball(context, paintPearl(), pearl.x, pearl.y, pearl.r);
          context.globalCompositeOperation = "source-over";
        }
        // Chromium can drop a frame that only clears, and a still page draws no
        // other, so the old picture would stay on screen.
        art.hidden = empty;
      };

      const run = () => {
        cancelAnimationFrame(request);
        if (document.hidden || !seen) return;
        last = performance.now();
        request = requestAnimationFrame(paint);
      };
      const jump = () => {
        snap = true;
      };
      const point = (event: PointerEvent) => {
        const room = active && boxes.get(active.host);
        if (event.pointerType === "touch" || !room?.width) return;
        const x = event.clientX - holder.getBoundingClientRect().x;
        const middle = room.x + room.width / 2;
        leanTo = 2 * clamp(0.5 + (x - middle) / (room.width * 1.2)) - 1;
      };
      const lost = (event: Event) => {
        event.preventDefault();
        sky = undefined;
        drawn = "";
        showSky();
      };
      const restored = () => {
        sky = back && createSky(back);
        drawn = "";
        showSky();
      };
      back?.addEventListener("webglcontextlost", lost);
      back?.addEventListener("webglcontextrestored", restored);
      document.addEventListener("visibilitychange", run);
      window.addEventListener("pointermove", point, { passive: true });
      // Pictures stick to the page when it scrolls, opens or changes size.
      root.addEventListener("scroll", jump, { capture: true, passive: true });
      root.addEventListener("toggle", jump, true);
      const resized = new ResizeObserver(jump);
      resized.observe(root);
      const visible =
        typeof IntersectionObserver === "undefined"
          ? undefined
          : new IntersectionObserver((rows) => {
              seen = rows[rows.length - 1]!.isIntersecting;
              run();
            });
      visible?.observe(holder);
      run();

      return () => {
        cancelAnimationFrame(request);
        back?.removeEventListener("webglcontextlost", lost);
        back?.removeEventListener("webglcontextrestored", restored);
        document.removeEventListener("visibilitychange", run);
        window.removeEventListener("pointermove", point);
        root.removeEventListener("scroll", jump, true);
        root.removeEventListener("toggle", jump, true);
        resized.disconnect();
        visible?.disconnect();
        sky?.release();
        holder.remove();
      };
    },
  };
}
type GuidedCanvas = ReturnType<typeof createGuidedCanvas>;

/** The page's shared canvas. Undefined outside a GuidedStage. */
export const StageCanvas = createContext<GuidedCanvas | undefined>(undefined);

/** Draws a picture in the room an element keeps free. It goes on the page's
 * shared canvas, or on a small one of its own outside a GuidedStage. */
export function useLayer(host: RefObject<HTMLElement | null>, layer: Layer) {
  const stage = useContext(StageCanvas);
  const latest = useRef(layer);
  const canvas = useRef<GuidedCanvas>(undefined);
  useLayoutEffect(() => {
    latest.current = layer;
    canvas.current?.touch();
  });
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const own = stage ? undefined : createGuidedCanvas({ sky: false });
    const shared = stage ?? own!;
    canvas.current = shared;
    const leave = shared.add(element, () => latest.current);
    const stop = own?.attach(element);
    return () => {
      canvas.current = undefined;
      leave();
      stop?.();
    };
  }, [host, stage]);
}
