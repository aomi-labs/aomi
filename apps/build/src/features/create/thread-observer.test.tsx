import { act, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  AomiRuntimeProvider,
  useAomiRuntime,
  type AomiRuntimeApi,
} from "@aomi-labs/react";
import { expect, it, vi } from "vitest";
import { builder, CreateThreadObserver } from "./thread-observer";
import { readHistory, saveHistory } from "./thread-history";

it("persists the unchanged first-send UUID and refreshes its drafts with the real runtime", async () => {
  localStorage.clear();
  let runtime!: AomiRuntimeApi;
  const listDrafts = vi.fn(async (_id: string) => []);
  const transport = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      if (
        new URL(String(input), window.location.origin).pathname ===
          "/v1/agent/chat" &&
        init?.method === "POST"
      ) {
        const { sessionId } = JSON.parse(String(init.body));
        return Response.json({
          session_id: sessionId,
          cursor: "1",
          has_more: false,
          started_turn_id: "turn-1",
          events: [
            {
              type: "turn_state_changed",
              state: "complete",
              event_id: "event-1",
              sequence: 1,
              turn_id: "turn-1",
              occurred_at: 1,
            },
          ],
        });
      }
      return Response.json([]);
    },
  );
  function Capture() {
    runtime = useAomiRuntime();
    return null;
  }
  function Host() {
    const [history, setHistory] = useState(() => readHistory("alice"));
    useQuery({
      queryKey: ["drafts", history.active],
      enabled: !!history.active,
      queryFn: () => listDrafts(history.active!),
    });
    return (
      <AomiRuntimeProvider
        backendUrl="https://backend.example"
        clientOptions={{ fetch: transport, guest: false }}
        agentTarget={builder}
        persistThread={false}
        displayPersistence="none"
        threadId={history.active}
      >
        <Capture />
        <CreateThreadObserver
          onMaterialized={(id, title) =>
            setHistory((previous) => saveHistory("alice", previous, id, title))
          }
        />
      </AomiRuntimeProvider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  const first = runtime.currentThreadId;
  expect(readHistory("alice").active).toBeUndefined();
  expect(listDrafts).not.toHaveBeenCalled();
  await act(() => runtime.sendMessage("Make a calculator skill"));
  await waitFor(() => expect(readHistory("alice").active).toBe(first));
  expect(runtime.currentThreadId).toBe(first);
  await waitFor(() => expect(listDrafts).toHaveBeenCalledWith(first));
  const post = transport.mock.calls.find(
    ([url, init]) =>
      String(url).endsWith("/v1/agent/chat") && init?.method === "POST",
  );
  expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
    agent: "aomi/builder",
    sessionId: first,
  });
  expect(readHistory("alice").titles?.[first]).toBeTruthy();
});
