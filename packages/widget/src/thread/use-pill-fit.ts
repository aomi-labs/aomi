import { type RefObject, useRef } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { chipKey, chipRank, isPackageChip } from "@aomi-labs/client/trace";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";

/**
 * One line, icon · title · pills: the title keeps its whole text while a
 * pill can still go. Pills that don't fit hide, lowest `chipRank` first (the
 * later of equals first). Failures, coverage warnings and an activated
 * package stay visible even when the title has to ellipsize.
 *
 * `line` is the flex row and `id` the row it shows. The returned `title` ref goes on the truncating element and
 * `pills` on the box that holds the pills and nothing else.
 */
export function usePillFit(
  line: RefObject<HTMLElement | null>,
  id: string,
  title: string,
  chips: readonly DisplayChip[],
  icon: string,
) {
  const text = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const shape = [id, title, icon, ...chips.map(chipKey)].join("\u0000");

  useIsomorphicLayoutEffect(() => {
    const row = line.current;
    const name = text.current;
    const pills = box.current;
    if (!row || !name || !pills) return;
    const items = [...pills.children] as HTMLElement[];
    const order = items
      .map((_, index) => index)
      .sort((a, b) => chipRank(chips[a]!) - chipRank(chips[b]!) || b - a);
    const failure = chips.findIndex(
      (chip) => chip.kind === "status" && chip.status === "failed",
    );
    const warning = chips.findIndex(
      (chip) => chip.kind === "text" && chip.icon === "glyph:warning",
    );
    const keep =
      failure !== -1
        ? failure
        : icon === "glyph:package"
          ? chips.findIndex(isPackageChip)
          : warning;
    const fit = () => {
      pills.style.display = "";
      items.forEach((item) => (item.style.display = ""));
      let hidden = 0;
      for (const index of order) {
        if (
          name.scrollWidth <= name.clientWidth &&
          pills.scrollWidth <= pills.clientWidth
        )
          break;
        if (index === keep) continue;
        items[index]!.style.display = "none";
        hidden += 1;
      }
      // An empty box would still hold a gap.
      if (hidden === items.length) pills.style.display = "none";
    };
    // Measured in the next frame, before it is painted: reading widths inside
    // React's commit would force a layout of the whole page there.
    const frame = requestAnimationFrame(fit);
    if (typeof ResizeObserver === "undefined")
      return () => cancelAnimationFrame(frame);
    // The parent too: a line that fits hugs its content and would not notice
    // the room it gains back.
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    if (row.parentElement) observer.observe(row.parentElement);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [shape]);

  return { title: text, pills: box };
}
