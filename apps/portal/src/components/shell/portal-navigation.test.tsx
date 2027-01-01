import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect, useReducer, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  ChatUrl,
  useGoToPage,
  usePortalPage,
  type OpenedChat,
} from "./portal-navigation";
import { mountPortal } from "./portal-test-router";

type Chat = { title: string; status: string };
/** A runtime with one unsent chat, "new", and the saved ones in `chats`. */
const runtime = vi.hoisted(() => ({
  current: "new",
  saved: new Set<string>(),
  chats: new Map<string, unknown>(),
  loading: false,
  failed: false,
  retry: vi.fn(),
  notify: undefined as unknown as ReturnType<typeof vi.fn>,
  select: undefined as unknown as ReturnType<typeof vi.fn>,
  create: undefined as unknown as ReturnType<typeof vi.fn>,
}));
vi.mock("@aomi-labs/react", () => ({
  useAomiRuntime: () => ({
    currentThreadId: runtime.current,
    selectThread: runtime.select,
    createThread: runtime.create,
    threadMetadata: runtime.chats,
    getThreadMetadata: (id: string) => runtime.chats.get(id),
    threadListLoading: false,
    threadListRevalidating: runtime.loading,
    threadListError: runtime.failed,
    refreshAccountData: runtime.retry,
    showNotification: runtime.notify,
    events: [],
    isRemoteThread: (id: string) => runtime.saved.has(id),
  }),
}));

let adopting = false;
let ready = true;
let changed = () => {};
let go: ReturnType<typeof useGoToPage>;
function Frame() {
  const page = usePortalPage();
  const goToPage = useGoToPage();
  const [opened, onOpened] = useState<OpenedChat>();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    go = goToPage;
    changed = rerender;
  }, [goToPage]);
  return (
    <>
      <output>{JSON.stringify(page)}</output>
      <p>{runtime.current}</p>
      <ChatUrl
        adopting={adopting}
        page={page}
        ready={ready}
        opened={opened}
        onOpened={onOpened}
      />
    </>
  );
}
let view: Awaited<ReturnType<typeof mountPortal>>;
const start = async (url: string) => {
  window.history.replaceState({}, "", url);
  view = await mountPortal(Frame);
};
const save = (id: string) => {
  runtime.saved.add(id);
  runtime.chats = new Map(runtime.chats).set(id, {
    title: id,
    status: "regular",
  } satisfies Chat);
};
const url = () => window.location.pathname + window.location.search;
const back = () => act(async () => window.history.back());

beforeEach(() => {
  adopting = false;
  ready = true;
  runtime.current = "new";
  runtime.loading = false;
  runtime.failed = false;
  runtime.saved = new Set();
  runtime.chats = new Map([["new", { title: "", status: "regular" }]]);
  runtime.notify = vi.fn();
  runtime.select = vi.fn((id: string) => {
    runtime.current = id;
    changed();
  });
  runtime.create = vi.fn(async () => {
    if (runtime.saved.has(runtime.current)) {
      runtime.current = "new-2";
      runtime.chats = new Map(runtime.chats).set("new-2", { title: "" });
      changed();
    }
  });
});
it.each([
  ["/", { name: "chat" }],
  ["/portfolio", { name: "portfolio" }],
  ["/rules", { name: "rules" }],
  ["/rules?wallet=w1", { name: "rules", wallet: "w1" }],
  ["/workflows", { name: "workflows" }],
  ["/workflows/runs/r1", { name: "workflows", tab: "runs", id: "r1" }],
])("opens %s on a reload and stays there", async (path, page) => {
  save("a");
  await start(path);
  await view.rerender();
  expect(JSON.parse(screen.getByRole("status").textContent!)).toEqual(page);
  expect(url()).toBe(path);
  expect(runtime.create).not.toHaveBeenCalled();
});

it.each([
  ["/?thread=a&agent=x", "/chat/a?agent=x"],
  ["/?agent=alice%2Fhelper&lock_agent=1", "/agent/alice/helper"],
  ["/?page=portfolio", "/portfolio"],
  ["/?page=portfolio&thread=a", "/chat/a"],
])("sends the old link %s to %s", async (from, to) => {
  save("a");
  await start(from);
  await waitFor(() => expect(url()).toBe(to));
});

it("opens a linked chat once the list has it", async () => {
  runtime.loading = true;
  await start("/chat/a");
  expect(runtime.select).not.toHaveBeenCalled();
  expect(runtime.notify).not.toHaveBeenCalled();
  save("a");
  runtime.loading = false;
  await view.rerender();
  expect(runtime.select).toHaveBeenCalledExactlyOnceWith("a");
  expect(url()).toBe("/chat/a");
});

it("waits for the account before it reads a linked chat", async () => {
  ready = false;
  await start("/chat/a");
  expect(runtime.notify).not.toHaveBeenCalled();
  expect(url()).toBe("/chat/a");
});

it.each(["missing", "archived"])(
  "replaces a %s chat with New chat",
  async (kind) => {
    if (kind === "archived")
      runtime.chats.set("gone", { title: "Old", status: "archived" });
    await start("/chat/gone?agent=x");
    await waitFor(() => expect(url()).toBe("/?agent=x"));
    expect(runtime.notify).toHaveBeenCalledOnce();
    expect(runtime.select).not.toHaveBeenCalled();
  },
);

it("names a new chat in the URL when it is saved, without a history step", async () => {
  await start("/");
  const steps = window.history.length;
  save("new");
  await view.rerender();
  await waitFor(() => expect(url()).toBe("/chat/new"));
  expect(window.history.length).toBe(steps);
  expect(runtime.create).not.toHaveBeenCalled();
  expect(runtime.select).not.toHaveBeenCalled();
});

it("keeps a chat started on an agent's page there", async () => {
  await start("/agent/alice/helper");
  expect(url()).toBe("/agent/alice/helper");
  save("new");
  await view.rerender();
  await waitFor(() => expect(url()).toBe("/agent/alice/helper/new"));
  expect(runtime.create).not.toHaveBeenCalled();
  expect(runtime.notify).not.toHaveBeenCalled();
});

it("does not leave a page when the chat under it is saved", async () => {
  await start("/");
  await act(async () => go({ name: "workflows" }));
  save("new");
  await view.rerender();
  expect(url()).toBe("/workflows");
});

it("walks back through a page, a saved chat and New chat", async () => {
  save("a");
  await start("/?agent=x");
  await act(async () => go({ name: "chat", thread: "a" }));
  await waitFor(() => expect(runtime.current).toBe("a"));
  await act(async () => go({ name: "workflows", tab: "runs", id: "r1" }));
  expect(url()).toBe("/workflows/runs/r1?agent=x");
  expect(runtime.current).toBe("a");
  await back();
  await waitFor(() => expect(url()).toBe("/chat/a?agent=x"));
  expect(runtime.current).toBe("a");
  await back();
  await waitFor(() => expect(runtime.current).toBe("new-2"));
  expect(url()).toBe("/?agent=x");
  expect(runtime.create).toHaveBeenCalledOnce();
});

it("goes back to a listed chat after a later list page failed", async () => {
  save("a");
  save("b");
  await start("/chat/a");
  await act(async () => go({ name: "chat", thread: "b" }));
  await waitFor(() => expect(runtime.current).toBe("b"));
  runtime.failed = true;
  await view.rerender();
  await back();
  await waitFor(() => expect(runtime.current).toBe("a"));
  expect(url()).toBe("/chat/a");
});

it("drops an archived open chat from the URL", async () => {
  save("a");
  await start("/chat/a");
  runtime.chats = new Map([
    ["a", { title: "a", status: "archived" }],
    ["new", { title: "", status: "regular" }],
  ]);
  runtime.current = "new";
  await view.rerender();
  await waitFor(() => expect(url()).toBe("/"));
  expect(runtime.notify).not.toHaveBeenCalled();
});

it.each([true, false])(
  "adopts only after authenticated list confirmation (owned=%s)",
  async (owned) => {
    adopting = true;
    runtime.loading = true;
    save("guest");
    await start("/chat/guest?onboarding=1");
    expect(runtime.select).not.toHaveBeenCalled();
    if (!owned) runtime.saved.clear();
    runtime.loading = false;
    await view.rerender();
    if (owned) expect(runtime.select).toHaveBeenCalledWith("guest");
    else {
      expect(runtime.select).not.toHaveBeenCalled();
      expect(runtime.notify).toHaveBeenCalledOnce();
    }
  },
);

it("retries guest adoption after the authenticated list recovers", async () => {
  adopting = true;
  runtime.failed = true;
  save("guest");
  await start("/chat/guest?onboarding=1");
  expect(runtime.select).not.toHaveBeenCalled();
  expect(runtime.notify).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(runtime.retry).toHaveBeenCalledOnce();
  expect(runtime.select).not.toHaveBeenCalled();
  runtime.failed = false;
  await view.rerender();
  expect(runtime.select).toHaveBeenCalledWith("guest");
});
