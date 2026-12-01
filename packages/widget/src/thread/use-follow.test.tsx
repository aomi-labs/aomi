import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";
import { holdStill, useFollow } from "./use-follow";

const descriptors = new Map<string, PropertyDescriptor | undefined>();
/** Where the answer sits in the transcript; a fold above it changes this. */
let answerAt = 800;

beforeEach(() => {
  vi.useFakeTimers();
  answerAt = 800;
  for (const property of ["scrollHeight", "clientHeight", "scrollTop"])
    descriptors.set(
      property,
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, property),
    );
  const offsets = new WeakMap<HTMLElement, number>();
  Object.defineProperties(HTMLElement.prototype, {
    scrollTop: {
      configurable: true,
      get() {
        return offsets.get(this) ?? 0;
      },
      set(value: number) {
        offsets.set(this, Math.max(0, Math.min(value, 1700)));
      },
    },
    scrollHeight: {
      configurable: true,
      get() {
        return this.dataset?.testid === "viewport" ? 2000 : 0;
      },
    },
    clientHeight: {
      configurable: true,
      get() {
        return this.dataset?.testid === "viewport" ? 300 : 0;
      },
    },
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  for (const [property, descriptor] of descriptors) {
    if (descriptor)
      Object.defineProperty(HTMLElement.prototype, property, descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, property);
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Chat() {
  const viewport = useRef<HTMLDivElement>(null);
  useFollow(viewport, {
    enabled: true,
    startFollowing: false,
    threadId: "a",
    sentCount: 0,
  });
  return (
    <div ref={viewport} data-testid="viewport">
      <div className="aui-assistant-message-root">
        <button data-testid="header">Worked</button>
        <div
          className="aui-working-answer"
          ref={(node) => {
            if (!node) return;
            node.getBoundingClientRect = () =>
              ({
                top: answerAt - viewport.current!.scrollTop,
              }) as DOMRect;
          }}
        />
      </div>
    </div>
  );
}

const frames = (ms = 48) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("holding the answer still while the trace above it folds", () => {
  it("keeps the answer in place, and lets the reader's own scroll win", async () => {
    const view = render(<Chat />);
    const viewport = view.getByTestId("viewport");
    // Returning to the bottom resumes following.
    answerAt = 1900;
    viewport.scrollTop = 1700;
    fireEvent.scroll(viewport);
    await frames();

    holdStill(view.getByTestId("header"), 800);
    await frames();
    // The trace folds: the answer moves up by 200 and the hold follows it.
    answerAt -= 200;
    await frames();
    expect(viewport.scrollTop).toBe(1500);

    // Still inside the hold window, the reader scrolls elsewhere.
    viewport.scrollTop = 100;
    fireEvent.scroll(viewport);
    await frames(1000);
    expect(viewport.scrollTop).toBe(100);
  });

  it("keeps the reader's position when a delayed fold starts after they scroll up", async () => {
    const view = render(<Chat />);
    const viewport = view.getByTestId("viewport");
    viewport.scrollTop = 1700;
    fireEvent.scroll(viewport);
    viewport.scrollTop = 100;
    fireEvent.scroll(viewport);

    holdStill(view.getByTestId("header"), 800);
    answerAt -= 50;
    await frames(1000);
    expect(viewport.scrollTop).toBe(100);
  });
});
