import { useContext } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ScheduledFrame } from "./frame";
import { ScheduledContext, ReportCard, ScheduledCard } from "./cards";

const runtime = vi.hoisted(() => ({
  currentThreadId: "chat",
  events: [],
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

function Nav() {
  const scheduled = useContext(ScheduledContext)!;
  return (
    <button onClick={() => scheduled.open()}>
      Tasks {scheduled.count} {scheduled.unread ? "unread" : ""}
    </button>
  );
}
const run = {
  thread_id: "child",
  started_at: 20,
  last_active_at: 30,
  status: "complete",
  summary: "Price rose",
};
const job = {
  id: "job",
  intent: "Track price",
  kind: "cron" as const,
  root_thread_id: "chat",
  last_run: run,
};
afterEach(() => {
  cleanup();
  localStorage.clear();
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
    <ScheduledFrame viewer={viewer} chat={null}>
      <Nav />
    </ScheduledFrame>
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
  expect(await screen.findByText("Price rose")).toBeTruthy();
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
    <ScheduledFrame
      viewer="alice"
      chat={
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
      }
    >
      <Nav />
    </ScheduledFrame>,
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
    <ScheduledFrame
      viewer="alice"
      chat={show && <ScheduledCard result={result} />}
    >
      <Nav />
    </ScheduledFrame>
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
