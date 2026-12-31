import { afterEach, expect, it, vi } from "vitest";
import type { Box, View } from "./canvas";
import { storyDial } from "./dial";

afterEach(() => vi.restoreAllMocks());

const sized = (tag: string, width: number, height: number, box?: Box) => {
  const element = document.createElement(tag);
  Object.defineProperties(element, {
    offsetWidth: { value: width },
    offsetHeight: { value: height },
  });
  if (box) boxes.set(element, box);
  return element;
};
const boxes = new Map<Element, Box>();
const context = new Proxy({} as CanvasRenderingContext2D, {
  get: (_, key) => (key === "getTransform" ? () => ({ a: 1 }) : () => {}),
  set: () => true,
});

/** Turns a wheel of 23 stories slowly past a full story each way and reads
 * where the words stand. */
function turned(
  page: { width: number; height: number; rem: number },
  words: { width: number; height: number },
) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const { width, height, rem } = page;
  const top = height * 0.48;
  const room = { x: 0, y: top, width, height: height - top - 130 };
  const story = document.createElement("div");
  const middle = (wide: number, y: number, tall: number) => ({
    x: (width - wide) / 2,
    y,
    width: wide,
    height: tall,
  });
  story.append(
    sized("h2", 0, 0, middle(width * 0.85, top - 200, 90)),
    sized("button", 0, 0, middle(Math.min(300, width * 0.8), top - 48, 48)),
  );
  const cards = Array.from({ length: 23 }, () => {
    const card = sized("button", words.width, words.height);
    card.append(document.createElement("i"), document.createElement("span"));
    return card;
  });
  const dial = {
    turned: 0,
    spin: 0,
    past: 0,
    words: story,
    cards,
    tallest: words.height,
    fitted: [width, rem, undefined].join(),
  };
  const view = {
    context,
    width,
    height,
    rem,
    ease: () => 1,
    pearl: { x: 0, y: 0, r: 0, turn: 0 },
    box: (element: Element) => boxes.get(element)!,
  } as unknown as View;
  const layer = storyDial(dial);
  const seen: { at: number; near: number; left: number; right: number }[] = [];
  for (let at = -1; at <= 1; at += 0.05) {
    dial.turned = dial.spin = at;
    Object.assign(view.pearl, layer.rest(view, room));
    layer.draw(view, room, 1);
    for (const card of cards) {
      if (card.style.visibility !== "visible") continue;
      const [x, y] = card.style.transform.match(/-?[\d.]+/g)!.map(Number);
      const { pearl } = view;
      const across = Math.max(x! - pearl.x, pearl.x - x! - words.width, 0);
      const down = pearl.y - (room.y + y! + words.height);
      seen.push({
        at: Math.round(at * 100) / 100,
        near: Math.hypot(across, down) / pearl.r,
        left: x!,
        right: x! + words.width,
      });
    }
  }
  return seen;
}

it.each([
  ["a desktop", { width: 1440, height: 850, rem: 16 }, 230, 90],
  ["a small desktop", { width: 1180, height: 800, rem: 16 }, 200, 100],
  ["a large screen", { width: 2530, height: 1300, rem: 18 }, 300, 90],
  ["a phone", { width: 390, height: 844, rem: 16 }, 150, 110],
  ["a phone with long stories", { width: 390, height: 844, rem: 16 }, 160, 190],
])("keeps the words off the rings on %s, also while it turns", (...row) => {
  const [, page, width, height] = row;
  const seen = turned(page, { width, height });
  // The outermost ring is at 1.1345 planet sizes.
  expect(Math.min(...seen.map(({ near }) => near))).toBeGreaterThan(1.1345);
  const rest = seen.filter(({ at }) => at === 0);
  expect(rest).toHaveLength(2);
  for (const { left, right } of rest) {
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(page.width);
  }
});
