import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGuidedCanvas, type Layer } from "./canvas";

// The fake canvas has no pixels to paint a pearl with.
vi.mock("./pearl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pearl")>()),
  paintPearl: () => document.createElement("canvas"),
}));

/** Runs the next animation frames, 16 ms apart unless the computer is slow. */
let frames: (count?: number, apart?: number) => void;
let reduced: boolean;

beforeEach(() => {
  let next: FrameRequestCallback | undefined;
  let now = performance.now();
  reduced = false;
  frames = (count = 1, apart = 16) => {
    for (let i = 0; i < count; i++) next?.((now += apart));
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

/** A canvas on a page. */
function mount(sky = false) {
  const canvas = createGuidedCanvas({ sky });
  const root = document.createElement("div");
  vi.spyOn(root, "prepend").mockImplementation((holder) =>
    root.append(boxed(holder as Element)),
  );
  document.body.append(root);
  canvas.attach(root);
  return { canvas, root };
}

/** Tells what each picture was drawn at in the last frame that drew
 * anything. */
function setUp(sky = false) {
  const { canvas, root } = mount(sky);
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
  /** What the last of these frames drew. */
  const after = (count: number, apart?: number) => {
    frames(count - 1, apart);
    drawn = {};
    frames(1, apart);
    return drawn;
  };
  return { show, settled, after };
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

describe("a picture that leaves", () => {
  it.each([
    ["home", 16],
    ["home", 125],
    ["wait", 16],
    ["wait", 125],
  ] as const)(
    "is gone before the words of the %s page can be read, with a frame every %i ms",
    (kind, apart) => {
      const { show, settled, after } = setUp();
      const answer = show("answer", "picture");
      settled();
      answer.leave();
      show("next", kind);
      // The words start after 100 ms and are half there after 250 ms.
      const { answer: old = 0, next } = after(Math.round(250 / apart), apart);
      expect(old).toBeLessThan(0.06);
      // The next page does not wait for it.
      expect(next).toBeGreaterThan(0.3);
    },
  );

  it.each([
    ["reduced motion", true, false],
    ["no WebGL", false, true],
  ])("is gone in one frame with %s", (_, calm, sky) => {
    reduced = calm;
    const { show, settled, after } = setUp(sky);
    const answer = show("answer", "picture");
    settled();
    answer.leave();
    show("home", "home");
    expect(after(1)).toEqual({ home: 1 });
  });
});

describe.each([
  ["reduced motion", true],
  ["motion", false],
])("an empty canvas with %s", (_, calm) => {
  // Chromium can keep old pixels on screen when a frame only clears.
  it("leaves the page until something is drawn again", () => {
    reduced = calm;
    const { canvas, root } = mount();
    const art = root.querySelector("canvas")!;
    const show = () => {
      const host = boxed(document.createElement("div"));
      root.append(host);
      return canvas.add(host, () => ({
        kind: "picture",
        rest: () => ({ x: 0, y: 0, r: 0, turn: 0 }),
        draw: () => {},
      }));
    };
    const leave = show();
    frames(200);
    expect(art.hidden).toBe(false);
    leave();
    frames(200);
    expect(art.hidden).toBe(true);
    show();
    frames();
    expect(art.hidden).toBe(false);
  });
});

describe("the large pearl", () => {
  /** A page whose one picture keeps the pearl in the middle of its room. */
  function pearlPage() {
    const { canvas, root } = mount();
    const pearl = { x: 0, y: 0, r: 0 };
    const show = (y: number, words?: Element) => {
      const host = boxed(document.createElement("div"), y, 400);
      root.append(words ?? host);
      words?.append(host);
      const leave = canvas.add(host, () => ({
        kind: "wait",
        rest: (_view, room) => ({
          x: room.x + room.width / 4,
          y: room.y + room.height / 2,
          r: 80,
          turn: 0,
        }),
        draw: (view) => void Object.assign(pearl, view.pearl),
      }));
      return {
        moveTo: (top: number) => boxed(host, top, 400),
        leave: () => {
          host.remove();
          leave();
        },
      };
    };
    return { pearl, show };
  }

  it("moves with its room in the same frame", () => {
    const { pearl, show } = pearlPage();
    const wait = show(100);
    frames(200);
    expect(pearl.y).toBeCloseTo(300);
    wait.moveTo(340);
    frames();
    expect(pearl.y).toBeCloseTo(540);
  });

  it("gets smaller above the message box, and leaves when there is no room", () => {
    const { pearl, show } = pearlPage();
    // The words that scroll end at 600, where the message box begins.
    const words = boxed(document.createElement("div"), 0, 600);
    words.className = "aui-thread-viewport";
    const wait = show(100, words);
    frames(200);
    expect(pearl).toMatchObject({
      y: expect.closeTo(300),
      r: expect.closeTo(80),
    });
    // A step opens above it.
    for (const top of [380, 420, 470]) {
      wait.moveTo(top);
      for (let i = 0; i < 60; i++) {
        frames();
        expect(pearl.y + pearl.r).toBeLessThan(600);
      }
      expect(pearl.r).toBeGreaterThan(30);
      expect(pearl.y - pearl.r).toBeGreaterThan(top);
    }
    wait.moveTo(580);
    frames(200);
    expect(pearl.r).toBeLessThan(1);
    wait.moveTo(100);
    frames(200);
    expect(pearl.r).toBeCloseTo(80);
  });

  it("fades where it is when nothing follows it", () => {
    const { pearl, show } = pearlPage();
    const wait = show(100);
    frames(200);
    wait.leave();
    frames(10);
    expect(pearl.r).toBeLessThan(60);
    expect(pearl.x).toBeCloseTo(250);
    expect(pearl.y).toBeCloseTo(300);
  });

  it("grows in its new place after a page without one", () => {
    const { pearl, show } = pearlPage();
    show(100).leave();
    frames(300);
    show(300);
    frames(2);
    expect(pearl.r).toBeLessThan(20);
    expect(pearl.y).toBeCloseTo(500);
  });
});
