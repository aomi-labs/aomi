import type { Box, Layer, View } from "./canvas";
import { mix, paintBlush, paintPearl } from "./pearl";
import { ball, circle, css, smooth, stroke } from "./paint";

/** The short way from one place on a wheel of `count` places to another. */
const around = (distance: number, count: number) =>
  ((((distance + count / 2) % count) + count) % count) - count / 2;

/** Where a story is when the wheel has turned this far. 0 is the headline at
 * the top, -1 and 1 are the stories beside it. Two stories swing back and forth:
 * the other one is always on the side it came from. */
export const placeOf = (story: number, turned: number, count: number) =>
  count < 3 ? story - turned : around(story - turned, count);

/** How far the wheel has turned once the next story is at the top. */
export const turnTo = (
  turned: number,
  from: number,
  to: number,
  count: number,
) => (count < 3 ? to : turned + around(to - from, count));

export const step = (index: number, by: number, count: number) =>
  (index + by + count) % count;

type Dial = {
  /** Where the wheel should be. */
  turned: number;
  /** Where it is in this frame. */
  spin: number;
  /** How far the planet had turned with the stories that were here before. */
  past: number;
  /** The headline, its line and its question. The other stories keep clear. */
  words: Element | null;
  /** The live list, so their pearls can still fade once the page has moved on. */
  cards: ArrayLike<Element>;
  /** The height of the longest story beside the headline. */
  tallest: number;
  /** The layout the cards were last measured in. Empty measures again. */
  fitted: string;
};

/** Where the outermost line ends, in planet sizes. */
const RINGS_END = 1.075 + 7 * 0.0085;

/** On a narrow page the words fit between the question and the rings, so the
 * planet starts this far below the question. */
const roomFor = (words: number, r: number, rem: number) =>
  words + 2 * rem + (RINGS_END - 1) * r;

/** Where the planet sits under the words. */
function planet(
  { width, height, rem }: View,
  top: number,
  tall: number,
  words = 0,
) {
  const narrow = width <= 1100;
  const small = width <= 760;
  const r = small ? width * 0.98 : Math.min(height * 0.85, width * 0.62);
  const edge = narrow
    ? top + Math.max(small ? 208 : 236, tall * 0.5, roomFor(words, r, rem))
    : Math.max(height * 0.62, top + r * 0.135 + 26 * (rem / 16));
  return { x: width / 2, y: edge + r, r };
}

function rings({ context, pearl, rem }: View, shown: number) {
  for (let i = 0; i < 8; i++) {
    circle(context, pearl.x, pearl.y, pearl.r * (1.075 + i * 0.0085));
    stroke(context, shown * (0.62 - 0.055 * i), (1.1 * rem) / 16);
  }
}

/** A headline beside the top one has three lines at most, so its figure always
 * has room. A longer one ends at a whole word. */
export function clampHeadline(line: HTMLElement) {
  const full = line.dataset.full ?? "";
  const most = 3.5 * parseFloat(getComputedStyle(line).lineHeight);
  const words = full.split(" ");
  line.textContent = full;
  while (line.offsetHeight > most && words.length > 1) {
    words.pop();
    line.textContent = `${words.join(" ").replace(/[^\p{L}\p{N}%)”’]+$/u, "")}…`;
  }
}

/** Wrapped words leave a box wider than they are. Each one hugs its words. */
function hug(cards: ArrayLike<Element>) {
  const range = document.createRange();
  for (const card of Array.from(cards)) {
    const words = card.lastElementChild as HTMLElement;
    words.style.width = "";
    clampHeadline(words.firstElementChild as HTMLElement);
    const widths = Array.from(words.children, (line) => {
      range.selectNodeContents(line);
      return range.getBoundingClientRect().width;
    });
    words.style.width = `${Math.ceil(Math.max(...widths)) + 1}px`;
  }
}

/** The planet and its rings before any story has arrived. */
export const bareDial: Layer = {
  kind: "home",
  rest: (view) => ({ ...planet(view, 0, view.height), turn: 2.75 }),
  draw: (view, _, shown) => rings(view, shown),
};

/** How far two boxes are apart. Below 0 they overlap. */
const apart = (a: Box, b: Box) =>
  Math.max(
    a.x - b.x - b.width,
    b.x - a.x - a.width,
    a.y - b.y - b.height,
    b.y - a.y - a.height,
  );

/** The stories ride the rings. The canvas draws their pearls. The words stay
 * HTML and stand outside the rings, on the corner nearest to the planet, so
 * no line can cross them wherever the wheel is. */
export const storyDial = (dial: Dial): Layer => ({
  kind: "home",
  rest: (view, room) => ({
    ...planet(view, room.y, room.height, dial.tallest),
    turn: 2.75 + (dial.past + dial.turned) * 2.1,
  }),
  draw(view, room, shown) {
    const { context, pearl, width, rem, ease } = view;
    dial.spin = mix(dial.spin, dial.turned, ease(3.4));
    rings(view, shown);
    const { cards } = dial;
    const layout = [width, rem, document.fonts?.status].join();
    if (dial.fitted !== layout && cards[0]?.isConnected) {
      dial.fitted = layout;
      hug(cards);
      dial.tallest = Math.max(
        ...Array.from(cards, (card) => (card as HTMLElement).offsetHeight),
      );
      // What follows the dial has to lie on the planet.
      (cards[0].parentElement as HTMLElement).style.minHeight =
        width <= 1100
          ? `${roomFor(dial.tallest, pearl.r, rem) + 2 * rem}px`
          : "";
    }
    const taken = Array.from(
      dial.words?.querySelectorAll("h1, h2, p > *, button") ?? [],
      view.box,
    );
    const reach = pearl.r * 1.105;
    const out = Math.min(width * (width <= 1100 ? 0.25 : 0.285), reach * 0.86);
    const side = Math.asin(out / reach);
    const ballSize = rem * (width <= 1100 ? 1 : 1.25);
    /** How high words can hang when they start this far from the middle. */
    const clear = pearl.r * RINGS_END + 1.25 * rem;
    const over = (from: number) =>
      Math.sqrt(Math.max(0, clear ** 2 - Math.max(0, from) ** 2));
    const edge = width / 2 - Math.max(rem * 1.25, width * 0.03);

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i] as HTMLElement;
      const place = placeOf(i, dial.spin, cards.length);
      const far = Math.abs(place);
      // Past the edge of the page a story goes round below, unseen.
      if (far > 1.5 || far < 0.02) {
        card.style.visibility = "hidden";
        // Left below, it would add empty room to scroll into.
        card.style.transform = "";
        continue;
      }
      const sign = place < 0 ? -1 : 1;
      const angle = far < 1 ? far * side : side + (far - 1) * 2.2;
      const x = pearl.x + sign * reach * Math.sin(angle);
      const y = pearl.y - reach * Math.cos(angle);
      const arrived = smooth((far - 0.45) / 0.45);

      const wide = card.offsetWidth;
      const tall = card.offsetHeight;
      // At rest: beside the pearl, inside the page, under the headline.
      let from = Math.max(rem * 0.75, Math.min(out - ballSize, edge - wide));
      const lowest = taken
        .filter((box) => box.width / 2 > from - rem)
        .reduce((low, box) => Math.max(low, box.y + box.height), 0);
      const down = Math.max(
        0,
        lowest + rem * 0.75 - (pearl.y - over(from) - tall),
      );
      if (down) {
        // Further out the ring is lower, so the words find room there.
        const height = Math.max(0, over(from) - down);
        from = Math.max(
          from,
          Math.min(Math.sqrt(clear ** 2 - height ** 2), edge - wide),
        );
      }
      const lift = Math.max(
        0,
        lowest + rem * 0.75 + tall - (pearl.y - over(from)),
      );
      // On the way there they keep the same place beside their pearl.
      const inner = sign * (x - pearl.x) + from - out;
      const box = {
        x: pearl.x + sign * inner - (sign < 0 ? wide : 0),
        y: pearl.y - over(inner) + lift - tall,
        width: wide,
        height: tall,
      };
      const free = Math.min(...taken.map((other) => apart(box, other)), rem);
      const opacity =
        shown *
        arrived *
        (1 - smooth((far - 1.02) / 0.1)) *
        smooth(free / (rem * 0.6));

      // Where a long story has to hang lower, the lines fade out around it.
      context.globalCompositeOperation = "destination-out";
      context.shadowColor = css([0, 0, 0], opacity);
      context.shadowBlur = rem * view.context.getTransform().a;
      context.shadowOffsetX = 2 * width * view.context.getTransform().a;
      context.fillRect(box.x - 2 * width, box.y, wide, tall);
      context.shadowOffsetX = 0;
      context.globalCompositeOperation = "source-over";

      context.globalAlpha =
        smooth(shown * 4 - 3) * arrived * (1 - smooth((far - 1.15) / 0.3));
      context.shadowColor = css([29, 53, 82], 0.24);
      context.shadowBlur = rem / 2;
      context.shadowOffsetY = rem / 8;
      ball(context, i % 3 === 1 ? paintBlush() : paintPearl(), x, y, ballSize);
      context.shadowColor = "transparent";
      context.shadowOffsetY = 0;
      context.globalAlpha = 1;

      card.style.visibility = opacity > 0.01 ? "visible" : "hidden";
      card.dataset.side = sign < 0 ? "left" : "right";
      card.style.opacity = String(opacity);
      card.style.transform = `translate(${box.x - room.x}px, ${box.y - room.y}px)`;
      const seat = card.firstElementChild as HTMLElement;
      seat.style.transform = `translate(-50%, -50%) translate(${x - box.x}px, ${y - box.y}px)`;
    }
  },
});
