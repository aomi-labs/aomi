import { useContext } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Event, SpawnedThreadCompletedEvent } from "@aomi-labs/client";
import { projectAssistantMessages } from "@aomi-labs/react";
import { afterEach, expect, it, vi } from "vitest";
import { ScheduledContext, ScheduledProvider } from "./frame";
import { ScheduledView } from "./view";
import { ReportCard, ScheduledCard } from "./cards";

const runtime = vi.hoisted(() => ({
  currentThreadId: "chat",
  events: [] as Event[],
  refreshThread: vi.fn(async () => {}),
  account: {
    listScheduled: vi.fn(),
    listScheduledRuns: vi.fn(),
    deleteScheduled: vi.fn(),
  },
}));
const poll = vi.hoisted(() => vi.fn());
vi.mock("@aomi-labs/react", async () => ({
  ...(await vi.importActual("@aomi-labs/react")),
  useAomiRuntime: () => runtime,
  useAomiDisplayCache: () => ({ aomi: { raw: { agent: { poll } } } }),
}));

const openPicker = vi.hoisted(() => vi.fn());
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker }),
}));

function Nav() {
  const scheduled = useContext(ScheduledContext)!;
  return (
    <>
      <button onClick={() => scheduled.open()}>
        Tasks {scheduled.count} {scheduled.unread ? "unread" : ""}
      </button>
      {scheduled.page && <ScheduledView {...scheduled.page} />}
    </>
  );
}
const run = {
  thread_id: "child",
  started_at: 20,
  last_active_at: 30,
  status: "complete",
  summary: "**Price rose** for {{asset:BTC}}".padEnd(280, "."),
};
const job = {
  id: "job",
  intent: "Track price — Check the BTC close against the previous 20 days.",
  kind: "cron" as const,
  root_thread_id: "chat",
  last_run: run,
};
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  localStorage.clear();
  runtime.events = [];
  vi.clearAllMocks();
});

it("keeps Scheduled available before sign-in and clears private data on sign-out", async () => {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [job] });
  const frame = (viewer?: string) => (
    <ScheduledProvider viewer={viewer}>
      <Nav />
    </ScheduledProvider>
  );
  const { rerender } = render(frame());
  fireEvent.click(screen.getByText("Tasks"));
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(openPicker).toHaveBeenCalledOnce();
  expect(runtime.account.listScheduled).not.toHaveBeenCalled();
  expect(runtime.account.listScheduledRuns).not.toHaveBeenCalled();
  rerender(frame("alice"));
  expect(await screen.findByText("Track price")).toBeTruthy();
  rerender(frame());
  expect(screen.queryByText("Track price")).toBeNull();
  expect(screen.getByText("Tasks")).toBeTruthy();
  fireEvent.click(screen.getByText("Back to chat"));
  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
});

it("refreshes idle chats, marks reports seen per viewer and deletes only on confirmation", async () => {
  const tasks = [
    job,
    {
      id: "watch",
      intent: "Alert on SOL",
      kind: "condition",
      condition_summary: "SOL.price <= 150",
      retired: null,
    },
    {
      id: "done",
      intent: "Expired watch",
      kind: "condition",
      retired: "expired",
    },
  ];
  runtime.account.listScheduled.mockImplementation(async () => ({
    scheduled_threads: [...tasks],
  }));
  runtime.account.listScheduledRuns.mockResolvedValue({ runs: [run] });
  runtime.account.deleteScheduled.mockImplementation(async () => {
    tasks.shift();
    return { deleted: true };
  });
  const frame = (viewer: string) => (
    <ScheduledProvider viewer={viewer}>
      <Nav />
    </ScheduledProvider>
  );
  const { rerender } = render(frame("alice"));
  fireEvent.click(await screen.findByText("Tasks 2 unread"));
  expect(runtime.refreshThread).toHaveBeenCalled();
  fireEvent.click(screen.getByText("Watches"));
  expect(screen.queryByText("Expired watch")).toBeNull();
  expect(screen.getByText("SOL.price <= 150")).toBeTruthy();
  fireEvent.click(screen.getByText("Alert on SOL"));
  expect(screen.getByText("Condition: SOL.price <= 150")).toBeTruthy();
  fireEvent.click(screen.getByText("All tasks"));
  fireEvent.click(screen.getByText("All"));
  fireEvent.click(screen.getByText("Track price"));
  const headline = await screen.findByText("Price rose");
  expect(headline.tagName).toBe("STRONG");
  expect(screen.getByText("BTC")).toBeTruthy();
  expect(headline.closest("p")?.textContent).toMatch(/…$/);
  expect(screen.getByText(job.intent)).toBeTruthy();
  fireEvent.click(screen.getByText("All tasks"));
  fireEvent.click(screen.getByText("Back to chat"));
  expect(screen.queryByText(/unread/)).toBeNull();
  rerender(frame("bob"));
  fireEvent.click(await screen.findByText("Tasks 2 unread"));
  fireEvent.click(screen.getByText("Track price"));
  fireEvent.click(screen.getByText("Delete"));
  expect(runtime.account.deleteScheduled).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm delete"));
  await waitFor(() => expect(screen.getByText("Tasks 1")).toBeTruthy());
  expect(runtime.account.deleteScheduled).toHaveBeenCalledWith("job");
});

it("opens the reported child read-only, including subsequent pages, even after deletion", async () => {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  poll
    .mockResolvedValueOnce({
      session_id: "child",
      events: [],
      has_more: true,
      cursor: "more",
    })
    .mockResolvedValueOnce({
      session_id: "child",
      events: [
        {
          type: "message",
          sender: "agent",
          content: "Final answer",
          event_id: "m",
          sequence: 1,
          turn_id: "turn",
          occurred_at: 30,
        },
      ],
      has_more: false,
    });
  render(
    <ScheduledProvider viewer="alice">
      <ReportCard
        report={{
          type: "spawned_thread_completed",
          event_id: "e",
          origin_thread_id: "chat",
          child_thread_id: "child",
          cron_job_id: "job",
          turn_id: null,
          agent: "main",
          completed: false,
          final_text: "Partial answer",
          sequence: 1,
          occurred_at: 30,
        }}
      />
      <Nav />
    </ScheduledProvider>,
  );
  expect(screen.getByText("Run failed")).toBeTruthy();
  fireEvent.click(screen.getByText("Open report"));
  expect(await screen.findByText("Final answer")).toBeTruthy();
  expect(poll).toHaveBeenLastCalledWith("child", {
    cursor: "more",
    signal: expect.any(AbortSignal),
  });
  expect(screen.getByText("Read only")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("refreshes on card mount and waits for a new task before declaring it missing", async () => {
  const list = runtime.account.listScheduled;
  list.mockResolvedValue({ scheduled_threads: [] });
  const result = { status: "armed", cron_job_id: "job", intent: "Watch armed" };
  const frame = (show: boolean) => (
    <ScheduledProvider viewer="alice">
      {show && <ScheduledCard result={result} />}
      <Nav />
    </ScheduledProvider>
  );
  const { rerender } = render(frame(false));
  await screen.findByText("Tasks 0");
  const pending = Promise.withResolvers<{
    scheduled_threads: (typeof job)[];
  }>();
  list.mockReturnValue(pending.promise);
  list.mockClear();
  rerender(frame(true));
  expect(list).toHaveBeenCalledOnce();
  expect(screen.getByText("Watching")).toBeTruthy();
  fireEvent.click(screen.getByText("View in Scheduled"));
  expect(await screen.findByText("Loading task…")).toBeTruthy();
  pending.resolve({ scheduled_threads: [job] });
  expect(await screen.findByText("Original instructions")).toBeTruthy();
});

it("recovers a durable completed report on origin chat reload and opens its read-only run thread", async () => {
  const report: SpawnedThreadCompletedEvent = {
    type: "spawned_thread_completed",
    event_id: "report-reload",
    origin_thread_id: "chat",
    child_thread_id: "child-reloaded",
    cron_job_id: "job",
    turn_id: null,
    agent: "main",
    completed: true,
    final_text:
      "{{asset:ETH}} **crossed $4,000**.\n\n{{prompt:Run this again}}",
    sequence: 4,
    occurred_at: 40,
  };
  const history: Event[] = [
    {
      type: "message",
      event_id: "u-1",
      sequence: 1,
      turn_id: "turn-1",
      occurred_at: 10,
      sender: "user",
      content: "Watch ETH price",
    },
    {
      type: "message",
      event_id: "a-1",
      sequence: 2,
      turn_id: "turn-1",
      occurred_at: 11,
      sender: "agent",
      content: "Scheduled your watch.",
    },
    {
      type: "turn_state_changed",
      event_id: "t-1",
      sequence: 3,
      turn_id: "turn-1",
      occurred_at: 12,
      state: "complete",
    },
    report,
  ];
  runtime.events = history;
  runtime.account.listScheduled.mockResolvedValue({
    scheduled_threads: [
      {
        ...job,
        last_run: {
          thread_id: "child-reloaded",
          started_at: 35,
          last_active_at: 40,
          status: "complete",
          summary: "ETH crossed $4,000",
        },
      },
    ],
  });
  poll.mockResolvedValueOnce({
    session_id: "child-reloaded",
    events: [
      {
        type: "message",
        sender: "user",
        content: "Check ETH price",
        event_id: "ru-1",
        sequence: 1,
        turn_id: "run-turn",
        occurred_at: 35,
      },
      {
        type: "message",
        sender: "agent",
        content: "{{asset:ETH}} is at **$4,012**.",
        event_id: "ra-1",
        sequence: 2,
        turn_id: "run-turn",
        occurred_at: 40,
      },
    ],
    has_more: false,
  });

  runtime.account.listScheduledRuns.mockResolvedValue({
    runs: [{ ...run, thread_id: "child-reloaded", summary: "Short preview" }],
  });
  const projected = projectAssistantMessages(history);
  const recovered = projected
    .map(
      (message) =>
        (
          message.metadata?.custom as
            | { aomiReport?: SpawnedThreadCompletedEvent }
            | undefined
        )?.aomiReport,
    )
    .find((entry): entry is SpawnedThreadCompletedEvent => Boolean(entry));
  expect(recovered).toEqual(report);

  render(
    <ScheduledProvider viewer="alice">
      {recovered ? <ReportCard report={recovered} /> : null}
      <Nav />
    </ScheduledProvider>,
  );

  expect(screen.getByText("Report ready")).toBeTruthy();
  expect(screen.getByText("crossed $4,000").tagName).toBe("STRONG");
  expect(screen.getByText("ETH")).toBeTruthy();
  expect(screen.queryByText(/Run this again/)).toBeNull();
  await waitFor(() => expect(runtime.account.listScheduled).toHaveBeenCalled());
  expect(runtime.refreshThread).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("Open report"));
  expect((await screen.findByText("$4,012")).tagName).toBe("STRONG");
  expect(screen.getAllByText("ETH")).toHaveLength(2);
  expect(screen.getByText("Read only")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByText("Back to task"));
  await screen.findByLabelText("Run history");
  expect(screen.getAllByText("crossed $4,000")).toHaveLength(2);
  expect(screen.queryByText("Short preview")).toBeNull();

  expect(poll).toHaveBeenCalledWith("child-reloaded", {
    cursor: undefined,
    signal: expect.any(AbortSignal),
  });
});

it("counts an in-flight final attempt as active, keeps polling, and does not treat it as dead-lettered", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const inFlightTask = {
    id: "final-attempt",
    intent: "Run final attempt",
    kind: "cron" as const,
    paused: false,
    retired: null,
    next_run_at: null,
    root_thread_id: "chat",
    last_run: {
      thread_id: "run-final",
      started_at: 40,
      last_active_at: 45,
      status: "processing",
      summary: null,
    },
  };
  runtime.account.listScheduled.mockResolvedValue({
    scheduled_threads: [inFlightTask],
  });

  render(
    <ScheduledProvider viewer="alice">
      <Nav />
    </ScheduledProvider>,
  );

  const navButton = await screen.findByText("Tasks 1");
  expect(screen.queryByText(/unread/)).toBeNull();
  expect(runtime.refreshThread).not.toHaveBeenCalled();

  const callsBeforeTick = runtime.account.listScheduled.mock.calls.length;
  vi.advanceTimersByTime(30_000);
  await waitFor(() =>
    expect(runtime.account.listScheduled.mock.calls.length).toBeGreaterThan(
      callsBeforeTick,
    ),
  );

  fireEvent.click(navButton);
  expect(screen.getByText("Run final attempt")).toBeTruthy();
  expect(screen.getByText("Running")).toBeTruthy();
  expect(screen.queryByText("Last run failed")).toBeNull();

  fireEvent.click(screen.getByText("Finished"));
  expect(screen.queryByText("Run final attempt")).toBeNull();
});
