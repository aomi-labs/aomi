import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LivingMark } from "./living-mark";

let reduced = true;
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  reduced = true;
  frames = [];
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: reduced })),
  );
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    frames.push(frame),
  );
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  Element.prototype.animate ??= vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const part = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll(`[data-part="${name}"]`)].at(-1)!;
/** Plays `ms` of frames and says how far the ring swayed each way. */
function play(root: HTMLElement, ms: number) {
  let least = 0;
  let most = 0;
  const from = performance.now();
  for (let t = 40; t <= ms && frames.length; t += 40) {
    const [frame] = frames.splice(0);
    act(() => frame!(from + t));
    const turn = part(root, "sway").getAttribute("transform") ?? "";
    const degrees = Number(/rotate\(([\d.-]+)/.exec(turn)?.[1] ?? 0);
    least = Math.min(least, degrees);
    most = Math.max(most, degrees);
  }
  return { least, most };
}

it("starts as the logo and changes only the small ring", () => {
  const { container, rerender } = render(<LivingMark />);
  const big = part(container, "ring")
    .closest("svg")!
    .querySelector('[data-mark="big"]')!.outerHTML;
  const shapes = new Set([part(container, "ring").getAttribute("d")]);
  for (const state of ["wait", "done", "fail"] as const) {
    rerender(<LivingMark state={state} />);
    shapes.add(part(container, "ring").getAttribute("d"));
    expect(container.querySelector('[data-mark="big"]')!.outerHTML).toBe(big);
  }
  expect(shapes.size).toBe(4);
  rerender(<LivingMark state="ask" />);
  expect(part(container, "ask").getAttribute("transform")).toBe("scale(1.000)");
  rerender(<LivingMark />);
  expect(shapes).toContain(part(container, "ring").getAttribute("d"));
  expect(part(container, "ask").getAttribute("transform")).toBe("scale(0.000)");
});

it("sways for as long as it works, then comes to rest as the logo", () => {
  reduced = false;
  const { container, rerender } = render(<LivingMark state="work" />);
  const { least, most } = play(container, 6_000);
  for (const reach of [-least, most]) {
    expect(reach).toBeGreaterThan(10);
    expect(reach).toBeLessThan(18);
  }
  expect(frames).toHaveLength(1);
  rerender(<LivingMark />);
  play(container, 5_000);
  expect(frames).toHaveLength(0);
  expect(part(container, "sway").getAttribute("transform")).toBe(
    "rotate(0.00 181 181)",
  );
});

it("holds still while it works when motion is reduced", () => {
  render(<LivingMark state="work" />);
  expect(frames).toHaveLength(0);
});

it("draws a finished answer from history without playing it", () => {
  reduced = false;
  const { container } = render(<LivingMark state="done" />);
  expect(frames).toHaveLength(0);
  expect(part(container, "ring").getAttribute("d")).not.toContain("ZM");
});
