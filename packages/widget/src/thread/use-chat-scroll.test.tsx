import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMemo } from "react";
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { ChatViewContext } from "../../../react/src/state/use-chat-view";
import {
  createChatViewStore,
  type ChatViewStore,
} from "../../../react/src/state/chat-view-store";
import { useChatScroll } from "./use-chat-scroll";

let height = 2000;
const resizes = new Set<() => void>();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
beforeEach(() => {
  vi.useFakeTimers();
  height = 2000;
  resizes.clear();
  for (const property of [
    "scrollHeight",
    "clientHeight",
    "scrollTo",
    "scrollTop",
  ])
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
        offsets.set(this, Math.max(0, Math.min(value, height - 300)));
      },
    },
    scrollHeight: {
      configurable: true,
      get() {
        return this.dataset?.testid === "viewport" ? height : 0;
      },
    },
    clientHeight: {
      configurable: true,
      get() {
        return this.dataset?.testid === "viewport" ? 300 : 0;
      },
    },
    scrollTo: {
      configurable: true,
      value(this: HTMLElement, options: ScrollToOptions) {
        const top = this.scrollTop;
        this.scrollTop = Math.min(height - 300, Number(options.top));
        // Browsers emit no scroll event if all content already fits.
        if (this.scrollTop !== top) fireEvent.scroll(this);
      },
    },
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {
        resizes.add(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        resizes.delete(this.callback);
      }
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

function Viewport({ paged }: { paged: boolean }) {
  const scroll = useChatScroll(false, false, paged);
  return (
    <ThreadPrimitive.Root>
      <div {...scroll.viewportProps} data-testid="viewport">
        <div>Actual native viewport content</div>
      </div>
      <ThreadPrimitive.ScrollToBottom>Down</ThreadPrimitive.ScrollToBottom>
    </ThreadPrimitive.Root>
  );
}
function Fixture({
  store,
  id = "a",
  running = false,
  ready = true,
  sent = false,
  paged = false,
}: {
  store: ChatViewStore;
  id?: string;
  running?: boolean;
  ready?: boolean;
  /** The reader has just sent a message. */
  sent?: boolean;
  /** Each exchange has a page of its own. */
  paged?: boolean;
}) {
  const view = useMemo(() => ({ store, threadId: id }), [store, id]);
  const messages: ThreadMessageLike[] = [
    {
      id: `${id}-message`,
      role: "assistant",
      content: [{ type: "text", text: "Native scroll fixture" }],
    },
  ];
  if (sent)
    messages.push({
      id: `${id}-sent`,
      role: "user",
      content: [{ type: "text", text: "Next question" }],
    });
  const runtime = useExternalStoreRuntime({
    messages: ready ? messages : [],
    isRunning: running,
    onNew: async () => {},
    convertMessage: (message) => message,
  });
  return (
    <ChatViewContext.Provider value={view}>
      <AssistantRuntimeProvider runtime={runtime}>
        <Viewport key={id} paged={paged} />
      </AssistantRuntimeProvider>
    </ChatViewContext.Provider>
  );
}
const frames = async () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(32);
  });
const resize = () =>
  act(() => {
    for (const callback of resizes) callback();
  });

describe("saved scroll with the native assistant viewport", () => {
  it("keeps a restored reader on A→B→A after native initialize/switch frames and content growth", async () => {
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 100, atBottom: false } });
    const view = render(<Fixture store={store} />);
    const viewport = () => view.getByTestId("viewport");
    fireEvent.scroll(viewport());
    await frames();
    expect(viewport().scrollTop).toBe(100);
    height = 2200;
    resize();
    expect(viewport().scrollTop).toBe(100);
    view.rerender(<Fixture store={store} id="b" />);
    await frames();
    expect(viewport().scrollTop).toBe(1900);
    view.rerender(<Fixture store={store} id="a" />);
    fireEvent.scroll(viewport());
    await frames();
    expect(viewport().scrollTop).toBe(100);
    expect(store.get("a")?.scroll).toEqual({ top: 100, atBottom: false });
    height = 2500;
    resize();
    expect(viewport().scrollTop).toBe(100);
  });

  it("offers the way down only to a reader away from the bottom", async () => {
    const view = render(<Fixture store={createChatViewStore()} />);
    await frames();
    resize();
    const node = view.getByTestId("viewport");
    const down = view.getByRole("button", { name: "Down" });
    expect(down).toBeDisabled();
    node.scrollTop = 100;
    fireEvent.scroll(node);
    expect(down).toBeEnabled();
    // It jumps: no scroll event or frame is needed to be there.
    fireEvent.click(down);
    expect(node.scrollTop).toBe(1700);
    expect(down).toBeDisabled();
  });

  it("offers the way down in an idle chat reopened at a saved place", async () => {
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 100, atBottom: false } });
    const view = render(<Fixture store={store} />);
    // The browser's first size report; the restore's scroll event was missed.
    resize();
    expect(view.getByRole("button", { name: "Down" })).toBeEnabled();
  });

  it("opens a page of its own at its question", async () => {
    const store = createChatViewStore();
    const view = render(<Fixture store={store} paged />);
    await frames();
    expect(view.getByTestId("viewport").scrollTop).toBe(0);
  });

  it("restores after the transcript gains its initial layout", async () => {
    height = 0;
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 100, atBottom: false } });
    const view = render(<Fixture store={store} />);
    const node = view.getByTestId("viewport");
    // The browser clamps the early write while native runtime messages mount.
    expect(node.scrollTop).toBe(0);
    height = 2000;
    resize();
    await frames();
    expect(node.scrollTop).toBe(100);
  });

  it("restores when native cached messages arrive after the initialization frame", async () => {
    height = 0;
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 100, atBottom: false } });
    const view = render(<Fixture store={store} ready={false} />);
    await frames();
    expect(view.getByTestId("viewport").scrollTop).toBe(0);
    height = 2000;
    view.rerender(<Fixture store={store} ready />);
    await frames();
    expect(view.getByTestId("viewport").scrollTop).toBe(100);
  });

  it("keeps saved bottom-follow, and follows a live run again only once the reader sends", async () => {
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 1700, atBottom: true } });
    const view = render(<Fixture store={store} />);
    const viewport = view.getByTestId("viewport");
    await frames();
    expect(viewport.scrollTop).toBe(1700);
    height = 2300;
    resize();
    // It glides there.
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(viewport.scrollTop).toBe(2000);
    viewport.scrollTop = 100;
    fireEvent.scroll(viewport);
    height = 2500;
    resize();
    expect(viewport.scrollTop).toBe(100);
    // A run alone does not pull back a reader who scrolled up.
    view.rerender(<Fixture store={store} running />);
    await frames();
    expect(viewport.scrollTop).toBe(100);
    // Sending re-arms following and the chat glides to the bottom.
    view.rerender(<Fixture store={store} running sent />);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(viewport.scrollTop).toBe(2200);
  });

  it("does not jump over the start of a note when a short chat grows", async () => {
    height = 300;
    const view = render(<Fixture store={createChatViewStore()} />);
    await frames();
    const node = view.getByTestId("viewport");
    const message = document.createElement("div");
    message.dataset.role = "assistant";
    const note = document.createElement("div");
    note.className = "aui-working-note";
    note.getBoundingClientRect = () =>
      new DOMRect(0, 170 - node.scrollTop, 390, 600);
    message.append(note);
    node.firstElementChild!.append(message);
    height = 950;
    resize();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(note.getBoundingClientRect().top).toBeCloseTo(56, 0);
  });

  it("restores bottom after cached native messages arrive late", async () => {
    height = 0;
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 1700, atBottom: true } });
    const view = render(<Fixture store={store} ready={false} />);
    await frames();
    height = 2000;
    view.rerender(<Fixture store={store} ready />);
    resize();
    await frames();
    expect(view.getByTestId("viewport").scrollTop).toBe(1700);
  });

  it("waits for a partial transcript to grow enough to restore the reader", async () => {
    height = 300;
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 500, atBottom: false } });
    const view = render(<Fixture store={store} />);
    await frames();
    height = 2000;
    resize();
    await frames();
    expect(view.getByTestId("viewport").scrollTop).toBe(500);
  });

  it.each(["wheel", "keyboard"])(
    "lets %s take over while a partial transcript is restoring",
    async (input) => {
      height = 600;
      const store = createChatViewStore();
      store.patch("a", { scroll: { top: 1000, atBottom: false } });
      const view = render(<Fixture store={store} />);
      const node = view.getByTestId("viewport");
      await frames();
      if (input === "wheel") fireEvent.wheel(node);
      else fireEvent.keyDown(node, { key: "PageUp" });
      node.scrollTop = 100;
      fireEvent.scroll(node);
      height = 2000;
      resize();
      await frames();
      expect(node.scrollTop).toBe(100);
    },
  );

  it("finishes an unreachable offset after layout settles", async () => {
    height = 600;
    const store = createChatViewStore();
    store.patch("a", { scroll: { top: 1000, atBottom: false } });
    const view = render(<Fixture store={store} />);
    await frames();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    const node = view.getByTestId("viewport");
    node.scrollTop = 100;
    fireEvent.scroll(node);
    height = 2000;
    resize();
    expect(node.scrollTop).toBe(100);
  });
});
