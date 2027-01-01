import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clampHeadline, placeOf, turnTo } from "./dial";
import { grownBy } from "./keypad";
import { drawingOf } from "./pictures";
import {
  GuidedChoice,
  GuidedOutcome,
  GuidedStories,
  GuidedWorking,
} from "./index";
import { seriesOf, type GuidedVisual, type Reading } from "./series";
import type { Box, View } from "./canvas";
import { spread, waitingTrail } from "./trail";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const reading = (value: string, hours = 0, unit = "pct"): Reading => ({
  subject: "BTC",
  metric: "funding_rate",
  value,
  unit,
  asOf: new Date(Date.UTC(2026, 11, 1, hours)).toISOString(),
  source: "fixture",
  basis: "example",
});
const funding = (readings: Reading[]) =>
  ({
    relation: "series",
    event: "funding",
    rows: readings.map((value) => ({ role: "point", value })),
  }) as GuidedVisual;

const stories = ["First", "Second", "Third", "Fourth"].map((label) => ({
  label,
  prompt: `${label} question?`,
}));
function Dial({
  onPick = () => {},
  disabled = false,
  count = 4,
}: {
  onPick?: (index: number) => void;
  disabled?: boolean;
  count?: number;
}) {
  const [index, setIndex] = useState(0);
  return (
    <GuidedStories
      stories={stories.slice(0, count)}
      index={index}
      onIndex={setIndex}
      onPick={onPick}
      disabled={disabled}
    />
  );
}
const headline = () => screen.getByRole("heading").textContent;
const question = (label: string) =>
  screen.getByRole("button", { name: `${label}. ${label} question?` });

it("turns the dial past both ends by keyboard and keeps focus on the question", () => {
  render(<Dial />);
  fireEvent.keyDown(question("First"), { key: "ArrowLeft" });
  expect(headline()).toBe("Fourth");
  expect(question("Fourth")).toHaveFocus();
  fireEvent.keyDown(question("Fourth"), { key: "ArrowRight" });
  expect(headline()).toBe("First");
  fireEvent.keyDown(question("First"), { key: "ArrowRight", metaKey: true });
  expect(headline()).toBe("First");
});

it("brings a neighbour to the top, and picks only the story on top", () => {
  const onPick = vi.fn();
  render(<Dial onPick={onPick} />);
  const cards =
    document.querySelectorAll<HTMLButtonElement>(".aomi-guided-card");
  // Only the two beside the headline can be reached.
  expect([...cards].map((card) => card.disabled)).toEqual([
    true,
    false,
    true,
    false,
  ]);
  fireEvent.click(cards[1]!);
  expect(headline()).toBe("Second");
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.click(question("Second"));
  expect(onPick).toHaveBeenCalledExactlyOnceWith(1);
});

it("still turns while picking is off, and shows a single story alone", () => {
  const { unmount } = render(<Dial disabled />);
  expect(question("First")).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("heading"), { key: "ArrowRight" });
  expect(headline()).toBe("Second");
  unmount();
  render(<Dial count={1} />);
  fireEvent.keyDown(question("First"), { key: "ArrowRight" });
  expect(headline()).toBe("First");
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("holds one title and a note over questions that are not news", () => {
  render(
    <GuidedStories
      stories={stories}
      index={0}
      onIndex={vi.fn()}
      onPick={vi.fn()}
      disabled={false}
      title="What is new?"
      note={<span>Reading</span>}
    />,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "What is new?",
  );
  expect(screen.getByText("Reading")).toBeVisible();
  expect(screen.getByRole("button", { name: "First question?" })).toBeVisible();
});

it("keeps the figure under a long headline, which is cut at a whole word", () => {
  const label =
    "Ethereum ETF outflows hit $2 billion in 2026 as staking climbs, key protocol change set for January";
  render(
    <GuidedStories
      stories={[
        stories[0]!,
        { label, prompt: "How?", context: "ETH $1,619.70" },
      ]}
      index={0}
      onIndex={vi.fn()}
      onPick={vi.fn()}
      disabled={false}
    />,
  );
  const card = screen.getByRole("button", { name: `${label} ETH $1,619.70` });
  expect(card.querySelector("b")).toHaveTextContent("ETH $1,619.70");
  // 22 letters to a line of 20px.
  const line = card.querySelector("em")!;
  line.style.lineHeight = "20px";
  let wide = 22;
  Object.defineProperty(line, "offsetHeight", {
    get: () => Math.ceil(line.textContent!.length / wide) * 20,
  });
  clampHeadline(line);
  expect(line.textContent).toBe(
    "Ethereum ETF outflows hit $2 billion in 2026 as staking climbs…",
  );
  wide = 40;
  clampHeadline(line);
  expect(line.textContent).toBe(label);
});

it("goes the short way round, and seats two stories on one side each", () => {
  expect(turnTo(0, 0, 22, 23)).toBe(-1);
  expect(turnTo(22, 22, 0, 23)).toBe(23);
  expect(placeOf(0, 23, 23)).toBe(0);
  expect(placeOf(22, 0, 23)).toBe(-1);
  expect([placeOf(1, 0, 2), placeOf(0, 1, 2)]).toEqual([1, -1]);
});

it("offers Stop and the track only while it works, and keeps its trace", () => {
  const onStop = vi.fn();
  const page = (live: boolean, stopping = false) => (
    <GuidedWorking
      live={live}
      steps={[{ id: "a", failed: false }]}
      stopping={stopping}
      onStop={onStop}
    >
      <p>Trace</p>
    </GuidedWorking>
  );
  const { container, rerender } = render(page(true));
  const trace = screen.getByText("Trace");
  expect(screen.getByRole("status")).toHaveTextContent("Aomi is working");
  expect(container.querySelector(".aomi-guided-room")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(onStop).toHaveBeenCalledOnce();
  rerender(page(true, true));
  expect(screen.getByRole("button", { name: "Stopping" })).toBeDisabled();
  rerender(page(false));
  expect(screen.getByText("Trace")).toBe(trace);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(container.querySelector(".aomi-guided-room")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

it("spaces steps that finish together, in order, on a thread that ends", () => {
  const at = (seconds: number[]) =>
    spread(
      seconds.map((at, i) => ({ id: String(i), at, failed: false })),
      2,
    ).map((mark) => mark.at);
  expect(at([5, 5, 5, 20])).toEqual([5, 7, 9, 20]);
  expect(at([900])).toEqual([240]);
});

it("starts the pearl beside a few words and never pulls it back", () => {
  const words = document.createElement("div");
  let height = 150;
  const room: Box = { x: 736, y: 200, width: 496, height: 432 };
  const { rest } = waitingTrail({
    seconds: () => 1,
    marks: [],
    beside: () => words,
    settled: 0,
    tip: 0,
    grown: new Map(),
  });
  const at = (tall: number) => {
    height = tall;
    return rest(
      {
        width: 1440,
        height: 850,
        rem: 16,
        box: () => ({ x: 208, y: 230, width: 528, height }),
      } as unknown as View,
      room,
    );
  };
  const first = at(150);
  // Clear of the words' column, and level with them.
  expect(first.x - first.r).toBeGreaterThan(room.x);
  expect(first.x).toBeLessThan(room.x + room.width / 2 - 100);
  expect(first.y - first.r).toBeGreaterThan(230);
  expect(first.y).toBeLessThan(room.y + room.height / 2 - 50);
  const grown = at(500);
  expect([grown.x, grown.y]).toEqual([984, 416]);
  expect(at(150)).toEqual(grown);
});

it("leaves the place of a missing reading empty", () => {
  const series = seriesOf(
    [0, 8, 24, 32].map((hours) => reading("0.01", hours)),
  )!;
  expect(series.blades.map(({ along }) => along)).toEqual([0, 0.25, 0.75, 1]);
  expect(series.missing).toBe(1);
});

it("draws no series from mixed units or readings out of order", () => {
  expect(seriesOf([reading("1"), reading("2", 8, "usd")])).toBeUndefined();
  expect(seriesOf([reading("1", 8), reading("2")])).toBeUndefined();
  expect(seriesOf([reading("1"), reading("", 8)])).toBeUndefined();
});

it("falls back to one reading, then to the pearl", () => {
  const good = funding([reading("0.01"), reading("-0.02", 8)]);
  expect(drawingOf(good).name).toBe("blades");
  const latest = reading("-0.02", 8, "usd");
  const mixed = drawingOf(funding([reading("0.01"), latest]));
  expect(mixed).toMatchObject({ name: "single", reading: latest });
  expect(
    drawingOf({ ...good, event: undefined } as GuidedVisual),
  ).toMatchObject({ name: "single", reading: good.rows[1]!.value });
  expect(drawingOf(undefined).name).toBe("pearl");
});

it("shows a lone reading under the pearl, and nothing in place of missing data", () => {
  const answer = (visual?: GuidedVisual) => (
    <GuidedOutcome
      status="found"
      headline="Wait"
      facts={["It fell."]}
      visual={visual}
    >
      <button>Next</button>
    </GuidedOutcome>
  );
  const single = {
    relation: "single",
    rows: [{ role: "value", value: reading("-1234.50", 0, "usd") }],
  } as GuidedVisual;
  const { rerender } = render(answer(single));
  expect(screen.getByRole("figure")).toHaveTextContent(
    /^−\$1,234\.50BTC · funding rate$/,
  );
  rerender(answer());
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getByRole("region", { name: "Wait" })).toHaveTextContent(
    "It fell.",
  );
});

it("draws five choices as keys only on a wide, tall page", () => {
  const pictureOn = (width: number, height: number, count = 5) => {
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(height);
    const { container, unmount } = render(
      <div className="aomi-guided-page">
        <GuidedChoice
          question="What is your main goal?"
          choices={Array.from({ length: count }, (_, index) => ({
            id: String(index),
            label: `Goal ${index}`,
          }))}
          onPick={vi.fn()}
          disabled={false}
        />
      </div>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(count);
    const kind = container.querySelector("section")!.dataset.kind;
    unmount();
    return kind;
  };
  expect(pictureOn(1280, 720)).toBe("keys");
  expect(pictureOn(1280, 640)).toBe("list");
  expect(pictureOn(390, 844)).toBe("list");
  expect(pictureOn(1440, 900, 6)).toBe("list");
  expect(pictureOn(390, 844, 4)).toBe("keys");
});

it("grows the pearl's area with the amount, up to the limit", () => {
  const sizes = ["", ".", "25", "250", "1000", "2500"].map((value) =>
    grownBy(value, "1000"),
  );
  expect(sizes.map((size) => size ** 2)).toEqual(
    [0, 0, 0.025, 0.25, 1, 1].map((area) => expect.closeTo(area)),
  );
});

it("keeps the pearl growing with an amount that has no limit", () => {
  const sizes = ["", "0.5", "25", "1000", "1000000", "999999999999"].map(
    (value) => grownBy(value),
  );
  expect(sizes[0]).toBe(0);
  expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => a - b));
  expect(sizes.at(-1)).toBeLessThan(1);
});
