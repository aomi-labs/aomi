import { act, cleanup, renderHook } from "@testing-library/react";
import type { WorkflowRun } from "@aomi-labs/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRun } from "./use-run";

const account = vi.hoisted(() => ({
  getWorkflowRun: vi.fn(),
  streamWorkflowRun: vi.fn(),
  prepareWorkflowRun: vi.fn(),
}));
vi.mock("@aomi-labs/react", () => ({ useAomiRuntime: () => ({ account }) }));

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
  account.getWorkflowRun.mockResolvedValue({ run: pending });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});

it("settles nested calls in invocation order across instruction events", async () => {
  const run = { ...pending, kind: "instructions" as const };
  account.getWorkflowRun.mockResolvedValue({ run });
  account.streamWorkflowRun.mockImplementationOnce(
    async (_id, _signal, step) => {
      step({ ...reading, index: 3, tool_call_id: "code:first:0" });
      step({ ...reading, index: 4, tool_call_id: "code:second:0" });
      step({ ...checked, index: 6, tool_call_id: "code:first:0" });
    },
  );
  const { result } = renderHook(() => useRun("job", run));
  await tick(0);
  expect(result.current.run?.steps).toEqual([
    { ...checked, index: 3, tool_call_id: "code:first:0" },
    { ...reading, index: 4, tool_call_id: "code:second:0" },
  ]);
});

it("follows a launch through replay and replaces temporary activity with the finished receipt", async () => {
  account.getWorkflowRun.mockResolvedValueOnce({ run: null });
  account.streamWorkflowRun
    .mockImplementationOnce(async (_id, _signal, step) => {
      step({ ...reading, index: 1 });
      step(checked);
    })
    .mockImplementationOnce(async (_id, _signal, step) => {
      step(reading);
      step({ ...checked, index: 1 });
    });
  const { result } = renderHook(() => useRun("job", undefined, true));
  await tick(0);
  expect(account.streamWorkflowRun).not.toHaveBeenCalled();
  await tick(300);
  expect(result.current.run?.steps).toEqual([
    checked,
    { ...reading, index: 1 },
  ]);
  await tick(1500);
  expect(account.getWorkflowRun).toHaveBeenLastCalledWith(
    "occurrence",
    expect.any(AbortSignal),
  );
  expect(result.current.run?.steps).toEqual([
    checked,
    { ...checked, index: 1 },
  ]);
  account.getWorkflowRun.mockResolvedValue({ run: complete });
  await tick(1200);
  expect(result.current.live).toBe(false);
  expect(result.current.run).toEqual(complete);
  expect(account.streamWorkflowRun.mock.calls[0]![1].aborted).toBe(true);
  await tick(5000);
  expect(account.streamWorkflowRun).toHaveBeenCalledTimes(2);
});

it("stops a disconnected stream and retries the same occurrence without posting a second run", async () => {
  account.streamWorkflowRun.mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useRun("job"));
  await tick(0);
  account.getWorkflowRun.mockRejectedValue(new Error("offline"));
  await tick(5000);
  expect(result.current.failed).toBe(true);
  expect(account.streamWorkflowRun.mock.calls[0]![1].aborted).toBe(true);
  account.getWorkflowRun.mockResolvedValue({ run: complete });
  act(() => result.current.retry());
  await tick(0);
  expect(account.getWorkflowRun).toHaveBeenLastCalledWith(
    "occurrence",
    expect.any(AbortSignal),
  );
  expect(account.prepareWorkflowRun).not.toHaveBeenCalled();
  expect(result.current.run?.summary).toBe("Done");
});

it("refreshes a waiting run opened elsewhere and never subscribes to a parent chat", async () => {
  const reminder = {
    ...pending,
    source: "schedule",
    status: "review",
  } as const;
  account.getWorkflowRun.mockResolvedValueOnce({ run: reminder });
  const { result } = renderHook(() => useRun(reminder.thread_id, reminder));
  await tick(0);
  expect(account.streamWorkflowRun).not.toHaveBeenCalled();
  account.getWorkflowRun.mockResolvedValue({
    run: { ...reminder, status: "superseded" },
  });
  await tick(15000);
  expect(result.current.run?.status).toBe("superseded");
  const chat = { ...pending, thread_id: "child", source: "chat" } as const;
  account.getWorkflowRun.mockResolvedValue({ run: chat });
  renderHook(() => useRun(chat.thread_id, chat));
  await tick(5000);
  expect(account.streamWorkflowRun).not.toHaveBeenCalled();
});

it("keeps the trace when the wallet request arrives before the final receipt", async () => {
  account.streamWorkflowRun.mockImplementationOnce(
    async (_id, _signal, step) => {
      step(checked);
      step({ ...reading, index: 1 });
    },
  );
  const { result } = renderHook(() => useRun("job"));
  await tick(0);
  const review = {
    ...pending,
    status: "needs_signature",
    transactions: [{ ref: "request" }],
  };
  account.getWorkflowRun.mockResolvedValue({ run: review });
  await tick(1200);
  expect(result.current.live).toBe(false);
  expect(result.current.run?.steps).toEqual([checked]);
  const receipt = { ...review, steps: [checked, { ...checked, index: 1 }] };
  account.getWorkflowRun.mockResolvedValue({ run: receipt });
  await tick(3000);
  expect(result.current.run).toEqual(receipt);
});
