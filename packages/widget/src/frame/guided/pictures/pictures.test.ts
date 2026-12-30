import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { View } from "../canvas";
import type { GuidedVisual, Reading } from "../series";
import { drawPicture } from "./index";
import { liftsOf } from "./keys";
import { placeOf } from "./sheet";

const day = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString();
const reading = (value: string, unit = "pct", asOf = day(1)): Reading => ({
  subject: "Sample",
  metric: "reading",
  value,
  unit,
  asOf,
  source: "fixture",
  basis: "example",
});
const visual = (
  relation: GuidedVisual["relation"],
  event: string | undefined,
  rows: Record<string, Reading>,
) =>
  ({
    relation,
    event,
    caption: undefined,
    rows: Object.entries(rows).map(([role, value]) => ({ role, value })),
  }) as GuidedVisual;
const points = (
  event: string | undefined,
  values: readonly (string | undefined)[],
) =>
  ({
    relation: "series",
    event,
    caption: undefined,
    rows: values.flatMap((value, i) =>
      value === undefined
        ? []
        : [{ role: "point", value: reading(value, "usd", day(i + 1)) }],
    ),
  }) as GuidedVisual;
const share = (event: string | undefined, part: string, whole: string) =>
  visual("share", event, { part: reading(part), whole: reading(whole) });

/** Draws one frame and keeps every call with numbers in it. */
function paint(
  from: GuidedVisual,
  shown = 1,
  size: readonly [number, number] = [616, 660],
) {
  const drawing = drawPicture(from);
  if (!drawing) return;
  const calls: [string, ...number[]][] = [];
  const fake: Record<string, unknown> = {};
  const context = new Proxy(fake, {
    get: (_, name: string) =>
      name in fake
        ? fake[name]
        : (...args: unknown[]) => {
            const numbers = args.filter(
              (arg): arg is number => typeof arg === "number",
            );
            calls.push([name, ...numbers]);
            return {
              addColorStop: (at: number) => calls.push(["stop", at]),
            };
          },
    set: (_, name: string, value) => {
      if (typeof value === "number") calls.push([name, value]);
      fake[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const room = { x: 700, y: 90, width: size[0], height: size[1] };
  const view: View = {
    context,
    width: 1440,
    height: 850,
    rem: 16,
    time: 6,
    ease: () => 1,
    still: true,
    lean: 0,
    pearl: { x: 0, y: 0, r: 0, turn: 0 },
    box: () => room,
  };
  view.pearl = drawing.layer.rest(view, room);
  drawing.layer.draw(view, room, shown);
  const all = [...calls.flatMap(([, ...rest]) => rest)].concat(
    Object.values(view.pearl),
  );
  return {
    ...drawing,
    calls,
    pearl: view.pearl,
    finite: all.every(Number.isFinite),
  };
}

beforeEach(() => {
  // No canvas and no WebGL here, so pictures take their plain way.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe("choosing a picture", () => {
  const two = (event: string | undefined, first: string, second: string) =>
    visual("comparison", event, {
      [first]: reading("2"),
      [second]: reading("4"),
    });
  const range = (event?: string) =>
    visual("range", event, {
      low: reading("1"),
      high: reading("2"),
      current: reading("3"),
    });
  it.each([
    ["ring", share("rewards", "77", "100")],
    ["keys", share("holders", "62", "100")],
    ["fan", two("rates", "chosen", "other")],
    ["beam", two("odds", "yes", "no")],
    ["sheet", range()],
    ["sheet", range("breakout")],
    ["blades", points("funding", ["1", "2"])],
  ])("draws %s", (name, from) => {
    const drawn = paint(from);
    expect(drawn?.name).toBe(name);
    expect(drawn?.label).toBeTruthy();
    expect(drawn?.finite).toBe(true);
  });
  it.each([
    share(undefined, "1", "4"),
    share("unlock", "1", "4"),
    two(undefined, "chosen", "other"),
    two("peg", "current", "target"),
    range("something_new"),
    points(undefined, ["1", "1"]),
    points("fund_flow", ["1", "2"]),
    visual("single", undefined, { value: reading("1") }),
    visual("constructor" as never, undefined, { value: reading("1") }),
  ])("leaves %j without a picture", (from) => {
    expect(drawPicture(from)).toBeUndefined();
  });
});

describe("a share", () => {
  const events = ["rewards", "holders"];
  it.each(events)("needs a real part of a real whole: %s", (event) => {
    for (const [part, whole] of [
      ["1", "0"],
      ["-1", "100"],
      ["101", "100"],
      ["1", "-5"],
      ["many", "100"],
      ["", "100"],
    ] as const)
      expect(drawPicture(share(event, part, whole))).toBeUndefined();
    const mixed = { part: reading("5", "eth"), whole: reading("10", "usd") };
    expect(drawPicture(visual("share", event, mixed))).toBeUndefined();
  });
  it.each(events)("draws none, all and the extremes: %s", (event) => {
    for (const [part, whole] of [
      ["0", "100"],
      ["100", "100"],
      ["0.0000001", "1e15"],
      ["1e300", "3e300"],
    ] as const)
      for (const shown of [0, 0.4, 1])
        expect(paint(share(event, part, whole), shown)?.finite).toBe(true);
  });
  it("lifts one key for each hundredth, and part of one for the rest", () => {
    const sum = (part: number) =>
      liftsOf(part).reduce((all, lift) => all + lift, 0);
    expect(sum(0.62)).toBe(62);
    expect(sum(0.29)).toBe(29);
    expect(sum(0.004)).toBeCloseTo(0.4);
    expect(sum(0)).toBe(0);
  });
  it("runs the ring as far round as the share", () => {
    const { calls } = paint(share("rewards", "25", "100"))!;
    const ends = calls.filter(([name]) => name === "arc").map((arc) => arc[5]!);
    expect(ends[1]).toBeCloseTo(0);
  });
});

describe("a comparison", () => {
  const pair = (event: string, roles: [string, string], a: string, b: string) =>
    visual("comparison", event, {
      [roles[0]]: reading(a),
      [roles[1]]: reading(b),
    });

  it("does not mix units", () => {
    for (const [event, ...roles] of [
      ["rates", "chosen", "other"],
      ["odds", "yes", "no"],
    ] as const)
      expect(
        drawPicture(
          visual("comparison", event, {
            [roles[0]]: reading("1", "usd"),
            [roles[1]]: reading("1", "eur"),
          }),
        ),
      ).toBeUndefined();
  });
  it.each([
    ["-4", "3"],
    ["0", "0"],
    ["5", "5"],
    ["1e-12", "1e12"],
    ["1e308", "-1e308"],
  ])("draws a fan for %s and %s", (a, b) => {
    const drawn = paint(pair("rates", ["chosen", "other"], a, b));
    expect(drawn?.finite).toBe(true);
  });
  it("keeps both ends of the fan in proportion to the pearl at zero", () => {
    const { calls, pearl } = paint(
      pair("rates", ["chosen", "other"], "-1.5", "3"),
    )!;
    const lines = calls.filter(([name]) => name === "lineTo");
    const other = lines[70]![2]!;
    const chosen = lines[70 + 71 * 9]![2]!;
    expect((chosen - pearl.y) / (other - pearl.y)).toBeCloseTo(-0.5);
  });
  it("splits the beam by both prices and leaves an estimate out of it", () => {
    const market = { yes: reading("68", "cents"), no: reading("34", "cents") };
    const plain = paint(visual("comparison", "odds", market))!;
    const estimate = { ...reading("99"), basis: "estimate" as const };
    const more = paint(visual("comparison", "odds", { ...market, estimate }))!;
    expect(more.calls).toEqual(plain.calls);
    expect(more.label).toContain("not a market price");
    // Yes takes two thirds of what the two sides cost together.
    const corners = plain.calls.filter(([name]) => name === "lineTo");
    const [top, , , foot] = corners.slice(4, 8).map((corner) => corner[2]!);
    expect((foot! - top!) / 0.36).toBeCloseTo(68 / 102);
  });
  it("does not draw odds without a market", () => {
    for (const [yes, no] of [
      ["0", "0"],
      ["-5", "105"],
    ] as const)
      expect(drawPicture(pair("odds", ["yes", "no"], yes, no))).toBeUndefined();
    expect(
      drawPicture(visual("comparison", "odds", { yes: reading("68") })),
    ).toBeUndefined();
  });
});

describe("a range", () => {
  it("leaves the sheet only outside, on the side it left", () => {
    expect(placeOf(3000, 3300, 3075)).toEqual({ leave: 0, along: 0.25 });
    expect(placeOf(3000, 3300, 3000)).toEqual({ leave: 0, along: 0 });
    expect(placeOf(3000, 3300, 2898).leave).toBeLessThan(0);
    expect(placeOf(3000, 3300, 3400).leave).toBeGreaterThan(0);
    expect(placeOf(5, 5, 5)).toEqual({ leave: 0, along: 0.5 });
    for (const [low, high, current] of [
      [-3, -1, -90],
      [0, 0, 7],
      [1, 2, 1e300],
      [-5, 5, 6],
    ] as const) {
      const { leave } = placeOf(low, high, current);
      expect(Math.sign(leave)).toBe(current > high ? 1 : -1);
      expect(Math.abs(leave)).toBeLessThanOrEqual(1);
    }
  });
  it("needs a low that is not over its high, in one unit", () => {
    const range = (low: Reading, high: Reading) =>
      drawPicture(
        visual("range", undefined, { low, high, current: reading("2") }),
      );
    expect(range(reading("3"), reading("1"))).toBeUndefined();
    expect(range(reading("1", "usd"), reading("3"))).toBeUndefined();
    expect(range(reading("1"), reading("3"))?.name).toBe("sheet");
  });
});

describe("a funding series", () => {
  it.each([
    [["0", "0", "0"]],
    [["-3", "-9"]],
    [["1e300", "-1e300", "1e-300"]],
    [["1", undefined, "-2", "3"]],
    [Array.from({ length: 80 }, (_, i) => String(i % 7))],
  ])("holds %j", (values) => {
    expect(paint(points("funding", values))?.finite).toBe(true);
  });
  it("says how many periods are missing", () => {
    const gap = points("funding", ["1", "2", undefined, "3"]);
    expect(drawPicture(gap)?.label).toContain("1 period has no reading.");
  });
  it("needs two readings in one unit", () => {
    expect(drawPicture(points("funding", ["1"]))).toBeUndefined();
    const mixed = points("funding", ["1", "2"]);
    mixed.rows[1]!.value = reading("2", "eth", day(2));
    expect(drawPicture(mixed)).toBeUndefined();
  });
});

it("draws in a small, a wide and an empty room", () => {
  for (const size of [
    [180, 140],
    [1200, 500],
    [0, 0],
  ] as const)
    for (const from of [
      share("rewards", "9", "100"),
      share("holders", "9", "100"),
      points("funding", ["3", "-1", undefined, "4"]),
    ])
      expect(paint(from, 1, size)?.finite).toBe(true);
});
