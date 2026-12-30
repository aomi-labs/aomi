import { act, cleanup, renderHook } from "@testing-library/react";
import { AomiWorkflows, type WorkflowRun } from "@aomi-labs/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRun } from "./use-run";

type Step = Record<string, unknown>;
const api = vi.hoisted(() => ({
  get: vi.fn(),
  prepare: vi.fn(),
  /** One connection's steps. The stream then closes. */
  stream: vi.fn<(id: string, signal: AbortSignal) => Step[]>(),
}));
// The SDK's own `follow` over requests the test answers.
const { aomi } = vi.hoisted(() => ({ aomi: {} as { workflows: unknown } }));
aomi.workflows = new AomiWorkflows(async (method, path, options) => {
  const [id, action] = path
    .replace("/v1/account/workflows/runs/", "")
    .split("/");
  const signal = options!.signal!;
  if (action === "activity")
    return new Response(
      api
        .stream(id!, signal)
        .map((step) => `event: step\ndata: ${JSON.stringify(step)}\n\n`)
        .join(""),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  return Response.json(
    method === "POST" ? await api.prepare(id) : await api.get(id, signal),
  );
});
vi.mock("@/account/transport", () => ({ useAomi: () => aomi }));

const pending: WorkflowRun = {
  source: "manual",
  job_id: "job",
  thread_id: "occurrence",
  name: "Check balance",
  status: "processing",
  kind: "script",
  inputs: {},
  steps: [],
  summary: null,
  started_at: 20,
  last_active_at: 20,
};
const reading = { index: 0, label: "Checking", status: "running" };
const checked = { index: 0, label: "Checked", status: "ok" };
const complete = {
  ...pending,
  status: "complete",
  steps: [checked],
  summary: "Done",
} as const;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
beforeEach(() => {
  vi.useFakeTimers();
  api.get.mockResolvedValue({ run: pending });
  api.stream.mockReturnValue([]);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});

it("settles nested calls in invocation order across instruction events", async () => {
  const run = { ...pending, kind: "instructions" as const };
  api.get.mockResolvedValue({ run });
  api.stream.mockReturnValueOnce([
    { ...reading, index: 3, tool_call_id: "code:first:0" },
    { ...reading, index: 4, tool_call_id: "code:second:0" },
    { ...checked, index: 6, tool_call_id: "code:first:0" },
  ]);
  const { result } = renderHook(() => useRun("job", run));
  await tick(0);
  expect(result.current.run?.steps).toEqual([
    { ...checked, index: 3, tool_call_id: "code:first:0" },
    { ...reading, index: 4, tool_call_id: "code:second:0" },
  ]);
});

it("follows a launch through replay and replaces temporary activity with the finished receipt", async () => {
  api.get.mockResolvedValueOnce({ run: null });
  api.stream
    .mockReturnValueOnce([{ ...reading, index: 1 }, checked])
    .mockReturnValueOnce([reading, { ...checked, index: 1 }]);
  const { result } = renderHook(() => useRun("job", undefined, true));
  await tick(0);
  expect(api.stream).not.toHaveBeenCalled();
  await tick(300);
  expect(result.current.run?.steps).toEqual([
    checked,
    { ...reading, index: 1 },
  ]);
  await tick(1500);
  expect(api.get).toHaveBeenLastCalledWith(
    "occurrence",
    expect.any(AbortSignal),
  );
  expect(result.current.run?.steps).toEqual([
    checked,
    { ...checked, index: 1 },
  ]);
  api.get.mockResolvedValue({ run: complete });
  await tick(1200);
  expect(result.current.live).toBe(false);
  expect(result.current.run).toEqual(complete);
  expect(api.stream.mock.calls[0]![1].aborted).toBe(true);
  await tick(5000);
  expect(api.stream).toHaveBeenCalledTimes(2);
});

it("stops a disconnected stream and retries the same occurrence without posting a second run", async () => {
  api.stream.mockImplementation(() => {
    throw new Error("offline");
  });
  const { result } = renderHook(() => useRun("job"));
  await tick(0);
  api.get.mockRejectedValue(new Error("offline"));
  await tick(5000);
  expect(result.current.failed).toBe(true);
  expect(api.stream.mock.calls[0]![1].aborted).toBe(true);
  api.get.mockResolvedValue({ run: complete });
  act(() => result.current.retry());
  await tick(0);
  expect(api.get).toHaveBeenLastCalledWith(
    "occurrence",
    expect.any(AbortSignal),
  );
  expect(api.prepare).not.toHaveBeenCalled();
  expect(result.current.run?.summary).toBe("Done");
});

it("refreshes a waiting run opened elsewhere and never subscribes to a parent chat", async () => {
  const reminder = {
    ...pending,
    source: "schedule",
    status: "review",
  } as const;
  api.get.mockResolvedValueOnce({ run: reminder });
  const { result } = renderHook(() => useRun(reminder.thread_id, reminder));
  await tick(0);
  expect(api.stream).not.toHaveBeenCalled();
  api.get.mockResolvedValue({
    run: { ...reminder, status: "superseded" },
  });
  await tick(15000);
  expect(result.current.run?.status).toBe("superseded");
  const chat = { ...pending, thread_id: "child", source: "chat" } as const;
  api.get.mockResolvedValue({ run: chat });
  renderHook(() => useRun(chat.thread_id, chat));
  await tick(5000);
  expect(api.stream).not.toHaveBeenCalled();
});

it("keeps the trace when the wallet request arrives before the final receipt", async () => {
  api.stream.mockReturnValueOnce([checked, { ...reading, index: 1 }]);
  const { result } = renderHook(() => useRun("job"));
  await tick(0);
  const review = {
    ...pending,
    status: "needs_signature",
    transactions: [{ ref: "request" }],
  };
  api.get.mockResolvedValue({ run: review });
  await tick(1200);
  expect(result.current.live).toBe(false);
  expect(result.current.run?.steps).toEqual([checked]);
  const receipt = { ...review, steps: [checked, { ...checked, index: 1 }] };
  api.get.mockResolvedValue({ run: receipt });
  await tick(3000);
  expect(result.current.run).toEqual(receipt);
});
