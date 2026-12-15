import type { Flow } from "@aomi-labs/client/trace";

/** Line left visible on each side of an edge label. */
const STUB = 22;
/** The space between two steps when no edge there has a label. */
const BARE_GAP = 48;
/**
 * Extra length on each side when a gap's arrows fan out or join. A row
 * takes half: its labels already keep the steps apart.
 */
const FAN = 18;
/** The least distance between two lines or labels sharing a gap. */
const CLEAR = 16;
/** An arrow stops this far short of its box. */
const TIP = 4;

type Line = { index: number; want: number; room: number; at: number };

/** Moves labels that want the same spot apart, keeping them centred as a group. */
function spread(lines: Line[], available: number) {
  const sorted = [...lines].sort((a, b) => a.want - b.want);
  let taken = -Infinity;
  let drift = 0;
  for (const line of sorted) {
    line.at = Math.max(line.want, taken + line.room / 2);
    drift += line.at - line.want;
    taken = line.at + line.room / 2 + CLEAR;
  }
  if (!sorted.length) return;
  // A fan near either side can push its outer label outside the figure.
  let end = available;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const line = sorted[i]!;
    line.at = Math.min(line.at - drift / sorted.length, end - line.room / 2);
    end = line.at - line.room / 2 - CLEAR;
  }
  let start = 0;
  for (const line of sorted) {
    line.at = Math.max(line.at, start + line.room / 2);
    start = line.at + line.room / 2 + CLEAR;
  }
}

const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);
const half = (value: number) => Math.round(value * 2) / 2;

/**
 * CSS places the boxes: steps side by side, or stacked when the flow is
 * top-down or too wide for its container. This measures them, then draws each
 * arrow through its label and puts the label there. It writes only the
 * attributes and styles React leaves alone, so it can run again on any resize.
 */
export function layoutFlow(root: HTMLElement, flow: Flow) {
  if (root.clientWidth === 0) return; // hidden: a resize calls again

  const all = <T extends Element>(part: string) => [
    ...root.querySelectorAll<T>(`[data-flow-${part}]`),
  ];
  const keyed = <T extends HTMLElement | SVGElement>(part: string) =>
    new Map(
      all<T>(part).map((el) => [el.getAttribute(`data-flow-${part}`), el]),
    );
  const layers = all<HTMLElement>("layer");
  const gaps = all<HTMLElement>("gap");
  const boxes = keyed<HTMLElement>("node");
  const tags = keyed<HTMLElement>("edge");
  const paths = keyed<SVGPathElement>("path");
  const tips = keyed<SVGPathElement>("tip");

  const labelSize = flow.edges.map((edge, index) => {
    const tag = edge.label && tags.get(String(index));
    return tag ? { w: tag.offsetWidth, h: tag.offsetHeight } : { w: 0, h: 0 };
  });

  let stackedWidth = 0;
  /** Applies one orientation and returns the length the gaps need along it. */
  const orient = (vertical: boolean) => {
    root.toggleAttribute("data-vertical", vertical);
    return sum(
      gaps.map((gap, step) => {
        const own = labelSize.filter(
          (_, index) => flow.edges[index]!.step === step,
        );
        const sizes = own.filter((size) => size.w > 0);
        const along =
          Math.max(
            BARE_GAP,
            ...sizes.map((size) => (vertical ? size.h : size.w) + 2 * STUB),
          ) + (own.length > 1 ? (vertical ? 2 : 1) * FAN : 0);
        const across = sum(
          own.map(
            (size) => Math.max(vertical ? size.w : size.h, CLEAR) + CLEAR,
          ),
        );
        if (vertical) stackedWidth = Math.max(stackedWidth, across);
        gap.style.minWidth = vertical ? "" : `${along}px`;
        gap.style.minHeight = vertical ? `${along}px` : `${across}px`;
        return along;
      }),
    );
  };
  // Measure unconstrained before choosing an orientation on each resize.
  // On phones, scroll only the diagram if even the stacked rows cannot fit.
  root.style.minWidth = "";
  const gapsWidth = orient(false);
  const widths = layers.map((layer) => layer.offsetWidth);
  const wide = gapsWidth + sum(widths);
  const vertical = flow.direction === "TD" || root.clientWidth < wide;
  if (vertical) {
    flow.layers.forEach((layer, index) => {
      if (layer.length === 1) return;
      // Crowded rows use compact padding. Measure the contents before
      // stacking, while their intrinsic sizes are still available.
      const compact =
        layer.length >= 3 &&
        !layer.some(({ label }) => label.ref?.startsWith("out:"));
      let cell = widths[index]!;
      if (compact) {
        cell = 72;
        for (const { name } of layer) {
          for (const child of boxes.get(name)!.children) {
            // Compact boxes add 4px of padding and a 1px border per side.
            cell = Math.max(cell, child.getBoundingClientRect().width + 10);
          }
        }
      }
      stackedWidth = Math.max(
        stackedWidth,
        Math.ceil(cell) * layer.length + 8 * (layer.length - 1),
      );
    });
    orient(true);
    root.style.minWidth = `${stackedWidth}px`;
  }

  // From here on `along` runs with the flow and `across` runs over it.
  const frame = root.getBoundingClientRect();
  const measure = (el: Element) => {
    const rect = el.getBoundingClientRect();
    const x = { start: rect.left - frame.left, size: rect.width };
    const y = { start: rect.top - frame.top, size: rect.height };
    const [along, across] = vertical ? [y, x] : [x, y];
    return {
      start: along.start,
      end: along.start + along.size,
      mid: across.start + across.size / 2,
    };
  };
  const point = (along: number, across: number) =>
    vertical
      ? `${half(across)} ${half(along)}`
      : `${half(along)} ${half(across)}`;

  gaps.forEach((gap, step) => {
    const own = flow.edges
      .map((edge, index) => ({ edge, index }))
      .filter(({ edge }) => edge.step === step);
    const ends = new Map(
      own.map(({ edge, index }) => [
        index,
        { a: measure(boxes.get(edge.from)!), b: measure(boxes.get(edge.to)!) },
      ]),
    );
    const lines = own.map(({ edge, index }): Line => {
      const { a, b } = ends.get(index)!;
      const fan = new Set(
        own.filter((o) => o.edge.from === edge.from).map((o) => o.edge.to),
      ).size;
      const join = new Set(
        own.filter((o) => o.edge.to === edge.to).map((o) => o.edge.from),
      ).size;
      // A label sits beside the end that tells its arrow from the others.
      const want =
        fan > 1 && join === 1
          ? b.mid
          : join > 1 && fan === 1
            ? a.mid
            : (a.mid + b.mid) / 2;
      const size = labelSize[index]!;
      const room = Math.max(vertical ? size.w : size.h, CLEAR);
      return { index, want, room, at: want };
    });
    spread(lines, vertical ? frame.width : frame.height);

    const span = measure(gap);
    const centre = (span.start + span.end) / 2;
    for (const { index, at } of lines) {
      const { a, b } = ends.get(index)!;
      const from = a.end;
      const to = b.start - TIP;
      // Two S-curves that meet level at the label.
      const lead = (centre - from) / 2;
      const tail = (to - centre) / 2;
      paths
        .get(String(index))
        ?.setAttribute(
          "d",
          `M${point(from, a.mid)}C${point(from + lead, a.mid)} ` +
            `${point(centre - lead, at)} ${point(centre, at)}` +
            `C${point(centre + tail, at)} ${point(to - tail, b.mid)} ${point(to, b.mid)}`,
        );
      tips
        .get(String(index))
        ?.setAttribute(
          "d",
          `M${point(to, b.mid)}m${point(-5, -4)}l${point(5, 4)} ${point(-5, 4)}`,
        );
      const tag = tags.get(String(index));
      if (!tag || !flow.edges[index]!.label) continue;
      const [left, top] = vertical ? [at, centre] : [centre, at];
      tag.style.left = `${half(left)}px`;
      tag.style.top = `${half(top)}px`;
    }
  });
  root.setAttribute("data-ready", "");
}
