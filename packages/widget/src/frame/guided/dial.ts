import type { Layer, View } from "./canvas";
import { mix, paintBlush, paintPearl } from "./pearl";
import { ball, circle, css, smooth, stroke } from "./paint";

/** The short way from one place on a wheel of `count` places to another. */
const around = (distance: number, count: number) =>
  ((((distance + count / 2) % count) + count) % count) - count / 2;

/** Where a story is when the wheel has turned this far. 0 is the headline at
 * the top, -1 and 1 are the cards beside it. Two stories swing back and forth:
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
  /** The live list, so their pearls can still fade once the page has moved on. */
  cards: ArrayLike<Element>;
  /** The layout the cards were last measured in. Empty measures again. */
  fitted: string;
};

/** Where the planet sits under the words. */
function planet({ width, height, rem }: View, top: number, tall: number) {
  const narrow = width <= 1100;
  const small = width <= 760;
  const r = small ? width * 0.98 : Math.min(height * 0.85, width * 0.62);
  const edge = narrow
    ? top + Math.max(small ? 208 : 236, tall * 0.5)
    : Math.max(height * 0.62, top + r * 0.135 + 26 * (rem / 16));
  return { x: width / 2, y: edge + r, r };
}

function rings({ context, pearl, rem }: View, shown: number) {
  for (let i = 0; i < 8; i++) {
    circle(context, pearl.x, pearl.y, pearl.r * (1.075 + i * 0.0085));
    stroke(context, shown * (0.62 - 0.055 * i), (1.1 * rem) / 16);
  }
}

/** Wrapped words leave a card wider than they are. Each card hugs its words. */
function hug(cards: ArrayLike<Element>) {
  const range = document.createRange();
  for (const card of Array.from(cards)) {
    const words = card.lastElementChild as HTMLElement;
    words.style.width = "";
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

/** The stories ride the rings. The canvas draws their pearls, and the cards
 * stay HTML: this only puts each card beside its pearl. */
export const storyDial = (dial: Dial): Layer => ({
  kind: "home",
  rest: (view, room) => ({
    ...planet(view, room.y, room.height),
    turn: 2.75 + dial.turned * 2.1,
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
    }
    const reach = pearl.r * 1.105;
    const side = Math.asin(
      Math.min(width * (width <= 1100 ? 0.25 : 0.285), reach * 0.86) / reach,
    );
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i] as HTMLElement;
      const place = placeOf(i, dial.spin, cards.length);
      const far = Math.abs(place);
      // Past the edge of the page a story goes round below, unseen.
      if (far > 1.5 || far < 0.02) {
        card.style.visibility = "hidden";
        continue;
      }
      const angle =
        far < 1 ? place * side : Math.sign(place) * (side + (far - 1) * 2.2);
      const x = pearl.x + reach * Math.sin(angle);
      const y = pearl.y - reach * Math.cos(angle);
      const arrived = smooth((far - 0.45) / 0.45);

      context.globalAlpha =
        smooth(shown * 4 - 3) * arrived * (1 - smooth((far - 1.15) / 0.3));
      context.shadowColor = css([29, 53, 82], 0.24);
      context.shadowBlur = rem / 2;
      context.shadowOffsetY = rem / 8;
      ball(
        context,
        i % 3 === 1 ? paintBlush() : paintPearl(),
        x,
        y,
        rem * (width <= 1100 ? 1 : 1.25),
      );
      context.shadowColor = "transparent";
      context.globalAlpha = 1;

      card.style.visibility = "visible";
      card.dataset.side = place < 0 ? "left" : "right";
      card.style.opacity = String(
        shown * arrived * (1 - smooth((far - 1.1) / 0.3)),
      );
      const seat = card.firstElementChild as HTMLElement;
      const words = card.lastElementChild as HTMLElement;
      const top = y - seat.offsetTop - seat.offsetHeight / 2;
      // A tall card never climbs into the headline.
      const clear = Math.max(0, room.y + rem / 2 - top - words.offsetTop);
      card.style.transform = `translate(${x - room.x - seat.offsetLeft - seat.offsetWidth / 2}px, ${top - room.y}px)`;
      words.style.translate = `0 ${clear}px`;
    }
  },
});
