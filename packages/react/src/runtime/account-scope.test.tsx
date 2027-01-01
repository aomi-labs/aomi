import { useEffect } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ComposerPrimitive } from "@assistant-ui/react";
import { describe, it, expect, vi } from "vitest";
import { AomiRuntimeProvider } from "./aomi-runtime";
import { AomiChatBoundary } from "./assistant-runtime-boundary";
import { useAomiRuntime } from "../interface";
import {
  useThreadContext,
  type ThreadContext,
} from "../contexts/thread-context";
import { useAomiDisplayCache } from "../query/display-cache";
import type { Aomi, GetAccountBearer } from "@aomi-labs/client";
import { FakeAgentBackend } from "../../../../tests/e2e/fake-backend/backend";
import type { AomiRuntimeApi } from "../interface";
import { useChatView } from "../state/use-chat-view";
import type { ChatViewStore } from "../state/chat-view-store";

describe("account changes without remounting the shell", () => {
  it("keeps its client and skips the session check once the host confirms a cookie session", async () => {
    let aomi!: Aomi;
    function Capture() {
      aomi = useAomiDisplayCache()!.aomi;
      return null;
    }
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path.endsWith("models")) return Response.json(["model"]);
      if (path.endsWith("sessions")) return Response.json({ sessions: [] });
      if (path.endsWith("model-keys")) return Response.json({ keys: [] });
      return Response.json([]);
    });
    const options = { fetch };
    const frame = (confirmed: boolean) => (
      <AomiRuntimeProvider
        backendUrl={window.location.origin}
        clientOptions={options}
        accountSessionAvailable={confirmed}
      >
        <Capture />
      </AomiRuntimeProvider>
    );
    const view = render(frame(false));
    const original = aomi;
    view.rerender(frame(true));
    expect(aomi).toBe(original);
    await act(() => aomi.raw.prepareGuestSession());
    expect(
      fetch.mock.calls.some(([input]) => String(input).includes("/api/auth/")),
    ).toBe(false);
  });
  it("scopes guest chats, prepared cookies and payment notices to their owner", async () => {
    let runtime!: AomiRuntimeApi;
    let sdk!: Aomi;
    function Capture() {
      runtime = useAomiRuntime();
      sdk = useAomiDisplayCache()!.aomi;
      return null;
    }
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const path = new URL(String(url), window.location.origin).pathname;
      if (path.endsWith("sessions")) return Response.json({ sessions: [] });
      if (path.endsWith("get-session"))
        return Response.json({
          session: { id: "fresh" },
          user: { id: "guest-c", isAnonymous: true },
        });
      return Response.json([]);
    });
    const options = { fetch };
    const frame = (id: string | null) => (
      <AomiRuntimeProvider
        backendUrl={window.location.origin}
        clientOptions={options}
        accountSessionAvailable={!!id}
        account={id ? { kind: "guest", id } : null}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>
    );
    const view = render(frame("a"));
    const old = runtime.currentThreadId;
    act(() => {
      runtime.showNotification({
        kind: "payment_required",
        type: "error",
        title: "guest",
        guestAllowanceExhausted: true,
      });
    });
    view.rerender(frame("a"));
    expect(runtime.currentThreadId).toBe(old);
    expect(runtime.notifications).toHaveLength(1);
    view.rerender(frame("b"));
    expect(runtime.currentThreadId).not.toBe(old);
    expect(runtime.notifications).toHaveLength(0);
    await act(() => sdk.raw.prepareGuestSession());
    expect(
      fetch.mock.calls.some(([url]) => String(url).includes("get-session")),
    ).toBe(false);
    view.rerender(frame(null));
    await act(() => sdk.raw.prepareGuestSession());
    expect(sdk.raw.guestIdentity()).toBe("guest-c");
    expect(
      fetch.mock.calls.some(([url]) => String(url).includes("get-session")),
    ).toBe(true);
  });

  it("keeps an unsent draft through sign-in, then clears a previous user's views", async () => {
    const mounts = vi.fn();
    let store!: ChatViewStore;
    let threadId = "";
    function Shell() {
      useEffect(() => {
        mounts();
      }, []);
      const runtime = useAomiRuntime();
      threadId = runtime.currentThreadId;
      return <span>Shell</span>;
    }
    function Draft() {
      store = useChatView()!.store;
      return (
        <ComposerPrimitive.Root>
          <ComposerPrimitive.Input aria-label="Scoped draft" />
        </ComposerPrimitive.Root>
      );
    }
    const fetch = vi.fn(async (input: string | URL | Request) =>
      Response.json(String(input).endsWith("models") ? ["model"] : []),
    );
    const options = { fetch };
    const frame = (accountId?: string, backendUrl = "https://one.example") => (
      <AomiRuntimeProvider
        backendUrl={backendUrl}
        initialThreadId="original"
        clientOptions={options}
        account={accountId ? { kind: "user", id: accountId } : null}
        displayPersistence="none"
      >
        <Shell />
        <AomiChatBoundary>
          <Draft />
        </AomiChatBoundary>
      </AomiRuntimeProvider>
    );
    const view = render(frame());
    fireEvent.change(screen.getByLabelText("Scoped draft"), {
      target: { value: "draft before sign-in" },
    });
    view.rerender(frame("a"));
    expect(screen.getByLabelText("Scoped draft")).toHaveValue(
      "draft before sign-in",
    );
    expect(threadId).toBe("original");
    store.patch("original", { flags: { expanded: true } });
    view.rerender(frame("b"));
    await waitFor(() =>
      expect(screen.getByLabelText("Scoped draft")).toHaveValue(""),
    );
    expect(threadId).not.toBe("original");
    expect(store.get("original")).toBeUndefined();
    expect(mounts).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByLabelText("Scoped draft"), {
      target: { value: "account b draft" },
    });
    const beforeBackendSwitch = threadId;
    view.rerender(frame("b", "https://two.example"));
    await waitFor(() =>
      expect(screen.getByLabelText("Scoped draft")).toHaveValue(""),
    );
    expect(store.get(beforeBackendSwitch)).toBeUndefined();
    expect(mounts).toHaveBeenCalledOnce();
  });
  it("keeps the chat and draft while a wallet adapter restores the same account", async () => {
    let threadId = "";
    function Shell() {
      threadId = useAomiRuntime().currentThreadId;
      return null;
    }
    function Draft() {
      return (
        <ComposerPrimitive.Root>
          <ComposerPrimitive.Input aria-label="Restoring draft" />
        </ComposerPrimitive.Root>
      );
    }
    const options = {
      fetch: vi.fn(async () => Response.json([])),
    };
    const frame = (
      account: { kind: "user"; id: string } | null | undefined,
    ) => (
      <AomiRuntimeProvider
        backendUrl="https://one.example"
        initialThreadId="original"
        clientOptions={options}
        account={account}
        accountSessionAvailable={Boolean(account)}
        displayPersistence="none"
      >
        <Shell />
        <AomiChatBoundary>
          <Draft />
        </AomiChatBoundary>
      </AomiRuntimeProvider>
    );
    const owner = { kind: "user", id: "a" } as const;
    const view = render(frame(owner));
    await waitFor(() => expect(options.fetch).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Restoring draft"), {
      target: { value: "draft before Privy" },
    });
    view.rerender(frame(undefined));
    expect(threadId).toBe("original");
    expect(screen.getByLabelText("Restoring draft")).toHaveValue(
      "draft before Privy",
    );
    view.rerender(frame(owner));
    expect(threadId).toBe("original");
    expect(screen.getByLabelText("Restoring draft")).toHaveValue(
      "draft before Privy",
    );
    view.rerender(frame(undefined));
    view.rerender(frame({ kind: "user", id: "b" }));
    expect(threadId).not.toBe("original");
    expect(screen.getByLabelText("Restoring draft")).toHaveValue("");
    view.rerender(frame(null));
    expect(screen.getByLabelText("Restoring draft")).toHaveValue("");
  });
  it.each([false, true])(
    "sends with the signed-in credential after sign-in (guest chat started=%s), keeping draft and shell",
    async (started) => {
      const mounts = vi.fn();
      let runtime!: AomiRuntimeApi;
      const chats: { sessionId: string; authorization: string | null }[] = [];
      let guestReply!: (response: Response) => void;
      function Shell() {
        runtime = useAomiRuntime();
        useEffect(() => {
          mounts();
        }, []);
        return <span>Shell</span>;
      }
      const completed = (sessionId: string) =>
        Response.json({
          session_id: sessionId,
          cursor: "2",
          events: [
            {
              type: "message",
              sender: "agent",
              content: "signed reply",
              message_key: "answer",
              event_id: "event1",
              sequence: 1,
              turn_id: "turn1",
              occurred_at: 1,
            },
            {
              type: "turn_state_changed",
              state: "complete",
              event_id: "event2",
              sequence: 2,
              turn_id: "turn1",
              occurred_at: 1,
            },
          ],
          has_more: false,
          started_turn_id: "turn1",
        });
      const fetch = vi.fn(
        async (input: string | URL | Request, init?: RequestInit) => {
          const path = new URL(String(input), window.location.origin).pathname;
          if (path === "/v1/agent/chat" && init?.method === "POST") {
            const body = JSON.parse(String(init.body)) as { sessionId: string };
            const authorization = new Headers(init.headers).get(
              "authorization",
            );
            chats.push({ sessionId: body.sessionId, authorization });
            if (!authorization) {
              return new Promise<Response>((resolve) => {
                guestReply = resolve;
              });
            }
            return completed(body.sessionId);
          }
          if (path.endsWith("sessions")) return Response.json({ sessions: [] });
          if (path.endsWith("model-keys")) return Response.json({ keys: [] });
          if (path.endsWith("models")) return Response.json(["model"]);
          return Response.json([]);
        },
      );
      const bearer = Object.assign(async () => "signed-wst", {
        required: true,
      }) as GetAccountBearer;
      const guestOptions = { fetch, guest: false as const };
      const signedOptions = { fetch, getAccountBearer: bearer };
      const frame = (signed = false) => (
        <AomiRuntimeProvider
          backendUrl="https://backend.example"
          persistThread={false}
          clientOptions={signed ? signedOptions : guestOptions}
          accountSessionAvailable={signed}
          account={signed ? { kind: "user", id: "signed-account" } : null}
          displayPersistence="none"
        >
          <Shell />
          <AomiChatBoundary>
            <ComposerPrimitive.Root>
              <ComposerPrimitive.Input aria-label="Sign-in draft" />
            </ComposerPrimitive.Root>
          </AomiChatBoundary>
        </AomiRuntimeProvider>
      );
      const view = render(frame());
      const initialThread = runtime.currentThreadId;
      let oldSend: Promise<void> | undefined;
      if (started) {
        act(() => {
          oldSend = runtime
            .sendMessage("old guest request")
            .catch(() => undefined);
        });
        await waitFor(() => expect(chats).toHaveLength(1));
      }
      fireEvent.change(screen.getByLabelText("Sign-in draft"), {
        target: { value: "unsent draft" },
      });
      view.rerender(frame(true));
      await waitFor(() =>
        expect(screen.getByLabelText("Sign-in draft")).toHaveValue(
          "unsent draft",
        ),
      );
      const nextThread = runtime.currentThreadId;
      expect(nextThread === initialThread).toBe(!started);
      expect(mounts).toHaveBeenCalledOnce();
      if (started) {
        await act(async () => {
          guestReply(completed(initialThread));
          await oldSend;
        });
        expect(runtime.events).toHaveLength(0);
      }
      await act(() => runtime.sendMessage("signed prompt"));
      expect(chats.at(-1)).toEqual({
        sessionId: nextThread,
        authorization: "Bearer signed-wst",
      });
      expect(
        runtime.events.some(
          (event) =>
            event.type === "message" && event.content === "signed reply",
        ),
      ).toBe(true);
      expect(mounts).toHaveBeenCalledOnce();
    },
  );
  it("selects a chat added after the select callback was created", async () => {
    let runtime!: AomiRuntimeApi;
    let threads!: ThreadContext;
    function Capture() {
      const currentRuntime = useAomiRuntime();
      const currentThreads = useThreadContext();
      useEffect(() => {
        runtime = currentRuntime;
        threads = currentThreads;
      }, [currentRuntime, currentThreads]);
      return null;
    }
    const fetch = vi.fn(async () => Response.json([]));
    render(
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch, guest: false }}
        persistThread={false}
      >
        <Capture />
      </AomiRuntimeProvider>,
    );
    const select = runtime.selectThread;
    await act(() =>
      threads.setThreadMetadata((previous) =>
        new Map(previous).set("published", {
          title: "Published",
          status: "regular",
          control: {
            model: null,
            agent: null,
            agentId: null,
            controlDirty: false,
          },
        }),
      ),
    );
    act(() => select("published"));
    expect(runtime.currentThreadId).toBe("published");
    expect(threads.getThreadMetadata("published")?.title).toBe("Published");
  });
  it("keeps a running cookie turn when the account resolves after the send", async () => {
    let runtime!: AomiRuntimeApi;
    let acknowledge!: (response: Response) => void;
    const paths: string[] = [];
    const fetch = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const path = new URL(String(input), window.location.origin).pathname;
        paths.push(path);
        if (path === "/api/auth/get-session") {
          expect(init?.credentials).toBe("include");
          return Response.json({
            session: { id: "cookie-session" },
            user: { id: "signed-account" },
          });
        }
        if (path === "/v1/agent/chat" && init?.method === "POST")
          return new Promise<Response>((resolve) => {
            acknowledge = resolve;
          });
        if (path.endsWith("sessions")) return Response.json({ sessions: [] });
        if (path.endsWith("model-keys")) return Response.json({ keys: [] });
        return Response.json([]);
      },
    );
    const options = { fetch };
    function Capture() {
      runtime = useAomiRuntime();
      return null;
    }
    const frame = (resolved = false) => (
      <AomiRuntimeProvider
        backendUrl={window.location.origin}
        persistThread={false}
        clientOptions={resolved ? { ...options } : options}
        accountSessionAvailable={resolved}
        account={resolved ? { kind: "user", id: "signed-account" } : null}
        displayPersistence="none"
      >
        <Capture />
      </AomiRuntimeProvider>
    );
    const view = render(frame());
    const initialThread = runtime.currentThreadId;
    let sent!: Promise<void>;
    act(() => {
      sent = runtime.sendMessage("signed cookie prompt");
    });
    await waitFor(() => expect(paths).toContain("/v1/agent/chat"));
    view.rerender(frame(true));
    expect(runtime.currentThreadId).toBe(initialThread);
    await act(async () => {
      acknowledge(
        Response.json({
          session_id: initialThread,
          cursor: "2",
          has_more: false,
          started_turn_id: "turn1",
          events: [
            {
              type: "message",
              sender: "agent",
              content: "existing signed reply",
              message_key: "answer",
              event_id: "event1",
              sequence: 1,
              turn_id: "turn1",
              occurred_at: 1,
            },
            {
              type: "turn_state_changed",
              state: "complete",
              event_id: "event2",
              sequence: 2,
              turn_id: "turn1",
              occurred_at: 1,
            },
          ],
        }),
      );
      await sent;
    });
    expect(
      runtime.events.some(
        (event) =>
          event.type === "message" && event.content === "existing signed reply",
      ),
    ).toBe(true);
    expect(paths.filter((path) => path === "/v1/agent/chat")).toHaveLength(1);
    expect(paths.some((path) => path === "/api/auth/guest")).toBe(false);
  });
  it.each([
    ["guest-a", true],
    ["account-b", true],
    ["account-b", false],
  ] as const)(
    "requires authenticated confirmation for %s (guest already read=%s)",
    async (signedInUser, confirmed) => {
      let runtime!: AomiRuntimeApi;
      let threadContext!: ThreadContext;
      let store!: ChatViewStore;
      let acknowledge!: (response: Response) => void;
      const mounts = vi.fn();
      const requests: { sessionId: string; subject: string }[] = [];
      let cookieSubject = "guest-a";
      const reply = (sessionId: string, content: string) =>
        Response.json({
          session_id: sessionId,
          cursor: "2",
          has_more: false,
          started_turn_id: "turn1",
          events: [
            {
              type: "message",
              sender: "agent",
              content,
              message_key: "answer",
              event_id: "event1",
              sequence: 1,
              turn_id: "turn1",
              occurred_at: 1,
            },
            {
              type: "turn_state_changed",
              state: "complete",
              event_id: "event2",
              sequence: 2,
              turn_id: "turn1",
              occurred_at: 1,
            },
          ],
        });
      const fetch = vi.fn(
        async (input: string | URL | Request, init?: RequestInit) => {
          const path = new URL(String(input), window.location.origin).pathname;
          if (path === "/api/auth/get-session")
            return Response.json({
              session: { id: "anonymous-cookie" },
              user: { id: cookieSubject, isAnonymous: true },
            });
          if (path === "/v1/agent/chat" && init?.method === "POST") {
            const { sessionId } = JSON.parse(String(init.body)) as {
              sessionId: string;
            };
            expect(new Headers(init.headers).has("authorization")).toBe(false);
            requests.push({ sessionId, subject: cookieSubject });
            if (requests.length === 1)
              return new Promise<Response>((resolve) => {
                acknowledge = resolve;
              });
            return reply(sessionId, "signed-in reply");
          }
          if (path.endsWith("sessions")) return Response.json({ sessions: [] });
          if (path.endsWith("model-keys")) return Response.json({ keys: [] });
          return Response.json([]);
        },
      );
      const options = { fetch };
      function Capture() {
        const currentRuntime = useAomiRuntime();
        const currentThreads = useThreadContext();
        useEffect(() => {
          runtime = currentRuntime;
          threadContext = currentThreads;
        }, [currentRuntime, currentThreads]);
        useEffect(() => {
          mounts();
        }, []);
        return null;
      }
      function Composer() {
        const view = useChatView()!;
        useEffect(() => {
          store = view.store;
        }, [view.store]);
        return (
          <ComposerPrimitive.Root>
            <ComposerPrimitive.Input aria-label="Cookie transition draft" />
          </ComposerPrimitive.Root>
        );
      }
      const frame = (signed = false) => (
        <AomiRuntimeProvider
          backendUrl={window.location.origin}
          persistThread={false}
          clientOptions={signed && !confirmed ? { ...options } : options}
          accountSessionAvailable={signed || confirmed}
          account={
            signed
              ? { kind: "user", id: signedInUser }
              : confirmed
                ? { kind: "guest", id: "guest-a" }
                : null
          }
          displayPersistence="none"
        >
          <Capture />
          <AomiChatBoundary>
            <Composer />
          </AomiChatBoundary>
        </AomiRuntimeProvider>
      );
      const view = render(frame());
      const previousThread = runtime.currentThreadId;
      let pending!: Promise<void>;
      act(() => {
        pending = runtime
          .sendMessage("anonymous request")
          .catch(() => undefined);
      });
      await waitFor(() => expect(requests).toHaveLength(1));
      store.patch(previousThread, { flags: { expanded: true } });
      fireEvent.change(screen.getByLabelText("Cookie transition draft"), {
        target: { value: "keep this unsent draft" },
      });
      act(() => {
        runtime.showNotification({
          kind: "payment_required",
          guestAllowanceExhausted: true,
          title: "Guest quota",
          type: "error",
        });
      });
      cookieSubject = signedInUser;
      view.rerender(frame(true));
      expect(runtime.notifications).toHaveLength(0);
      expect(runtime.currentThreadId).not.toBe(previousThread);
      await waitFor(() =>
        expect(screen.getByLabelText("Cookie transition draft")).toHaveValue(
          "keep this unsent draft",
        ),
      );
      expect(mounts).toHaveBeenCalledOnce();
      expect(store.get(previousThread)).toBeUndefined();
      await act(async () => {
        acknowledge(
          confirmed
            ? reply(previousThread, "old anonymous reply")
            : Response.json(
                { code: "guest_allowance_exhausted" },
                { status: 402 },
              ),
        );
        await pending;
      });
      expect(runtime.notifications).toHaveLength(0);
      expect(
        runtime.events.some(
          (event) =>
            event.type === "message" && event.content === "old anonymous reply",
        ),
      ).toBe(false);
      expect(requests).toHaveLength(1);
      expect(store.get(previousThread)).toBeUndefined();
      expect(threadContext.getThreadMetadata(previousThread)).toBeUndefined();
      await act(() => runtime.sendMessage("signed-in request"));
      expect(requests.at(-1)).toEqual({
        sessionId: runtime.currentThreadId,
        subject: signedInUser,
      });
      expect(requests.at(-1)!.sessionId).not.toBe(requests[0].sessionId);
      expect(mounts).toHaveBeenCalledOnce();
    },
  );
  it("still saves the draft of an empty chat after a guest signs in from it", async () => {
    let runtime!: AomiRuntimeApi;
    let threads!: ThreadContext;
    function Shell() {
      runtime = useAomiRuntime();
      threads = useThreadContext();
      return null;
    }
    const fetch = vi.fn(async (input: string | URL | Request) =>
      Response.json(String(input).endsWith("models") ? ["model"] : []),
    );
    const bearer = Object.assign(async () => "signed-wst", {
      required: true,
    }) as GetAccountBearer;
    const guestOptions = { fetch, guest: false as const };
    const signedOptions = { fetch, getAccountBearer: bearer };
    const frame = (signed: boolean) => (
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        persistThread={false}
        clientOptions={signed ? signedOptions : guestOptions}
        account={signed ? { kind: "user", id: "user" } : null}
        displayPersistence="none"
      >
        <Shell />
        <AomiChatBoundary>
          <ComposerPrimitive.Root>
            <ComposerPrimitive.Input aria-label="Draft" />
          </ComposerPrimitive.Root>
        </AomiChatBoundary>
      </AomiRuntimeProvider>
    );
    const view = render(frame(false));
    const chat = runtime.currentThreadId;
    view.rerender(frame(true));
    expect(runtime.currentThreadId).toBe(chat);
    fireEvent.change(screen.getByLabelText("Draft"), {
      target: { value: "typed after sign-in" },
    });
    act(() => threads.setCurrentThreadId("other"));
    expect(screen.getByLabelText("Draft")).toHaveValue("");
    act(() => threads.setCurrentThreadId(chat));
    await waitFor(() =>
      expect(screen.getByLabelText("Draft")).toHaveValue("typed after sign-in"),
    );
  });
  describe("a question left open in the chat", () => {
    const guest = { kind: "guest", id: "guest-a" } as const;
    const user = { kind: "user", id: "account-b" } as const;

    async function openChat(owner: typeof guest | typeof user) {
      let runtime!: AomiRuntimeApi;
      function Capture() {
        runtime = useAomiRuntime();
        return null;
      }
      const backend = new FakeAgentBackend();
      const fetch = async (
        input: string | URL | Request,
        init?: RequestInit,
      ) => {
        const url = new URL(String(input), window.location.origin);
        if (!url.pathname.startsWith("/v1/agent/")) return Response.json([]);
        const result = await backend.handle({
          method: init?.method ?? "GET",
          url,
          headers: Object.fromEntries(new Headers(init?.headers)),
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (result.kind === "json")
          return Response.json(result.body, { status: result.status });
        const encoder = new TextEncoder();
        return new Response(
          new ReadableStream({
            start(controller) {
              const detach = backend.openStream(
                result.sessionId,
                result.cursor,
                (chunk) => controller.enqueue(encoder.encode(chunk)),
              );
              init?.signal?.addEventListener("abort", () => {
                detach();
                controller.error(init.signal!.reason);
              });
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      };
      const options = { fetch };
      const frame = (account: typeof guest | typeof user | undefined) => (
        <AomiRuntimeProvider
          backendUrl={window.location.origin}
          persistThread={false}
          clientOptions={options}
          accountSessionAvailable={Boolean(account)}
          account={account}
          displayPersistence="none"
        >
          <Capture />
        </AomiRuntimeProvider>
      );
      const view = render(frame(owner));
      const thread = runtime.currentThreadId;
      await act(() => runtime.sendMessage("[wallets] Dip or drop?"));
      const ask = async () => {
        act(() => {
          backend.appendTurnEvents(thread, [
            {
              type: "action",
              id: `view-${backend.starts().length}`,
              revision: 1,
              state: "pending",
              request: {
                type: "user_input",
                kind: "options",
                call_id: "view",
                prompt: "Which way?",
                options: [{ id: "dip", label: "A dip" }],
              },
            },
            { type: "turn_state_changed", state: "awaiting_action" },
          ]);
        });
        await waitFor(() => expect(runtime.pendingActions).toHaveLength(1));
      };
      const show = (account?: typeof guest | typeof user) =>
        view.rerender(frame(account));
      return {
        ask,
        show,
        runtime: () => runtime,
        starts: () => backend.starts(),
        interrupts: () => backend.requestsSince(0, "chat.interrupt"),
        /** The host opens the guest's chat again for the account. */
        signIn: async () => {
          show(user);
          await waitFor(() =>
            expect(runtime.isRemoteThread?.(thread)).toBe(true),
          );
          act(() => runtime.selectThread(thread));
          await waitFor(() => expect(runtime.turnId).toBe("turn-1"));
          await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
        },
      };
    }

    it("closes once the guest who was asked has signed in", async () => {
      const chat = await openChat(guest);
      await chat.ask();
      await chat.signIn();
      expect(chat.interrupts()).toHaveLength(1);
      expect(chat.runtime().pendingActions).toHaveLength(0);
      expect(chat.runtime().turnState).toBe("interrupted");
      expect(chat.starts()).toHaveLength(1);

      // The account's next question in that chat is its own.
      await act(() => chat.runtime().sendMessage("[wallets] And now?"));
      await chat.ask();
      chat.show();
      chat.show(user);
      await act(() => chat.runtime().refreshThread!());
      expect(chat.runtime().pendingActions).toHaveLength(1);
      expect(chat.interrupts()).toHaveLength(1);
    });

    it.each([
      ["a guest's, after a cancelled sign-in", guest],
      ["an account's own", user],
    ] as const)("stays when it is %s", async (_, owner) => {
      const chat = await openChat(owner);
      await chat.ask();
      // The wallet adapter checks the session again and finds the same owner.
      chat.show();
      chat.show(owner);
      await act(() => chat.runtime().refreshThread!());
      expect(chat.runtime().pendingActions).toHaveLength(1);
      expect(chat.runtime().turnState).toBe("awaiting_action");
      expect(chat.interrupts()).toHaveLength(0);
    });

    it("leaves a turn that is still working to finish after sign-in", async () => {
      const chat = await openChat(guest);
      await chat.signIn();
      expect(chat.runtime().turnState).toBe("processing");
      expect(chat.interrupts()).toHaveLength(0);
    });
  });
});
