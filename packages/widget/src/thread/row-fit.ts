import { type RefObject, useRef } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { chipKey } from "./trace-display";
import { useIsomorphicLayoutEffect } from "./trace-motion";

/** The title keeps this share of a crowded row (all of it, if shorter). */
const TITLE_SHARE = 0.4;

const gapOf = (el: Element) => parseFloat(getComputedStyle(el).columnGap) || 0;
const widthOf = (el: Element) => el.getBoundingClientRect().width;

/**
 * One trace row on one line: icon · title · pills. The title ellipsizes
 * first but keeps 40% of the row; pills never truncate, and the ones that
 * still don't fit hide, lowest `data-rank` first. A row that wraps (`wrap`,
 * an expanded row, or the narrow-screen classes) puts every pill on a
 * second line under its title.
 *
 * `row` is the flex line; the returned `title` ref goes on the truncating
 * element (its `scrollWidth` is the whole text) and `chips` on the box that
 * holds the pills and nothing else.
 */
export function useRowFit(
  row: RefObject<HTMLElement | null>,
  title: string,
  chips: readonly DisplayChip[],
  wrap: boolean,
) {
  const text = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const shape = [title, wrap, ...chips.map(chipKey)].join("\u0000");

  useIsomorphicLayoutEffect(() => {
    const el = row.current;
    const name = text.current;
    const box = line.current;
    if (!el || !name || !box) return;
    const fit = () => {
      const pills = [...box.children] as HTMLElement[];
      pills.forEach((pill) => (pill.style.display = ""));
      if (wrap || getComputedStyle(el).flexWrap === "wrap") return;
      const width = el.clientWidth;
      const items = [...el.children];
      const besides =
        items.reduce(
          (sum, item) => (item === box ? sum : sum + widthOf(item)),
          -widthOf(name),
        ) +
        gapOf(el) * (items.length - 1);
      const room =
        width - besides - Math.min(name.scrollWidth, width * TITLE_SHARE);
      const gap = gapOf(box);
      const widths = pills.map((pill) => widthOf(pill) + gap);
      let need = widths.reduce((sum, w) => sum + w, -gap);
      const rank = (index: number) => Number(pills[index]!.dataset.rank);
      const order = pills
        .map((_, index) => index)
        .sort((a, b) => rank(a) - rank(b) || b - a);
      for (const index of order) {
        if (need <= room) break;
        pills[index]!.style.display = "none";
        need -= widths[index]!;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    // The parent too: a row that fits its pills hugs them and would not
    // notice the room it gains back.
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, [shape]);

  return {
    title: text,
    chips: line,
    /** The row: one line, two only when it wraps. */
    rowClass: wrap ? "flex-wrap" : "@max-[30rem]:flex-wrap",
    /** The pills: after the title, or a second line under it (26px: the
     * icon column and its gap). */
    chipsClass: wrap
      ? "order-last basis-full flex-wrap pl-[26px]"
      : "@max-[30rem]:order-last @max-[30rem]:basis-full @max-[30rem]:flex-wrap @max-[30rem]:pl-[26px]",
  };
}
