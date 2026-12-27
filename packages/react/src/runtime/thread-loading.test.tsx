import { useContext, useEffect } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AomiRuntimeProvider } from "./aomi-runtime";
import { ChatBoundaryContext } from "./assistant-runtime-boundary";
import { useAomiDisplayCache, type DisplayCache } from "../query/display-cache";
import { useAomiRuntime, type AomiRuntimeApi } from "../interface";
import { AomiChatBoundary } from "./assistant-runtime-boundary";
import { useChatView } from "../state/use-chat-view";
import type { ChatViewStore } from "../state/chat-view-store";

describe("opening a saved chat", () => {
  it("shows loading from the first render of the switch, not an empty chat", async () => {
    const renders: { threadId: string; loading: boolean }[] = [];
    let runtime!: AomiRuntimeApi;
    function Capture() {
      runtime = useAomiRuntime();
      const chat = useContext(ChatBoundaryContext)!;
      renders.push({
        threadId: chat.threadId,
        loading: Boolean(chat.adapter.isLoading),
      });
      return null;
    }
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path === "/v1/agent/sessions")
        return Response.json({
          sessions: [{ id: "saved", title: "Saved chat", updatedAt: 2 }],
        });
      // The saved chat's history never arrives in this test.
      if (path.includes("saved")) return new Promise<Response>(() => {});
      return Response.json([]);
    });
    render(
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch, guest: false }}
        accountSessionAvailable
        persistThread={false}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>,
    );
    await waitFor(() =>
      expect(runtime.getThreadMetadata("saved")?.title).toBe("Saved chat"),
    );
    act(() => runtime.selectThread("saved"));
    const opened = renders.filter((entry) => entry.threadId === "saved");
    expect(opened.length).toBeGreaterThan(0);
    expect(opened.every((entry) => entry.loading)).toBe(true);
  });

  it("loads a cached chat before list revalidation and clears the cache on a merge revision", async () => {
    let runtime!: AomiRuntimeApi;
    let display!: DisplayCache;
    function Capture() {
      runtime = useAomiRuntime();
      const cache = useAomiDisplayCache()!;
      display = cache;
      useEffect(() => {
        cache.client.setQueryData(cache.key("threads"), [
          { id: "saved", title: "Cached chat", archived: false, updatedAt: 2 },
        ]);
      }, [cache]);
      return null;
    }
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path.startsWith("/v1/agent/sessions") || path.includes("saved"))
        return new Promise<Response>(() => {});
      return Response.json([]);
    });
    render(
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch, guest: false }}
        account={{ kind: "user", id: "a" }}
        accountSessionAvailable
        persistThread={false}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>,
    );
    await waitFor(() =>
      expect(runtime.getThreadMetadata("saved")?.title).toBe("Cached chat"),
    );
    expect(runtime.threadListLoading).toBe(false);
    expect(runtime.threadListRevalidating).toBe(true);
    act(() => runtime.selectThread("saved"));
    await waitFor(() =>
      expect(
        fetch.mock.calls.some(
          ([input]) =>
            new URL(String(input)).pathname === "/v1/agent/chat/saved",
        ),
      ).toBe(true),
    );
    expect(runtime.threadListRevalidating).toBe(true);
    act(() => runtime.refreshAccountData?.());
    expect(display.client.getQueryData(display.key("threads"))).toBeUndefined();
    expect(runtime.threadListLoading).toBe(true);
  });

  it("shows a load error after one quiet retry, never an empty new chat", async () => {
    let runtime!: AomiRuntimeApi;
    let loading = false;
    function Capture() {
      runtime = useAomiRuntime();
      loading = Boolean(useContext(ChatBoundaryContext)!.adapter.isLoading);
      return null;
    }
    let historyFails = true;
    const historyReads = () =>
      fetch.mock.calls.filter(
        ([input]) => new URL(String(input)).pathname === "/v1/agent/chat/saved",
      ).length;
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path === "/v1/agent/sessions")
        return Response.json({
          sessions: [{ id: "saved", title: "Saved chat", updatedAt: 2 }],
        });
      if (path === "/v1/agent/chat/saved")
        return historyFails
          ? Response.json({ error: { code: "unavailable" } }, { status: 503 })
          : Response.json({
              session_id: "saved",
              events: [],
              cursor: "1",
              has_more: false,
            });
      return Response.json([]);
    });
    render(
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch, guest: false }}
        accountSessionAvailable
        persistThread={false}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>,
    );
    await waitFor(() =>
      expect(runtime.getThreadMetadata("saved")?.title).toBe("Saved chat"),
    );
    act(() => runtime.selectThread("saved"));
    // The first failure retries quietly and keeps showing loading.
    await waitFor(() => expect(historyReads()).toBeGreaterThan(0));
    expect(runtime.threadLoadError).toBeFalsy();
    expect(loading).toBe(true);
    await waitFor(() => expect(runtime.threadLoadError).toBe(true), {
      timeout: 4000,
    });
    const reads = historyReads();
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(loading).toBe(false);
    await expect(runtime.sendMessage("reply")).rejects.toThrow();
    historyFails = false;
    act(() => runtime.retryThreadLoad?.());
    await waitFor(() => expect(runtime.threadLoadError).toBe(false));
    expect(historyReads()).toBe(reads + 1);
    expect(loading).toBe(false);
  });

  it("loads a restored chat beside the list instead of after it", async () => {
    let loading = false;
    function Capture() {
      loading = Boolean(useContext(ChatBoundaryContext)!.adapter.isLoading);
      return null;
    }
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input), window.location.origin).pathname;
      // Neither the list nor the history arrives in this test.
      if (path.startsWith("/v1/agent/")) return new Promise<Response>(() => {});
      return Response.json([]);
    });
    render(
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch, guest: false }}
        accountSessionAvailable
        initialThreadId="restored"
        persistThread={false}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>,
    );
    await waitFor(() =>
      expect(
        fetch.mock.calls.some(
          ([input]) =>
            new URL(String(input)).pathname === "/v1/agent/chat/restored",
        ),
      ).toBe(true),
    );
    expect(loading).toBe(true);
  });
});

it("drops a hidden turn's start time when it ends and before the next send", async () => {
  let runtime!: AomiRuntimeApi;
  let store!: ChatViewStore;
  function Capture() {
    runtime = useAomiRuntime();
    store = useChatView()!.store;
    return null;
  }
  let reply!: (response: Response) => void;
  const fetch = vi.fn(async (_input: unknown, init?: RequestInit) =>
    init?.method === "POST"
      ? new Promise<Response>((resolve) => (reply = resolve))
      : Response.json([]),
  );
  render(
    <AomiRuntimeProvider
      backendUrl="https://backend.example"
      clientOptions={{ fetch, guest: false }}
      initialThreadId="first"
      persistThread={false}
      displayPersistence="none"
    >
      <AomiChatBoundary>
        <Capture />
      </AomiChatBoundary>
    </AomiRuntimeProvider>,
  );
  const send = () => {
    const sent = runtime.sendMessage("hello").catch(() => undefined);
    return waitFor(() => expect(reply).toBeDefined()).then(() => ({ sent }));
  };
  let turn!: { sent: Promise<unknown> };
  await act(async () => void (turn = await send()));
  store.patch("first", { working: { at: 1 } });
  await act(() => runtime.createThread());
  expect(store.get("first")?.working).toEqual({ at: 1 });
  await act(async () => {
    const turnState = { type: "turn_state_changed", state: "complete" };
    const ids = { event_id: "e1", sequence: 1, turn_id: "t1", occurred_at: 1 };
    reply(
      Response.json({
        session_id: "first",
        cursor: "1",
        has_more: false,
        started_turn_id: "t1",
        events: [{ ...turnState, ...ids }],
      }),
    );
    await turn.sent;
  });
  expect(store.get("first")?.working).toBeUndefined();

  // A failed send never reports an end; the next one still starts afresh.
  act(() => runtime.selectThread("first"));
  store.patch("first", { working: { at: 1 } });
  await act(async () => void (await send()));
  expect(store.get("first")?.working).toBeUndefined();
});
