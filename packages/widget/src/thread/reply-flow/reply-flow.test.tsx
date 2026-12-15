import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { layoutFlow } from "./layout";
import { parseFlow } from "@aomi-labs/client/trace";
import { ReplyFlow } from "./index";

const NAMES: Record<string, string> = {
  "asset:usdc": "USDC",
  "asset:eth": "ETH",
  "position:p3": "Uniswap V3",
  "package:aomi/uniswap": "Uniswap",
  "package:aomi/aerodrome": "Aerodrome",
  "chain:eip155:8453": "Base",
};
const label = (id: string) => (
  <span data-entity={id}>
    <img alt="" src={`/icons/${id}`} />
    {NAMES[id] ?? id}
  </span>
);
const results: Record<string, unknown> = {
  "out:t1/in": {
    entity: "asset:usdc",
    amount: "2000",
    chain: "chain:eip155:8453",
  },
  "out:t1/out": {
    entity: "asset:eth",
    amount: "0.6498",
    chain: "chain:eip155:8453",
  },
  "out:t1/route": {
    edges: [
      {
        from: "out:t1/in",
        to: "out:t1/out",
        venue: "package:aomi/uniswap",
        share: "65%",
      },
      {
        from: "out:t1/in",
        to: "out:t1/out",
        venue: "package:aomi/aerodrome",
        share: "35%",
      },
    ],
    minimum: "0.64655 ETH",
  },
};
const resolve = (id: string) => results[id] ?? (id in NAMES ? { id } : null);

const SPLIT = [
  "flowchart LR",
  'A["{{out:t1/in}}"] -->|{{package:aomi/uniswap}} · 65%| B["{{out:t1/out}}"]',
  "A -->|{{package:aomi/aerodrome}} · 35%| B",
].join("\n");
const MERGE = [
  "flowchart LR",
  'A["{{asset:eth}}"] -->|Deposit| C["{{position:p3}} · ETH / USDC"]',
  'B["{{asset:usdc}}"] --> C',
].join("\n");

const draw = (body: string) =>
  render(<ReplyFlow body={body} label={label} resolve={resolve} />);
const part = (container: HTMLElement, name: string, key: string | number) =>
  container.querySelector<HTMLElement>(`[data-flow-${name}="${key}"]`)!;

describe("ReplyFlow", () => {
  it("draws a quoted split with amounts, networks, venues and shares", () => {
    const { container } = draw(SPLIT);
    const figure = screen.getByRole("figure", { name: "Quoted route" });

    const source = part(container, "node", "A");
    expect(source).toHaveTextContent("USDC2,000Base");
    expect(part(container, "node", "B")).toHaveTextContent("ETH0.6498Base");
    // The quote's entity is labelled, not the result alias.
    expect(source.querySelector("[data-entity='asset:usdc']")).not.toBeNull();

    expect(part(container, "edge", 0)).toHaveTextContent(
      "From USDC to ETH: Uniswap65%",
    );
    expect(part(container, "edge", 1)).toHaveTextContent(
      "From USDC to ETH: Aerodrome35%",
    );
    expect(container.querySelectorAll("[data-flow-path]")).toHaveLength(2);
    expect(container.querySelectorAll("[data-flow-tip]")).toHaveLength(2);
    expect(container.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(
      within(figure).getByText("Quoted minimum").parentElement,
    ).toHaveTextContent("Quoted minimum0.64655 ETH");
  });

  it("draws a concept without amounts or a quote footer", () => {
    const { container } = draw(MERGE);
    const figure = screen.getByRole("figure", { name: "Illustrative flow" });
    expect(part(container, "node", "C")).toHaveTextContent(
      "Uniswap V3ETH / USDC",
    );
    expect(part(container, "node", "B")).toHaveTextContent(/^USDC$/);
    expect(part(container, "edge", 0)).toHaveTextContent(
      "From ETH to Uniswap V3: Deposit",
    );
    // An unlabelled arrow still reads out where it runs.
    expect(part(container, "edge", 1)).toHaveClass("sr-only");
    expect(part(container, "edge", 1)).toHaveTextContent(
      "From USDC to Uniswap V3",
    );
    expect(within(figure).queryByText("Quoted minimum")).toBeNull();
  });

  it("draws nothing when the path disagrees with its quote", () => {
    const { container } = draw(SPLIT.replace("65%", "60%"));
    expect(container).toBeEmptyDOMElement();
  });

  it("draws nothing for an unknown entity or anything outside the grammar", () => {
    expect(
      draw(MERGE.replace("asset:eth", "asset:nope")).container,
    ).toBeEmptyDOMElement();
    expect(
      draw('flowchart LR\nA["<b onclick=alert(1)>x</b>"] --> B').container,
    ).toBeEmptyDOMElement();
    expect(
      draw('flowchart LR\nA --> B\nclick A href "https://example.com"')
        .container,
    ).toBeEmptyDOMElement();
  });
});

describe("layoutFlow", () => {
  /** jsdom has no layout, so give each part a rectangle by hand. */
  function stage(body: string, width: number) {
    const parsed = parseFlow(body);
    if (!parsed.ok) throw new Error(parsed.reason);
    const { container } = render(
      <ReplyFlow body={body} label={label} resolve={resolve} />,
    );
    const root = container.querySelector<HTMLElement>(".group\\/flow")!;
    const place = (el: Element, x: number, y: number, w: number, h: number) => {
      vi.spyOn(el, "getBoundingClientRect").mockReturnValue(
        new DOMRect(x, y, w, h),
      );
      Object.defineProperties(el, {
        offsetWidth: { configurable: true, value: w },
        offsetHeight: { configurable: true, value: h },
      });
    };
    Object.defineProperty(root, "clientWidth", {
      configurable: true,
      value: width,
    });
    return { flow: parsed.flow, container, root, place };
  }

  it("keeps a wide flow in a row and spreads parallel labels apart", () => {
    const { flow, container, root, place } = stage(SPLIT, 600);
    place(root, 0, 0, 600, 100);
    container
      .querySelectorAll("[data-flow-layer]")
      .forEach((layer) => place(layer, 0, 0, 120, 100));
    place(part(container, "node", "A"), 0, 0, 120, 100);
    place(part(container, "node", "B"), 480, 0, 120, 100);
    place(container.querySelector("[data-flow-gap]")!, 120, 0, 360, 100);
    place(part(container, "edge", 0), 0, 0, 100, 30);
    place(part(container, "edge", 1), 0, 0, 110, 30);

    layoutFlow(root, flow);

    expect(root).not.toHaveAttribute("data-vertical");
    expect(root).toHaveAttribute("data-ready");
    // Both labels sit mid-gap, one above and one below the centre line.
    expect(part(container, "edge", 0).style.left).toBe("300px");
    expect(part(container, "edge", 0).style.top).toBe("27px");
    expect(part(container, "edge", 1).style.top).toBe("73px");
    expect(part(container, "path", 0).getAttribute("d")).toMatch(
      /^M120 50C.* 300 27C.* 476 50$/,
    );
    expect(part(container, "tip", 0)).toHaveAttribute(
      "d",
      "M476 50m-5 -4l5 4 -5 4",
    );
    // The gap makes room for its widest label, the fan and both rows.
    const gap = container.querySelector<HTMLElement>("[data-flow-gap]")!;
    expect(gap.style.minWidth).toBe("172px");
    expect(gap.style.minHeight).toBe("92px");
  });

  it("stacks the steps when the row does not fit", () => {
    const { flow, container, root, place } = stage(SPLIT, 320);
    place(root, 0, 0, 320, 260);
    container
      .querySelectorAll("[data-flow-layer]")
      .forEach((layer) => place(layer, 0, 0, 120, 100));
    place(part(container, "node", "A"), 60, 0, 200, 80);
    place(part(container, "node", "B"), 60, 180, 200, 80);
    place(container.querySelector("[data-flow-gap]")!, 0, 80, 320, 100);
    place(part(container, "edge", 0), 0, 0, 100, 30);
    place(part(container, "edge", 1), 0, 0, 100, 30);

    layoutFlow(root, flow);

    expect(root).toHaveAttribute("data-vertical");
    // Side by side now, at the height of the gap's middle.
    expect(part(container, "edge", 0).style.top).toBe("130px");
    expect(part(container, "edge", 0).style.left).toBe("102px");
    expect(part(container, "edge", 1).style.left).toBe("218px");
    expect(part(container, "path", 1).getAttribute("d")).toMatch(
      /^M160 80C.* 218 130C.* 160 176$/,
    );
  });

  it("keeps four destinations readable on a phone and releases the width when resized", () => {
    const { flow, container, root, place } = stage(
      "flowchart LR\nA --> B\nA --> C\nA --> D\nA -.->|Refund| E",
      320,
    );
    place(root, 0, 0, 320, 260);
    place(part(container, "edge", 3), 0, 0, 62, 24);
    container
      .querySelectorAll("[data-flow-layer]")
      .forEach((layer) => place(layer, 0, 0, 104, 50));
    layoutFlow(root, flow);
    expect(root.style.minWidth).toBe("312px");
    expect(part(container, "path", 3)).toHaveAttribute(
      "stroke-dasharray",
      "3 5",
    );
    expect(part(container, "tip", 3)).not.toHaveAttribute("stroke-dasharray");
    expect(part(container, "edge", 3)).toHaveTextContent(
      "Dotted arrow from A to E: Refund",
    );
    Object.defineProperty(root, "clientWidth", { value: 680 });
    layoutFlow(root, flow);
    expect(root.style.minWidth).toBe("");
    expect(root).not.toHaveAttribute("data-vertical");
  });

  it("honours a top-down flow even when a row would fit", () => {
    const { flow, root } = stage(SPLIT.replace("LR", "TD"), 900);
    layoutFlow(root, flow);
    expect(root).toHaveAttribute("data-vertical");
  });
});
