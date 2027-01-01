import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowRun } from "../account/scheduled";
import { Aomi } from "./aomi";
import { runActive, runNeedsDecision } from "./workflows";

const sdk = (fetch: unknown) =>
  new Aomi({
    baseUrl: "https://aomi.chat",
    fetch: fetch as typeof globalThis.fetch,
    getAccountBearer: async () => "session",
  }).workflows;

it("calls every workflow and schedule route with the account's session", async () => {
  const body = { scheduled_threads: ["s"], runs: ["r"], run: null, id: "job" };
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json(body),
  );
  const workflows = sdk(fetch);
  const draft = {
    name: "Brief",
    description: "Daily summary",
    files: [{ path: "main.md", text: "Check my holdings" }],
    runs: [
      {
        name: "main",
        file: "main.md",
        about: "",
        inputs: [],
        packages: [],
        can_trade: false,
      },
    ],
  };
  const binding = { version: 2, run: "main", inputs: {} };
  const watch = {
    ...binding,
    condition: { program: "return true", summary: "Always", recurring: true },
    request_id: "retry-safe",
  };
  const edit = {
    ...binding,
    trigger_at: 2_000_000_000,
    schedule_id: "job",
    schedule_version: 4,
  };
  await workflows.list();
  await workflows.list({ workflowId: "wf/1" });
  await workflows.save(draft);
  await workflows.remove("wf/1", 3);
  await workflows.balance("w_1", "eip155:8453/native");
  await workflows.run("wf/1", binding);
  expect(await workflows.runs.get("run/1")).toBeNull();
  await workflows.runs.prepare("run/1");
  await workflows.schedules.create("wf/1", watch);
  const saved = { id: "job", schedule_version: 5 };
  fetch.mockResolvedValueOnce(Response.json(saved));
  expect(await workflows.schedules.create("wf/1", edit)).toEqual(saved);
  expect(await workflows.schedules.list()).toEqual(["s"]);
  await workflows.schedules.get("job/1");
  expect(await workflows.schedules.runs("job/1")).toEqual(["r"]);
  expect(await workflows.schedules.pause("job/1")).toBeUndefined();
  expect(await workflows.schedules.resume("job/1")).toBeUndefined();
  await workflows.schedules.renew("job/1", "run/1?#");
  await workflows.schedules.dismiss("job/1", "run/1?#");
  await workflows.schedules.remove("job/1");
  expect(
    fetch.mock.calls.map(([url, init]) => {
      const headers = new Headers(init.headers);
      expect(headers.get("Authorization")).toBe("Bearer session");
      expect(headers.get("X-Aomi-CSRF")).toBe(
        init.method === "GET" ? null : "1",
      );
      return [
        init.method,
        url.replace("https://aomi.chat/v1/account/", ""),
        ...(init.body ? [JSON.parse(String(init.body))] : []),
      ];
    }),
  ).toEqual([
    ["GET", "workflows"],
    ["GET", "workflows?workflow_id=wf%2F1"],
    ["POST", "workflows", draft],
    ["DELETE", "workflows/wf%2F1?version=3"],
    ["GET", "workflows/balance?wallet=w_1&asset=eip155%3A8453%2Fnative"],
    ["POST", "workflows/wf%2F1/run", binding],
    ["GET", "workflows/runs/run%2F1"],
    ["POST", "workflows/runs/run%2F1/prepare"],
    ["POST", "workflows/wf%2F1/schedule", watch],
    ["POST", "workflows/wf%2F1/schedule", edit],
    ["GET", "schedules"],
    ["GET", "schedules/job%2F1"],
    ["GET", "schedules/job%2F1/runs"],
    ["POST", "schedules/job%2F1/pause", { paused: true }],
    ["POST", "schedules/job%2F1/pause", { paused: false }],
    ["POST", "schedules/job%2F1/requests/run%2F1%3F%23/renew"],
    ["POST", "schedules/job%2F1/requests/run%2F1%3F%23/dismiss"],
    ["DELETE", "schedules/job%2F1"],
  ]);
});

it.each(["renew", "dismiss"] as const)(
  "never sends %s without a valid run segment",
  async (action) => {
    const fetch = vi.fn();
    const schedules = sdk(fetch).schedules;
    for (const runId of [undefined, "", " ", ".", ".."]) {
      await expect(schedules[action]("job", runId!)).rejects.toThrow(TypeError);
    }
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("tells moving runs from runs that wait for a signature", () => {
  const is = (test: typeof runActive) =>
    (
      [
        "processing",
        "pending",
        "confirming",
        "needs_signature",
        "awaiting_approval",
        "review",
        "complete",
      ] as const
    ).filter((status) => test({ status }));
  expect(is(runActive)).toEqual(["processing", "pending", "confirming"]);
  expect(is(runNeedsDecision)).toEqual([
    "needs_signature",
    "awaiting_approval",
  ]);
});

describe("follow", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const pending = {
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
  } as WorkflowRun;
  const reading = { index: 0, label: "Checking", status: "running" };
  const checked = { index: 0, label: "Checked", status: "ok" };
  const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  /** Receipts repeat the last one queued. Streams stay open unless `close`d. */
  const api = (...queue: (Partial<WorkflowRun> | null | Error)[]) => {
    const streams: {
      send(...steps: object[]): void;
      close(): void;
      cancelled: boolean;
    }[] = [];
    const reads: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      if (!url.endsWith("/activity")) {
        reads.push(url.split("/").at(-1)!);
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next instanceof Error) throw next;
        return Response.json({ run: next && { ...pending, ...next } });
      }
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = {
        cancelled: false,
        send: (...steps: object[]) =>
          steps.forEach((step) =>
            controller.enqueue(
              new TextEncoder().encode(
                `event: step\ndata: ${JSON.stringify(step)}\n\n`,
              ),
            ),
          ),
        close: () => controller.close(),
      };
      streams.push(stream);
      return new Response(
        new ReadableStream<Uint8Array>({
          start: (c) => void (controller = c),
          cancel: () => void (stream.cancelled = true),
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    });
    return { queue, streams, reads, runs: sdk(fetch).runs };
  };
  const collect = (following: AsyncGenerator<WorkflowRun>) => {
    const seen: WorkflowRun[] = [];
    const done = (async () => {
      for await (const run of following) seen.push(run);
    })();
    done.catch(() => {});
    return { seen, done };
  };

  it("waits for a launch, merges live steps across reconnects and ends on the receipt", async () => {
    const { queue, streams, reads, runs } = api(null, {});
    const { seen, done } = collect(runs.follow("job", { launched: true }));
    await tick(0);
    expect(streams).toHaveLength(0);
    await tick(300);
    streams[0]!.send({ ...reading, index: 1 }, checked, { label: "no index" });
    await tick(0);
    expect(seen.at(-1)!.steps).toEqual([checked, { ...reading, index: 1 }]);
    streams[0]!.close();
    await tick(1500);
    expect(streams).toHaveLength(2);
    // The replay repeats old steps: a finished one never goes back.
    streams[1]!.send(reading, { ...checked, index: 1 });
    await tick(0);
    expect(seen.at(-1)!.steps).toEqual([checked, { ...checked, index: 1 }]);
    expect(reads.slice(0, 3)).toEqual(["job", "job", "occurrence"]);
    queue.splice(0, 2, { status: "complete", steps: [checked] as never });
    await tick(1200);
    await done;
    expect(seen.at(-1)).toEqual({
      ...pending,
      status: "complete",
      steps: [checked],
    });
    expect(streams[1]!.cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles nested calls in invocation order", async () => {
    const { streams, runs } = api({ kind: "instructions" });
    const { seen } = collect(runs.follow("job"));
    await tick(0);
    const first = { tool_call_id: "code:first:0" };
    const second = { tool_call_id: "code:second:0" };
    streams[0]!.send(
      { ...reading, ...first, index: 3 },
      { ...reading, ...second, index: 4 },
      { ...checked, ...first, index: 6 },
    );
    await tick(0);
    expect(seen.at(-1)!.steps).toEqual([
      { ...checked, ...first, index: 3 },
      { ...reading, ...second, index: 4 },
    ]);
  });

  it("keeps finished steps when transactions arrive before the receipt", async () => {
    const waiting = {
      status: "needs_signature",
      transactions: [{ ref: "c" }] as never,
    } as const;
    const { queue, streams, reads, runs } = api({});
    const { seen } = collect(runs.follow("job"));
    await tick(0);
    streams[0]!.send(checked, { ...reading, index: 1 });
    queue[0] = waiting;
    await tick(1200);
    expect(seen.at(-1)!.steps).toEqual([checked]);
    expect(streams[0]!.cancelled).toBe(true);
    // A decision is waited for slowly.
    await tick(2999);
    expect(reads).toHaveLength(2);
    await tick(1);
    expect(reads).toHaveLength(3);
  });

  it("follows a run to review slowly and never streams a chat's run", async () => {
    const review = api({ status: "review", source: "schedule" });
    const { seen, done } = collect(review.runs.follow("occurrence"));
    await tick(14_999);
    expect(review.reads).toHaveLength(1);
    review.queue[0] = { status: "superseded" };
    await tick(1);
    await done;
    expect(seen.at(-1)!.status).toBe("superseded");
    expect(review.streams).toHaveLength(0);

    const chat = api({ source: "chat" });
    collect(chat.runs.follow("child"));
    await tick(5000);
    expect(chat.streams).toHaveLength(0);
  });

  it("throws on a missing run at once, and on a launch after 45 seconds", async () => {
    const missing = collect(api(null).runs.follow("gone"));
    await expect(missing.done).rejects.toMatchObject({
      code: "workflow_run_not_found",
    });
    const late = api(null);
    const { done } = collect(late.runs.follow("job", { launched: true }));
    await tick(44_000);
    const before = late.reads.length;
    await tick(3000);
    await expect(done).rejects.toMatchObject({
      code: "workflow_run_not_found",
    });
    expect(late.reads.length).toBeGreaterThan(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("throws after four failed reads in a row and closes the stream", async () => {
    const offline = new Error("offline");
    const { queue, streams, reads, runs } = api({});
    const { seen, done } = collect(runs.follow("job"));
    await tick(0);
    queue[0] = offline;
    await tick(1200);
    // Live steps still show while the receipts fail.
    streams[0]!.send(checked);
    await tick(0);
    expect(seen.at(-1)!.steps).toEqual([checked]);
    await tick(3600);
    await expect(done).rejects.toThrow("offline");
    expect(reads).toHaveLength(5);
    expect(streams[0]!.cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops its timers and stream when the caller breaks out or aborts", async () => {
    const broken = api({});
    const breaking = (async () => {
      for await (const run of broken.runs.follow("job"))
        if (run.steps.length) break;
    })();
    await tick(0);
    broken.streams[0]!.send(checked);
    await tick(0);
    await breaking;
    expect(broken.streams[0]!.cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    const aborted = api({});
    const controller = new AbortController();
    const { done } = collect(
      aborted.runs.follow("job", { signal: controller.signal }),
    );
    await tick(100);
    controller.abort();
    await done;
    await tick(5000);
    expect(aborted.streams).toHaveLength(1);
    expect(aborted.streams[0]!.cancelled).toBe(true);
    expect(aborted.reads).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
