import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGuidedCanvas, type Layer } from "./canvas";

/** Runs the next animation frames, 16 ms apart. */
let frames: (count?: number) => void;
let reduced: boolean;

beforeEach(() => {
  let next: FrameRequestCallback | undefined;
  let now = performance.now();
  reduced = false;
  frames = (count = 1) => {
    for (let i = 0; i < count; i++) next?.((now += 16));
  };
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
    next = frame;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    next = undefined;
  });
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  // A browser with a flat canvas and no WebGL.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((
    kind: string,
  ) =>
    kind === "2d"
      ? new Proxy({}, { get: () => () => {}, set: () => true })
      : null) as never);
});
afterEach(() => vi.unstubAllGlobals());

const boxed = <T extends Element>(element: T, y = 0, height = 800) => {
  element.getBoundingClientRect = () => new DOMRect(0, y, 1000, height);
  return element;
};

/** A canvas on a page, with what each picture was drawn at in the last frame
 * that drew anything. */
function setUp(sky = false) {
  const canvas = createGuidedCanvas({ sky });
  const root = document.createElement("div");
  vi.spyOn(root, "prepend").mockImplementation(function (
    this: Element,
    holder,
  ) {
    this.append(boxed(holder as Element));
  });
  document.body.append(root);
  canvas.attach(root);
  let drawn: Record<string, number> = {};
  const show = (name: string, kind: Layer["kind"], y = 0) => {
    const host = boxed(document.createElement("div"), y);
    root.append(host);
    const leave = canvas.add(host, () => ({
      kind,
      rest: () => ({ x: 0, y: 0, r: 0, turn: 0 }),
      draw: (_view, _room, shown) => {
        drawn[name] = shown;
      },
    }));
    return {
      leave: () => {
        host.remove();
        leave();
      },
      moveTo: (top: number) => boxed(host, top),
    };
  };
  /** Settles, then reads what is on the page. A still page that has nothing
   * new keeps what it drew before. */
  const settled = () => {
    let last = {};
    for (let i = 0; i < 200; i++) {
      drawn = {};
      frames();
      if (Object.keys(drawn).length) last = drawn;
    }
    return last;
  };
  return { show, settled };
}

describe.each([
  ["reduced motion", { reduced: true, sky: false }],
  ["no WebGL", { reduced: false, sky: true }],
  ["motion", { reduced: false, sky: false }],
])("with %s", (_, mode) => {
  beforeEach(() => {
    reduced = mode.reduced;
  });

  it("finishes the picture that follows the wait", () => {
    const { show, settled } = setUp(mode.sky);
    const wait = show("wait", "wait");
    expect(settled()).toEqual({ wait: 1 });
    wait.leave();
    show("answer", "picture");
    expect(settled()).toEqual({ answer: expect.closeTo(1) });
  });

  it("gives the page back to a picture when what covered it leaves", () => {
    const { show, settled } = setUp(mode.sky);
    show("answer", "picture");
    const wait = show("wait", "wait");
    expect(settled()).toEqual({ wait: expect.closeTo(1) });
    wait.leave();
    expect(settled()).toEqual({ answer: expect.closeTo(1) });
  });

  it("shows the answer in view when a thread has several", () => {
    const { show, settled } = setUp(mode.sky);
    const first = show("first", "picture");
    const second = show("second", "picture", 900);
    expect(settled()).toEqual({ first: expect.closeTo(1) });
    first.moveTo(-900);
    second.moveTo(0);
    expect(settled()).toEqual({ second: expect.closeTo(1) });
  });

  it("draws a picture that React mounts twice once", () => {
    const { show, settled } = setUp(mode.sky);
    show("answer", "picture").leave();
    show("answer", "picture");
    expect(settled()).toEqual({ answer: expect.closeTo(1) });
  });
});
