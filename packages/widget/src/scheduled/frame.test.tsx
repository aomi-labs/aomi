import { useContext, type ComponentProps } from "react";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type {
  Event,
  SpawnedThreadCompletedEvent,
  WorkflowEntry,
} from "@aomi-labs/client";
import { projectAssistantMessages } from "@aomi-labs/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ScheduledContext, ScheduledProvider as Provider } from "./frame";
import {
  FrameNavigationProvider,
  useFrameNavigation,
} from "@/frame/navigation";
import { onCapabilityMentionRequest } from "@/composer/capability-composer/model";
import { RemoveWorkflow } from "./detail";
import { WorkflowLink } from "./workflow-link";
import { nextTrigger } from "./schedule-fields";
import { ScheduledView } from "./view";
import { Report } from "./receipt";
import { ReportCard, ScheduledCard } from "./cards";

// Delivered summary from the saved_releases synthetic venue replay.
it("renders the delivered exposure report with its account and position breakdown", async () => {
  const summary = [
    "## Afternoon exposure · 16:00 UTC",
    "",
    "Synthetic arithmetic example · Complete report",
    "",
    "Hyperliquid (0) — current · as of 2026-12-26T15:14:29.504Z  ",
    "Lighter (7) — current · received 2026-12-26T15:14:30.582Z",
    "",
    "| Venue | Asset | Size | Entry ($) | Mark ($) | Gross ($) | P&L ($) |",
    "|---|---|---:|---:|---:|---:|---:|",
    "| Hyperliquid | ETH | 1.5 | 3100 | 3180 | 4770 | 120 |",
    "| Lighter | ETH | -1 | 3200 | 3181 | 3181 | 19 |",
    "| Lighter | SOL | 20 | 150 | 148 | 2960 | -40 |",
    "",
    "Gross $10911 · Signed $4549 · Unrealized P&L $99",
    "",
    "Account equity · $17345.67",
    "ETH · 0.5 units · $1589",
    "SOL · 20 units · $2960",
  ].join("\n");
  const { container } = render(<Report run={{ summary }} />);
  expect(
    await screen.findByRole("heading", {
      name: "Afternoon exposure · 16:00 UTC",
    }),
  ).toBeVisible();
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("columnheader")).toHaveLength(7);
  const rows = table.getAllByRole("row").slice(1);
  expect(
    rows.map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ),
  ).toEqual([
    ["Hyperliquid", "ETH", "1.5", "3100", "3180", "4770", "120"],
    ["Lighter", "ETH", "-1", "3200", "3181", "3181", "19"],
    ["Lighter", "SOL", "20", "150", "148", "2960", "-40"],
  ]);
  for (const label of [
    "Synthetic arithmetic example · Complete report",
    "Hyperliquid (0) — current · as of",
    "Lighter (7) — current · received",
    "Gross $10911 · Signed $4549 · Unrealized P&L $99",
    "Account equity · $17345.67",
    "ETH · 0.5 units · $1589",
    "SOL · 20 units · $2960",
  ])
    expect(container).toHaveTextContent(label);
});

const runtime = vi.hoisted(() => ({
  currentThreadId: "chat",
  showNotification: vi.fn(),
  createThread: vi.fn(async () => "new-chat"),
  client: {},
  walletRows: [] as unknown[],
  events: [] as Event[],
  refreshThread: vi.fn(async () => {}),
  account: {
    wallets: { agentWallets: vi.fn() },
    listScheduled: vi.fn(),
    listWorkflows: vi.fn(),
    getWorkflowRun: vi.fn(),
    prepareWorkflowRun: vi.fn(),
    workflowBalance: vi.fn(),
    streamWorkflowRun: vi.fn(),
    saveWorkflow: vi.fn(),
    removeWorkflow: vi.fn(),
    scheduleWorkflow: vi.fn(),
    runWorkflow: vi.fn(),
    listScheduledRuns: vi.fn(),
    deleteScheduled: vi.fn(),
    pauseScheduled: vi.fn(),
  },
}));
vi.mock("./run-review", () => ({ RunReview: () => <div>Wallet review</div> }));
const searchTokens = vi.hoisted(() => vi.fn());
const aomi = vi.hoisted(() => ({ raw: { searchTokens } }));
vi.mock("@aomi-labs/react", async () => ({
  ...(await vi.importActual("@aomi-labs/react")),
  useAomiRuntime: () => runtime,
  useOptionalAomiRuntime: () => runtime,
  useAomiDisplayCache: () => ({
    client: runtime.client,
    aomi,
  }),
}));

vi.mock("@/composer/capability-composer/catalog", async () => ({
  ...(await vi.importActual("@/composer/capability-composer/catalog")),
  usePackagePickerItems: () => [],
  useTracePackages: () => ({ packages: [], urls: new Map() }),
}));

vi.mock("@/wallet/context", async () => ({
  ...(await vi.importActual("@/wallet/context")),
  useAomiWalletKit: () => ({
    wallets: runtime.walletRows,
    supportedNetworks: {
      evm: [
        { id: 8453, name: "Base" },
        { id: 1, name: "Ethereum" },
      ],
      solana: [{ id: "mainnet", label: "Solana", cluster: "solana:mainnet" }],
    },
  }),
}));
const openPicker = vi.hoisted(() => vi.fn());
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker }),
}));

function ScheduledProvider(props: ComponentProps<typeof Provider>) {
  return (
    <FrameNavigationProvider>
      <Provider {...props} />
    </FrameNavigationProvider>
  );
}

function Nav() {
  const scheduled = useContext(ScheduledContext)!;
  const { page, navigate } = useFrameNavigation();
  return (
    <>
      <button onClick={() => navigate({ name: "workflows" })}>
        Tasks {scheduled.count}{" "}
        {scheduled.unread ? scheduled.unread + " unread" : ""}
      </button>
      <button onClick={() => navigate({ name: "chat" })}>New chat</button>
      {page.name === "workflows" && (
        <ScheduledView tab={page.tab} id={page.id} />
      )}
    </>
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
beforeEach(() => {
  runtime.client = new QueryClient();
  runtime.account.getWorkflowRun.mockResolvedValue({ run: null });
  runtime.account.listWorkflows.mockResolvedValue({ workflows: [], runs: [] });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  localStorage.clear();
  runtime.events = [];
  runtime.walletRows = [];
  vi.clearAllMocks();
});

it("keeps the bell off if the browser reports a grant but blocks delivery", async () => {
  const requestPermission = vi.fn(async () => "granted");
  vi.stubGlobal("Notification", { permission: "denied", requestPermission });
  try {
    runtime.account.listScheduled.mockResolvedValue({
      scheduled_threads: [job],
    });
    render(
      <ScheduledProvider viewer="alice">
        <Nav />
      </ScheduledProvider>,
    );
    fireEvent.click(screen.getByText(/^Tasks/));
    fireEvent.click(
      await screen.findByRole("button", { name: "Turn on notifications" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(runtime.showNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Notifications are blocked" }),
      ),
    );
    expect(
      Object.keys(localStorage).some((key) => key.includes("scheduled.notify")),
    ).toBe(false);
    expect(
      screen.getByRole("button", { name: "Turn on notifications" }),
    ).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("notifies once per settled scheduled run, even in a hidden tab, and opens it", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  vi.spyOn(window, "focus").mockImplementation(() => {});
  const shown: { title: string; body?: string; onclick?: () => void }[] = [];
  class FakeNotification {
    static permission = "default";
    static requestPermission = async () =>
      (FakeNotification.permission = "granted");
    onclick?: () => void;
    close() {}
    constructor(
      readonly title: string,
      readonly options: { body?: string } = {},
    ) {
      shown.push(this);
    }
    get body() {
      return this.options.body;
    }
  }
  vi.stubGlobal("Notification", FakeNotification);
  const now = 42;
  const list = (...runs: Record<string, unknown>[]) =>
    runtime.account.listScheduled.mockResolvedValue({
      scheduled_threads: runs.map((last, i) => ({
        ...job,
        id: `job-${i}`,
        root_thread_id: "another-chat",
        intent: `Job ${i}`,
        last_run: { ...run, thread_id: `run-${i}`, ...last },
      })),
    });
  const poll = async () => {
    const calls = runtime.account.listScheduled.mock.calls.length;
    vi.advanceTimersByTime(30_000);
    expect(runtime.account.listScheduled.mock.calls.length).toBe(calls + 1);
    await act(() => new Promise((settled) => setTimeout(settled, 20)));
  };
  try {
    list({ thread_id: "historical" });
    render(
      <ScheduledProvider viewer="alice">
        <Nav />
      </ScheduledProvider>,
    );
    fireEvent.click(screen.getByText(/^Tasks/));
    fireEvent.click(
      await screen.findByRole("button", { name: "Turn on notifications" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await screen.findByRole("button", { name: "Turn off notifications" });
    fireEvent.click(screen.getByText("New chat"));
    expect(shown.splice(0).map((n) => n.title)).toEqual([
      "Notifications are on",
    ]);

    const at = { last_active_at: now };
    list(
      { ...at, summary: "**ETH** is > $4,000\n\n~~~chart bar\nA | 1\n~~~" },
      { ...at, status: "processing" },
      { ...at, notify: false },
      { ...at, status: "needs_signature", summary: "Repay is ready." },
    );
    await poll();
    expect(shown.map((n) => [n.title, n.body])).toEqual([
      ["Job 0", "ETH is > $4,000"],
      ["Job 3", "To sign: Repay is ready."],
    ]);
    // The signed run already had its notification. The other one just failed.
    list(at, { ...at, status: "failed", summary: null }, at, {
      ...at,
      status: "confirmed",
    });
    await poll();
    expect(shown.slice(2).map((n) => [n.title, n.body])).toEqual([
      ["Job 1", "Failed"],
      ["Job 2", "Price rose"],
    ]);
    act(() => shown[0]!.onclick!());
    await waitFor(() =>
      expect(runtime.account.getWorkflowRun).toHaveBeenCalledWith(
        "run-0",
        expect.any(AbortSignal),
      ),
    );
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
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
  fireEvent.click(await screen.findByText("Scheduled"));
  expect(await screen.findByText("Track price")).toBeTruthy();
  rerender(frame());
  expect(screen.queryByText("Track price")).toBeNull();
  expect(screen.getByText("Tasks")).toBeTruthy();
  expect(screen.queryByText("Back to chat")).toBeNull();
  fireEvent.click(screen.getByText("New chat"));
  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
});

it("refreshes idle chats, marks reports seen per viewer and deletes only on confirmation", async () => {
  const tasks = [
    job,
    {
      id: "watch",
      intent: "Alert on SOL",
      action_kind: "notify",
      inline_text: "Review your SOL position.",
      kind: "condition",
      condition_summary: "SOL is at or below $150",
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
  fireEvent.click(await screen.findByText("Tasks 2 1 unread"));
  fireEvent.click(await screen.findByText("Scheduled"));
  expect(runtime.refreshThread).toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Filter schedules"));
  fireEvent.click(await screen.findByRole("button", { name: "Condition" }));
  expect(screen.queryByText("Expired watch")).toBeNull();
  expect(screen.getByText("SOL is at or below $150")).toBeTruthy();
  fireEvent.click(screen.getByText("Alert on SOL"));
  const alert = within(screen.getByRole("dialog"));
  expect(alert.getByText("Tells you when")).toBeTruthy();
  expect(alert.getByText("SOL is at or below $150")).toBeTruthy();
  fireEvent.click(alert.getByRole("button", { name: "View message" }));
  expect(alert.getByText("Review your SOL position.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit with Aomi" })).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
  fireEvent.click(screen.getByLabelText("Filter schedules"));
  fireEvent.click(await screen.findByText("All schedules"));
  fireEvent.click(screen.getByText("Track price"));
  expect(await screen.findByText("Price rose")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
  expect(screen.queryByText("Back to chat")).toBeNull();
  fireEvent.click(screen.getByText("New chat"));
  expect(screen.queryByText(/unread/)).toBeNull();
  rerender(frame("bob"));
  fireEvent.click(await screen.findByText("Tasks 2 1 unread"));
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(screen.getByText("Track price"));
  fireEvent.click(screen.getByRole("button", { name: "Schedule actions" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Delete schedule" }),
  );
  expect(runtime.account.deleteScheduled).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Delete"));
  await waitFor(() => expect(screen.getByText("Tasks 1")).toBeTruthy());
  expect(runtime.account.deleteScheduled).toHaveBeenCalledWith("job");
});

it("opens a report outside the recent list, and says so once it is gone", async () => {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  runtime.account.getWorkflowRun.mockResolvedValueOnce({
    run: { ...sampleRun, summary: "Final answer" },
  });
  const report = {
    type: "spawned_thread_completed" as const,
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
  };
  render(
    <ScheduledProvider viewer="alice">
      <ReportCard report={report} />
      <Nav />
    </ScheduledProvider>,
  );
  expect(screen.getByText("Failed")).toBeTruthy();
  fireEvent.click(screen.getByText("Open report"));
  expect(await screen.findByText("Final answer")).toBeTruthy();
  expect(runtime.account.getWorkflowRun).toHaveBeenLastCalledWith(
    "child",
    expect.any(AbortSignal),
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
  fireEvent.click(screen.getByText("Open report"));
  expect(
    await screen.findByText("This run is no longer available."),
  ).toBeVisible();
});

it("refreshes on card mount and waits for a new task before declaring it missing", async () => {
  const list = runtime.account.listScheduled;
  list.mockResolvedValue({ scheduled_threads: [] });
  const result = {
    status: "spawned",
    cron_job_id: "job",
    intent: "Review assets",
  };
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
  expect(screen.getByText("Run now")).toBeTruthy();
  fireEvent.click(screen.getByText("View in Scheduled"));
  expect(
    screen.queryByText("This schedule is no longer available."),
  ).toBeNull();
  pending.resolve({ scheduled_threads: [job] });
  expect(
    await screen.findByRole("button", { name: "Schedule actions" }),
  ).toBeTruthy();
});

it("recovers a durable completed report on origin chat reload and opens its run", async () => {
  const report: SpawnedThreadCompletedEvent = {
    type: "spawned_thread_completed",
    event_id: "report-reload",
    origin_thread_id: "chat",
    child_thread_id: "child-reloaded",
    cron_job_id: "job",
    turn_id: null,
    agent: "main",
    completed: true,
    final_text: "ETH crossed $4,000",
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
  runtime.account.getWorkflowRun.mockResolvedValue({
    run: {
      ...sampleRun,
      thread_id: "child-reloaded",
      summary: "ETH is at $4,012.",
    },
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

  expect(screen.getByText("Done")).toBeTruthy();
  expect(screen.getByText("ETH crossed $4,000")).toBeTruthy();
  await waitFor(() => expect(runtime.account.listScheduled).toHaveBeenCalled());
  expect(runtime.refreshThread).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("Open report"));
  expect(await screen.findByText("ETH is at $4,012.")).toBeTruthy();
});

it("refreshes after a schedule tool completes without a reference in the reply", async () => {
  const list = runtime.account.listScheduled;
  list.mockResolvedValue({ scheduled_threads: [] });
  const frame = () => (
    <ScheduledProvider viewer="alice">
      <Nav />
    </ScheduledProvider>
  );
  const { rerender } = render(frame());
  await screen.findByText("Tasks 0");
  list.mockResolvedValue({ scheduled_threads: [{ ...job, last_run: null }] });
  runtime.events = [
    {
      type: "tool_complete",
      event_id: "change",
      sequence: 1,
      occurred_at: 20,
      turn_id: "turn",
      id: "save",
      call_id: "call",
      tool_name: "save_schedule",
      result: {},
    },
  ];
  rerender(frame());
  expect(await screen.findByText("Tasks 1")).toBeTruthy();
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
  vi.advanceTimersByTime(6_000);
  await waitFor(() =>
    expect(runtime.account.listScheduled.mock.calls.length).toBeGreaterThan(
      callsBeforeTick,
    ),
  );

  fireEvent.click(navButton);
  fireEvent.click(await screen.findByText("Scheduled"));
  expect(screen.getByText("Run final attempt")).toBeTruthy();
  expect(screen.queryByText("Failed")).toBeNull();

  fireEvent.click(screen.getByLabelText("Filter schedules"));
  fireEvent.click(await screen.findByText("Done"));
  expect(screen.queryByText("Run final attempt")).toBeNull();
});

const mainRun: WorkflowEntry = {
  name: "main",
  file: "main.md",
  about: "",
  inputs: [],
  packages: [],
  can_trade: false,
};
const workflow = {
  name: "Morning brief",
  files: [{ path: "main.md", text: "Compare net worth" }],
  runs: [mainRun],
  description: "Daily summary",
  id: "wf_01",
  version: 2,
  updated_at: 20,
};
const script = {
  files: [{ path: "main.ts", text: "return inputs" }],
  runs: [{ ...mainRun, file: "main.ts", can_trade: true }],
};
function openWorkflows(
  item: Record<string, unknown> = workflow,
  tasks: unknown[] = [],
) {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: tasks });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [item],
    runs: [],
  });
  render(
    <ScheduledProvider viewer="alice">
      <Nav />
    </ScheduledProvider>,
  );
  fireEvent.click(screen.getByText("Tasks"));
}

const sampleRun = {
  ...run,
  job_id: "job",
  source: "manual",
  workflow_id: workflow.id,
  workflow_version: workflow.version,
  kind: "script",
  name: workflow.name,
  inputs: {},
  steps: [],
  permission: "read",
};
function openReceipt(...runs: Record<string, unknown>[]) {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [workflow],
    runs,
  });
  render(
    <ScheduledProvider viewer="alice">
      <WorkflowLink kind="run" value="job" />
      <Nav />
    </ScheduledProvider>,
  );
}

it("finds another saved report by reading within the same minute", async () => {
  openReceipt(
    sampleRun,
    {
      ...sampleRun,
      job_id: "past",
      thread_id: "second",
      started_at: 10,
      summary: "Health factor 1.42",
    },
    {
      ...sampleRun,
      job_id: "trial",
      thread_id: "test",
      test: true,
      summary: "Health factor 1.42",
    },
  );
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByRole("button", { name: "Recent runs" }));
  const history = within(screen.getByRole("dialog"));
  fireEvent.change(history.getByRole("textbox", { name: "Search runs" }), {
    target: { value: "1.42" },
  });
  fireEvent.click(history.getByText("Done"));
  expect(await screen.findByText("Health factor 1.42")).toBeVisible();
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
});

it("opens only an unsent question for a partly confirmed batch", async () => {
  const receive = vi.fn(() => true);
  const stop = onCapabilityMentionRequest(runtime.client, receive);
  try {
    openReceipt({
      ...sampleRun,
      permission: "ask",
      status: "partial",
      transactions: [{ state: "confirmed" }, { state: "expired" }],
    });
    fireEvent.click(await screen.findByText(workflow.name));
    expect(await screen.findByText("Wallet review")).toBeVisible();
    expect(screen.queryByText("Run again")).toBeNull();
    fireEvent.click(screen.getByText("Ask about remaining steps"));
    await waitFor(() =>
      expect(receive).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringMatching(
            new RegExp(`“${workflow.name}” run.*only the unfinished steps`),
          ),
        }),
      ),
    );
    expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it.each([true, false])(
  "offers a new preparation only when the server confirms the batch was unsigned (%s)",
  async (can_prepare_again) => {
    openReceipt({
      ...sampleRun,
      permission: "ask",
      status: "expired",
      can_prepare_again,
      transactions: [{ state: "expired" }, { state: "failed" }],
    });
    fireEvent.click(await screen.findByText(workflow.name));
    await screen.findByText("Wallet review");
    expect(!!screen.queryByText("Run again")).toBe(can_prepare_again);
    expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
  },
);

it("creates private instructions manually from the Workflows menu", async () => {
  openWorkflows();
  runtime.account.saveWorkflow.mockResolvedValue({
    ...workflow,
    name: "Check debt",
  });
  fireEvent.click(await screen.findByRole("button", { name: "New workflow" }));
  fireEvent.click(await screen.findByText("Write manually"));
  fireEvent.change(await screen.findByLabelText("Name"), {
    target: { value: "Check debt" },
  });
  fireEvent.change(screen.getByLabelText("Instructions"), {
    target: { value: "Summarize my debt" },
  });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() =>
    expect(runtime.account.saveWorkflow).toHaveBeenCalledWith({
      name: "Check debt",
      description: "Summarize my debt",
      files: [{ path: "main.md", text: "Summarize my debt" }],
      runs: [mainRun],
    }),
  );
  expect(await screen.findByText("Check debt")).toBeTruthy();
});

it("opens a pinned run in the same sheet without an extra confirmation", async () => {
  openWorkflows();
  runtime.account.runWorkflow.mockImplementation(async () => {
    runtime.account.listWorkflows.mockResolvedValue({
      workflows: [workflow],
      runs: [
        {
          ...run,
          job_id: "job",
          source: "manual",
          name: workflow.name,
          inputs: {},
          permission: "read",
          steps: [
            {
              status: "ok",
              label: "Checked portfolio",
              tool: "portfolio_read",
              display: {
                icon: "glyph:tool",
                title: {
                  done: "Checked portfolio",
                  running: "Checked portfolio",
                },
                chips: [],
              },
            },
          ],
        },
      ],
    });
    return { id: "job" };
  });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByText("Run now"));
  const dialog = screen.getByRole("dialog");
  expect(screen.queryByText("Review")).toBeNull();
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText("Run report"));
  await waitFor(() =>
    expect(runtime.account.runWorkflow).toHaveBeenCalledWith(workflow.id, {
      request_id: expect.any(String),
      version: 2,
      run: "main",
      inputs: {},
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: /Worked for/ }));
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(await screen.findByText("Checked portfolio")).toBeTruthy();
  expect(screen.getByText("Price rose")).toBeVisible();
});

it("asks Aomi for a condition in a tagged chat, without raw ids", async () => {
  const receive = vi.fn(() => true);
  const stop = onCapabilityMentionRequest(runtime.client, receive);
  try {
    openWorkflows();
    fireEvent.click(await screen.findByText(workflow.name));
    fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
    fireEvent.click(screen.getByText("Ask Aomi for a condition"));
    await waitFor(() =>
      expect(receive).toHaveBeenCalledWith(
        expect.objectContaining({
          thread: "new-chat",
          id: "aomi/workflows",
          text: `Run “${workflow.name}” on a condition with`,
        }),
      ),
    );
    expect(runtime.account.scheduleWorkflow).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

const conditionJob = {
  ...job,
  id: "watch",
  intent: "Monitor lending",
  kind: "condition",
  workflow_id: workflow.id,
  workflow_version: 2,
  workflow_run: "main",
  condition_program: "return units.compare(inputs.amount, '0') > 0",
  condition_recurring: true,
  condition_summary: "Balance is positive",
  created_at: 100,
  inputs: { amount: "100" },
  permission: "automatic",
  last_run: null,
};

it("keeps the approved revision visible after editing a scheduled workflow", async () => {
  openWorkflows(workflow, [{ ...conditionJob, workflow_version: 1 }]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText(conditionJob.intent));
  expect(await screen.findByText(/v1, the latest is v2/)).toBeTruthy();
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: workflow.name,
    }),
  );
  // The workflow's own page is its latest version.
  expect(
    await within(screen.getByRole("dialog")).findByText(/v2$/),
  ).toBeTruthy();
});

it("reuses a condition only for the version and input values it was written for", async () => {
  openWorkflows(
    {
      ...workflow,
      runs: [
        {
          ...mainRun,
          inputs: [
            { name: "amount", type: "amount" },
            { name: "note", type: "text" },
          ],
        },
      ],
    },
    [conditionJob, { ...conditionJob, id: "old", workflow_version: 1 }],
  );
  runtime.account.scheduleWorkflow
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValue({ id: "new-watch" });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
  const enter = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect(screen.queryByText("Use condition")).toBeNull();
  enter("amount", "100");
  fireEvent.click(screen.getByText("Use condition"));
  expect(screen.getByText("When Balance is positive")).toBeTruthy();
  enter("amount", "42.50");
  expect(screen.queryByText("When Balance is positive")).toBeNull();
  enter("amount", "100");
  enter("note", "w_123");
  fireEvent.click(screen.getByText("Review"));
  expect(runtime.account.scheduleWorkflow).not.toHaveBeenCalled();
  expect(screen.getByText("When Balance is positive")).toBeTruthy();
  expect(screen.getByRole("button", { name: "View code" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(screen.getByText("w_123")).toBeVisible();
  expect(screen.getByText("100")).toBeTruthy();
  fireEvent.click(await screen.findByText("Save schedule"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Save schedule"));
  await waitFor(() =>
    expect(runtime.account.scheduleWorkflow).toHaveBeenCalledTimes(2),
  );
  const [first, retry] = runtime.account.scheduleWorkflow.mock.calls;
  expect(retry).toEqual(first);
  await waitFor(() =>
    expect(runtime.account.scheduleWorkflow).toHaveBeenCalledWith(workflow.id, {
      version: 2,
      run: "main",
      inputs: { amount: "100", note: "w_123" },
      request_id: expect.any(String),
      condition: {
        program: conditionJob.condition_program,
        summary: conditionJob.condition_summary,
        recurring: true,
      },
    }),
  );
});

it("says why a schedule stopped, and keeps it open when a later poll fails", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  runtime.account.listScheduledRuns.mockResolvedValue({ runs: [] });
  const paused = {
    ...conditionJob,
    paused: true,
    last_error:
      "A package changed. Review the condition and save the schedule again.",
  };
  openWorkflows(workflow, [paused]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText(conditionJob.intent));
  const reason =
    "Paused because a package it uses was updated. Review and save it again.";
  expect(screen.getByRole("alert")).toHaveTextContent(reason);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Starts when")).toBeVisible();
  expect(dialog.getByText("Balance is positive")).toBeVisible();
  expect(screen.getByText("Every time this becomes true")).toBeVisible();
  expect(screen.getByRole("button", { name: "View code" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(screen.getByText("Review with Aomi")).toBeVisible();
  const failed = vi.fn(async () => Promise.reject(new Error("offline")));
  runtime.account.listScheduled.mockImplementation(failed);
  vi.advanceTimersByTime(30_000);
  await waitFor(() => expect(failed).toHaveBeenCalled());
  await act(() => new Promise((settled) => setTimeout(settled, 50)));
  expect(screen.getByRole("alert")).toHaveTextContent(reason);
});

it("opens the transaction a schedule is waiting on", async () => {
  const waiting = {
    ...run,
    status: "needs_signature",
    summary: "Supplies 100 USDC",
  };
  const calm = { ...run, thread_id: "earlier", summary: "All good" };
  runtime.account.listScheduledRuns.mockResolvedValue({
    runs: [waiting, calm],
  });
  openWorkflows(workflow, [{ ...conditionJob, last_run: waiting }]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText(conditionJob.intent));
  expect(screen.queryByText("Prepare")).toBeNull();
  expect(await screen.findByText("All good")).toBeVisible();
  fireEvent.click(screen.getByText("Supplies 100 USDC"));
  await waitFor(() =>
    expect(runtime.account.getWorkflowRun).toHaveBeenCalledWith(
      run.thread_id,
      expect.any(AbortSignal),
    ),
  );
});

it.each([
  ["processing", 1],
  ["needs_signature", 0],
])(
  "polls the run list quickly only while a run works (%s)",
  async (status, polls) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    openReceipt({ ...sampleRun, status });
    fireEvent.click(screen.getByText("Tasks"));
    await screen.findByText("Last run");
    runtime.account.listWorkflows.mockClear();
    vi.advanceTimersByTime(3_500);
    expect(runtime.account.listWorkflows).toHaveBeenCalledTimes(polls);
  },
);

it("puts runs that need the person first on every tab and groups the rest by day", async () => {
  openReceipt(sampleRun, {
    ...sampleRun,
    job_id: "waiting",
    thread_id: "waiting",
    status: "review",
    started_at: 10,
  });
  fireEvent.click(screen.getByText(/^Tasks/));
  const needs = within(await screen.findByRole("region", { name: "To sign" }));
  expect(needs.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /^Runs/ }));
  expect(screen.queryByRole("region", { name: "To sign" })).toBeNull();
  const groups = screen.getAllByRole("heading", { level: 3 });
  expect(groups.map((group) => group.textContent)).toEqual([
    "To sign1",
    expect.stringMatching(/19(69|70)1$/),
  ]);
});

it("opens only actionable runs in To sign and skips test runs", async () => {
  const waiting = {
    ...sampleRun,
    permission: "ask",
    status: "needs_signature",
    transactions: [{ state: "needs_signature", expires_at: 3000000000 }],
  };
  openReceipt(waiting, { ...waiting, thread_id: "trial", test: true });
  runtime.account.getWorkflowRun.mockResolvedValue({ run: waiting });
  fireEvent.click(screen.getByText(/^Tasks/));
  const queue = within(await screen.findByRole("region", { name: "To sign" }));
  expect(queue.getByRole("button")).toHaveTextContent("1 request");
  fireEvent.click(screen.getByText("Scheduled"));
  fireEvent.click(
    within(screen.getByRole("region", { name: "To sign" })).getByRole("button"),
  );
  await screen.findByText("Wallet review");
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
  expect(runtime.account.prepareWorkflowRun).not.toHaveBeenCalled();
});

it("starts a workflow from its row, through the same launch step", async () => {
  openWorkflows();
  fireEvent.click(
    await screen.findByRole("button", { name: "Run " + workflow.name }),
  );
  expect(await screen.findByText("Run report")).toBeVisible();
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
});

it("keeps script source out of Saved rows", async () => {
  openWorkflows({
    ...workflow,
    ...script,
    description: "",
    files: [{ path: "main.ts", text: "return 100" }],
  });
  expect(await screen.findByText("Runs without an agent")).toBeTruthy();
  expect(screen.queryByText("return 100")).toBeNull();
  fireEvent.click(screen.getByText(workflow.name));
  expect(await screen.findByText("return 100")).toBeVisible();
});

it("opens a new chat with Workflow tagged for agent composition", async () => {
  const receive = vi.fn(() => true);
  const stop = onCapabilityMentionRequest(runtime.client, receive);
  try {
    openWorkflows();
    fireEvent.click(
      await screen.findByRole("button", { name: "New workflow" }),
    );
    fireEvent.click(await screen.findByText("Ask Aomi"));
    await waitFor(() =>
      expect(receive).toHaveBeenCalledWith(
        expect.objectContaining({
          thread: "new-chat",
          id: "aomi/workflows",
          tags: [
            expect.objectContaining({ kind: "package", label: "Workflows" }),
          ],
        }),
      ),
    );
    expect(runtime.account.saveWorkflow).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it.each([
  [{ chain_id: 8453, block: 123 }, "Base", "Block 123"],
  [{ cluster: "mainnet-beta", slot: 456 }, "Solana", "Slot 456"],
] as const)(
  "shows where the sample was simulated for %j",
  async (pin, chain, at) => {
    runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
    runtime.account.listWorkflows.mockResolvedValue({
      workflows: [],
      runs: [
        {
          ...run,
          job_id: "sample-id",
          source: "chat",
          name: "Sample",
          inputs: {},
          test: true,
          test_result: { outcome: "simulation_passed", pinned: [pin] },
          steps: [],
        },
      ],
    });
    render(
      <ScheduledProvider viewer="alice">
        <WorkflowLink kind="run" value="sample-id" />
        <Nav />
      </ScheduledProvider>,
    );
    fireEvent.click(await screen.findByText("Sample"));
    fireEvent.click(await screen.findByText("Details"));
    expect(screen.getByText(chain)).toBeVisible();
    expect(screen.getByText(at)).toBeVisible();
  },
);

it("resolves a chat job id to the right receipt without switching threads", async () => {
  runtime.walletRows = [tradingWallet];
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [],
    runs: [
      {
        ...run,
        job_id: "queue-id",
        source: "chat",
        name: "Job from chat",
        test: true,
        test_result: { outcome: "completed_without_staging" },
        summary:
          "Checked {{wallet:w_100}} and {{holding:w_5/eip155:8453/native}}",
        inputs: { wallet: "w_100" },
        permission: "read",
        steps: [
          {
            status: "ok",
            label: "Read health factor",
            tool: "get_health_factor",
            display: {
              icon: "glyph:tool",
              title: {
                done: "Read health factor",
                running: "Read health factor",
              },
              chips: [],
            },
          },
        ],
      },
    ],
  });
  render(
    <ScheduledProvider viewer="alice">
      <WorkflowLink kind="run" value="queue-id" />
      <Nav />
    </ScheduledProvider>,
  );
  fireEvent.click(await screen.findByText("Job from chat"));
  expect(
    await screen.findByText("No transactions were prepared for these inputs."),
  ).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: /Worked for/ }));
  expect(await screen.findByText("Read health factor")).toBeVisible();
  expect(screen.getByText("Trading")).toBeVisible();
  expect(screen.getByText("Reference unavailable")).toBeTruthy();
  fireEvent.click(screen.getByText("Details"));
  expect(screen.getByText("Wallet")).toBeVisible();
  expect(screen.getByText("Unavailable wallet")).toBeVisible();
  expect(screen.queryByText("w_100")).toBeNull();
  expect(runtime.createThread).not.toHaveBeenCalled();
});

it("offers only an active Instant signer for the package in the script and keeps the owner as its source", async () => {
  const owner = "0x" + "cd".repeat(20);
  runtime.walletRows = [
    {
      address: owner,
      kind: "external",
      linked: true,
      linkedWalletId: 6,
      label: "My wallet",
      capability: "read",
      family: "evm",
    },
  ];
  const delegation = {
    owner,
    package: "example/service",
    network: "testnet",
    name: "Example",
    status: "active",
    expires_at_ms: Date.now() + 60000,
    ask_only: false,
  };
  const service = {
    id: "agent-id",
    addresses: [],
    connections: [{ key: "portal", ask_mode: "instant" }],
    delegation,
  };
  runtime.account.wallets.agentWallets.mockResolvedValue({
    pause_all: false,
    wallets: [
      service,
      {
        ...service,
        id: "other",
        delegation: { ...delegation, name: "Other", package: "other/service" },
      },
      {
        ...service,
        id: "paused",
        paused: true,
        delegation: { ...delegation, name: "Paused" },
      },
      {
        ...service,
        id: "expired",
        delegation: { ...delegation, name: "Expired", expires_at_ms: 0 },
      },
    ],
  });
  runtime.account.scheduleWorkflow.mockResolvedValue({ id: "daily" });
  openWorkflows({
    ...workflow,
    ...script,
    runs: [{ ...script.runs[0], packages: ["example/service"] }],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Instant" }));
  fireEvent.click(screen.getByRole("button", { name: "Signing wallet" }));
  expect(screen.queryByText("Other Testnet")).toBeNull();
  expect(screen.queryByText("Paused Testnet")).toBeNull();
  expect(screen.queryByText("Expired Testnet")).toBeNull();
  fireEvent.click(await screen.findByText("Example Testnet"));
  fireEvent.click(screen.getByText("Review"));
  expect(screen.queryByText(/delegation:agent/)).toBeNull();
  fireEvent.click(await screen.findByText("Enable and save"));
  await waitFor(() =>
    expect(runtime.account.scheduleWorkflow).toHaveBeenCalledWith(
      workflow.id,
      expect.objectContaining({
        automatic_signer: "delegation:agent-id",
        inputs: {},
      }),
    ),
  );
});

it.each(["Time", "Condition"])(
  "binds the selected agent wallet after checking Portal Instant access for %s",
  async (trigger) => {
    const address = "0x" + "ab".repeat(20);
    const destination = "0x" + "cd".repeat(20);
    runtime.walletRows = [
      {
        address: destination,
        kind: "embedded",
        linked: true,
        linkedWalletId: 6,
        label: "Savings",
        capability: "read",
        family: "evm",
      },
      {
        address,
        kind: "agent",
        linked: true,
        linkedWalletId: 5,
        label: "Trading wallet",
        capability: "read",
        family: "evm",
      },
    ];
    runtime.account.wallets.agentWallets.mockResolvedValue({
      pause_all: false,
      wallets: [
        {
          addresses: [{ family: "evm", address, wallet_id: "w_5" }],
          connections: [{ key: "portal", ask_mode: "instant" }],
        },
      ],
    });
    runtime.account.scheduleWorkflow.mockResolvedValue({ id: "daily" });
    const watch = {
      ...conditionJob,
      condition_program: "return tools.isFunded(inputs.wallet)",
      inputs: { wallet: "w_6" },
    };
    openWorkflows(
      {
        ...workflow,
        ...script,
        runs: [
          {
            ...script.runs[0],
            inputs: [{ name: "wallet", type: "wallet", role: "recipient" }],
          },
        ],
      },
      [watch],
    );
    fireEvent.click(await screen.findByText(workflow.name));
    fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
    fireEvent.click(screen.getByRole("button", { name: "wallet" }));
    fireEvent.click(await screen.findByText("Savings"));
    if (trigger === "Condition") {
      fireEvent.click(await screen.findByText("Use condition"));
      fireEvent.click(screen.getByRole("radio", { name: "Once" }));
    }
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Instant" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Instant" }));
    fireEvent.click(screen.getByText("Review"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose an agent wallet",
    );
    fireEvent.click(screen.getByRole("button", { name: "Signing wallet" }));
    fireEvent.click(await screen.findByText("Trading wallet"));
    fireEvent.click(screen.getByText("Review"));
    expect(runtime.account.scheduleWorkflow).not.toHaveBeenCalled();
    expect(screen.getByText(/Trading wallet/)).toBeVisible();
    expect(screen.getByText(/Savings/)).toBeVisible();
    fireEvent.click(await screen.findByText("Enable and save"));
    await waitFor(() =>
      expect(runtime.account.scheduleWorkflow).toHaveBeenCalledWith(
        workflow.id,
        expect.objectContaining({
          version: 2,
          inputs: { wallet: destination },
          automatic_signer: address,
          ...(trigger === "Condition"
            ? {
                condition: {
                  program: watch.condition_program,
                  summary: watch.condition_summary,
                  recurring: false,
                },
              }
            : { recurrence_seconds: 86400 }),
        }),
      ),
    );
  },
);

it("calculates future local schedules and rejects a past one-off", () => {
  const now = new Date(2026, 1, 2, 9, 0);
  expect(nextTrigger("Daily", "", "08:00", 1, now)).toBe(
    new Date(2026, 1, 3, 8).getTime() / 1000,
  );
  expect(nextTrigger("Weekly", "", "08:00", 1, now)).toBe(
    new Date(2026, 1, 9, 8).getTime() / 1000,
  );
  expect(() => nextTrigger("Once", "2026-02-02", "08:00", 1, now)).toThrow(
    /future/,
  );
});

it("names an amount's token only from the version a schedule uses", async () => {
  const address = "0x" + "fa".repeat(20);
  searchTokens.mockResolvedValue({
    results: [
      {
        name: "USD Coin",
        symbol: "USDC",
        icon: null,
        deployments: [{ chain: "eip155:8453", address, decimals: 6 }],
      },
    ],
  });
  openWorkflows(
    {
      ...workflow,
      runs: [
        {
          ...mainRun,
          inputs: [
            { type: "amount", name: "supply", asset: "eip155:8453/" + address },
          ],
        },
      ],
    },
    [
      { ...conditionJob, workflow_version: 1, inputs: { supply: "5" } },
      {
        ...conditionJob,
        id: "current",
        intent: "Current version",
        workflow_version: workflow.version,
        inputs: { supply: "6" },
      },
    ],
  );
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText("Current version"));
  expect(await screen.findByText("6 USDC")).toBeVisible();
  fireEvent.click(
    within(screen.getByRole("dialog")).getAllByRole("button", {
      name: "Close",
    })[0]!,
  );
  fireEvent.click(await screen.findByText(conditionJob.intent));
  expect(await screen.findByText("5")).toBeVisible();
});

it("confirms removal of the inspected version and explains what happens to schedules and receipts", async () => {
  const onRemoved = vi.fn();
  runtime.account.removeWorkflow.mockResolvedValue({ removed: true });
  render(
    <RemoveWorkflow items={[]} workflow={workflow} onRemoved={onRemoved} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Workflow actions" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Delete workflow" }),
  );
  expect(screen.getByRole("alertdialog")).toHaveTextContent(
    /cancels its schedules.*Past runs stay/,
  );
  fireEvent.click(screen.getByText("Cancel"));
  expect(runtime.account.removeWorkflow).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Workflow actions" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Delete workflow" }),
  );
  fireEvent.click(screen.getByText("Delete"));
  await waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  expect(runtime.account.removeWorkflow).toHaveBeenCalledWith(
    workflow.id,
    workflow.version,
  );
});

it("allows approval without a wallet input on instruction workflows", async () => {
  runtime.account.scheduleWorkflow.mockResolvedValue({ id: "job" });
  openWorkflows({ ...workflow, runs: [{ ...mainRun, can_trade: true }] });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
  expect(screen.queryByRole("radio", { name: "Instant" })).toBeNull();
  fireEvent.click(screen.getByText("Review"));
  expect(runtime.account.wallets.agentWallets).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText("Save schedule"));
  await waitFor(() =>
    expect(runtime.account.scheduleWorkflow).toHaveBeenCalledWith(
      workflow.id,
      expect.objectContaining({ run: "main", inputs: {} }),
    ),
  );
  expect(runtime.account.scheduleWorkflow.mock.calls[0][1]).not.toHaveProperty(
    "automatic_signer",
  );
});

it("keeps source and destination independent when running from the button", async () => {
  const source = "0x" + "cd".repeat(20);
  const destination = "0x" + "de".repeat(20);
  runtime.walletRows = [source, destination].map((address, i) => ({
    address,
    kind: "embedded",
    linked: true,
    linkedWalletId: i + 5,
    label: i ? "Savings" : "Trading",
    capability: i ? "read" : "write",
    family: "evm",
  }));
  runtime.account.runWorkflow.mockResolvedValue({ id: "run" });
  openWorkflows({
    ...workflow,
    runs: [
      {
        ...mainRun,
        can_trade: true,
        inputs: [
          { name: "source", type: "wallet", role: "source" },
          { name: "destination", type: "wallet", role: "recipient" },
        ],
      },
    ],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByText("Run now"));
  for (const [name, label] of [
    ["source", "Trading"],
    ["destination", "Savings"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(await screen.findByText(label));
  }
  expect(screen.queryByText("Ask first")).toBeNull();
  fireEvent.click(screen.getByText("Prepare transactions"));
  await waitFor(() =>
    expect(runtime.account.runWorkflow).toHaveBeenCalledWith(workflow.id, {
      request_id: expect.any(String),
      version: 2,
      run: "main",
      inputs: { source, destination },
    }),
  );
});

it("only binds registry deployments on the chosen network and clears the token when that changes", async () => {
  const address = "0x" + "aB".repeat(20);
  searchTokens.mockResolvedValue({
    results: [
      {
        name: "USD Coin",
        symbol: "USDC",
        icon: null,
        deployments: [
          { chain: "eip155:1", address: "0x" + "da".repeat(20) },
          { chain: "eip155:8453", address: "not-an-address" },
          { chain: "eip155:8453", address },
        ],
      },
    ],
  });
  runtime.account.runWorkflow.mockResolvedValue({ id: "job" });
  openWorkflows({
    ...workflow,
    runs: [
      {
        ...mainRun,
        inputs: [
          { name: "network", type: "chain" },
          { name: "asset", type: "token" },
        ],
      },
    ],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(await screen.findByText("Run now"));
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(screen.getByRole("button", { name: "asset" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "network" }));
  fireEvent.click(await screen.findByText("Base"));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "asset" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "asset" }));
  expect(await screen.findByLabelText("Search tokens")).toBeTruthy();
  await waitFor(() => expect(searchTokens).toHaveBeenCalled());
  fireEvent.click(await screen.findByText("USDC"));
  expect(searchTokens).toHaveBeenCalledWith(
    expect.objectContaining({ chain: "eip155:8453" }),
    expect.anything(),
  );
  fireEvent.click(screen.getByRole("button", { name: "network" }));
  fireEvent.click(await screen.findByText("Ethereum"));
  expect(screen.getByRole("button", { name: "asset" })).toHaveTextContent(
    "Select token",
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "asset" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "asset" }));
  expect(await screen.findByLabelText("Search tokens")).toBeTruthy();
  await waitFor(() => expect(searchTokens).toHaveBeenCalled());
  fireEvent.click(await screen.findByText("USDC"));
  const key = "eip155:1/0x" + "da".repeat(20);
  expect(screen.getByRole("button", { name: "asset" })).toHaveTextContent(
    "USDC on Ethereum",
  );
  expect(screen.getByRole("dialog")).toBe(dialog);
  fireEvent.click(screen.getByText("Run report"));
  await waitFor(() =>
    expect(runtime.account.runWorkflow).toHaveBeenCalledWith(workflow.id, {
      request_id: expect.any(String),
      version: 2,
      run: "main",
      inputs: { network: "eip155:1", asset: key },
    }),
  );
});

it("groups token deployments, binds only the selected network and preserves it when editing a review", async () => {
  const address = "0x" + "da".repeat(20);
  searchTokens.mockResolvedValue({
    results: [
      {
        name: "USD Coin",
        symbol: "USDC",
        icon: null,
        deployments: [
          { chain: "eip155:1", address },
          { chain: "eip155:8453", address },
        ],
      },
    ],
  });
  openWorkflows({
    ...workflow,
    runs: [{ ...mainRun, inputs: [{ name: "asset", type: "token" }] }],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByRole("button", { name: "Schedule" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(screen.getByRole("button", { name: "asset" }));
  const token = await screen.findByRole("button", { name: /^USDC/ });
  expect(token).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(token);
  fireEvent.click(await screen.findByText("Base"));
  fireEvent.click(screen.getByText("Review"));
  expect(screen.getByText("USDC · Base")).toBeTruthy();
  expect(screen.getByTitle("eip155:8453/" + address)).toBeTruthy();
  fireEvent.click(screen.getByText("Edit"));
  expect(screen.getByRole("button", { name: "asset" })).toHaveTextContent(
    "USDC on Base",
  );
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
});

it("reuses a lost launch key but never reuses a test key to prepare a live batch", async () => {
  openWorkflows({ ...workflow, ...script });
  runtime.account.runWorkflow.mockRejectedValue(new Error("lost response"));
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByText("Run now"));
  for (const action of ["Test only", "Test only", "Prepare transactions"]) {
    fireEvent.click(await screen.findByText(action));
    await screen.findByRole("alert");
  }
  const [a, b, c] = runtime.account.runWorkflow.mock.calls.map(
    ([, binding]) => binding,
  );
  expect(a).toMatchObject({
    test: true,
    request_id: expect.any(String),
  });
  expect(b).toEqual(a);
  expect(c.request_id).not.toBe(a.request_id);
  expect(c.test).toBeUndefined();
});

const tradingWallet = {
  address: "0x" + "cd".repeat(20),
  kind: "embedded",
  linked: true,
  linkedWalletId: 5,
  label: "Trading",
  capability: "write",
  family: "evm",
};
it("keeps script details accessible and distinguishes scheduled amounts on two networks without a balance lookup", async () => {
  runtime.walletRows = [tradingWallet];
  const address = "0x" + "fa".repeat(20);
  const deployments = ["eip155:8453", "eip155:1"].map((chain) => ({
    chain,
    address,
    decimals: 6,
  }));
  searchTokens.mockResolvedValue({
    results: [{ name: "USD Coin", symbol: "USDC", icon: null, deployments }],
  });
  openWorkflows({
    ...workflow,
    ...script,
    runs: [
      {
        ...script.runs[0],
        inputs: [
          { type: "wallet", name: "source", role: "source" },
          ...deployments.map(({ chain }, index) => ({
            type: "amount",
            name: index ? "supply" : "withdraw",
            asset: chain + "/" + address,
            max: { balanceOf: { input: "source" } },
          })),
        ],
      },
    ],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  const fold = await screen.findByText("View script");
  expect(fold.closest("button")).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(fold);
  expect(screen.getByText("return inputs")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
  fireEvent.click(screen.getByRole("button", { name: "source" }));
  fireEvent.click(await screen.findByText("Trading"));
  expect(await screen.findByText("USDC · Base")).toBeVisible();
  expect(await screen.findByText("USDC · Ethereum")).toBeVisible();
  expect(runtime.account.workflowBalance).not.toHaveBeenCalled();
});

it("uses the bound wallet only for a capped amount and submits exact decimals with a split and choice", async () => {
  const account = tradingWallet.address;
  const address = "0x" + "fe".repeat(20);
  const asset = "eip155:8453/" + address;
  runtime.walletRows = [tradingWallet];
  searchTokens.mockResolvedValue({
    results: [
      {
        name: "USD Coin",
        symbol: "USDC",
        icon: null,
        deployments: [{ chain: "eip155:8453", address, decimals: 6 }],
      },
    ],
  });
  runtime.account.workflowBalance.mockResolvedValue({
    balance: "96.124748",
    balance_raw: "96124748",
    decimals: 6,
  });
  runtime.account.runWorkflow.mockResolvedValue({ id: "job" });
  openWorkflows({
    ...workflow,
    ...script,
    runs: [
      {
        ...script.runs[0],
        inputs: [
          { type: "wallet", name: "source", role: "source" },
          {
            type: "amount",
            name: "deposit",
            asset,
            max: { balanceOf: { input: "source" } },
          },
          { type: "amount", name: "target", asset },
          {
            type: "split",
            name: "allocation",
            options: ["Aave", "Fluid"],
            total: { input: "target" },
          },
          { type: "choice", name: "compare", options: ["Yes", "No"] },
        ],
      },
    ],
  });
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(await screen.findByText("Run now"));
  expect(runtime.account.workflowBalance).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "source" }));
  fireEvent.click(await screen.findByText("Trading"));
  const slider = await screen.findByLabelText("Deposit slider");
  expect(runtime.account.workflowBalance).toHaveBeenCalledTimes(1);
  expect(runtime.account.workflowBalance).toHaveBeenCalledWith(
    "w_5",
    asset,
    expect.any(AbortSignal),
  );
  fireEvent.change(slider, { target: { value: "50" } });
  expect(screen.queryByLabelText("Target slider")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: /^target$/i }), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByLabelText("Allocation slider"), {
    target: { value: "65" },
  });
  expect(await screen.findByText("6.5 USDC")).toBeVisible();
  expect(screen.getByText("3.5 USDC")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  fireEvent.click(screen.getByText("Test only"));
  await waitFor(() =>
    expect(runtime.account.runWorkflow).toHaveBeenCalledWith(
      workflow.id,
      expect.objectContaining({
        test: true,
        inputs: {
          source: account,
          deposit: "48.062374",
          target: "10",
          allocation: "65",
          compare: "Yes",
        },
      }),
    ),
  );
});

it("prepares a waiting run on demand, stays on that receipt, and recovers a lost response", async () => {
  const waiting = {
    ...run,
    job_id: "queue-id",
    source: "schedule",
    kind: "script",
    name: "Aave top-up",
    inputs: {},
    permission: "ask",
    status: "review",
    summary: "Ready to review.",
    steps: [],
  };
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [],
    runs: [waiting],
  });
  runtime.account.prepareWorkflowRun.mockRejectedValueOnce(
    new Error("lost response"),
  );
  runtime.account.getWorkflowRun.mockImplementation(async () => ({
    run: runtime.account.prepareWorkflowRun.mock.calls.length
      ? { ...waiting, status: "complete", summary: "No deposit needed." }
      : waiting,
  }));
  render(
    <ScheduledProvider viewer="alice">
      <WorkflowLink kind="run" value="queue-id" />
      <Nav />
    </ScheduledProvider>,
  );
  fireEvent.click(await screen.findByText("Aave top-up"));
  const open = await screen.findByRole("button", {
    name: "Prepare transactions",
  });
  expect(runtime.account.prepareWorkflowRun).not.toHaveBeenCalled();
  fireEvent.click(open);
  expect(await screen.findByText("No deposit needed.")).toBeVisible();
  expect(runtime.account.prepareWorkflowRun).toHaveBeenCalledExactlyOnceWith(
    run.thread_id,
  );
  expect(runtime.account.runWorkflow).not.toHaveBeenCalled();
});

it("keeps the correct balance and instruction references through a field rename", async () => {
  const inputs: WorkflowEntry["inputs"] = [
    { type: "wallet", name: "Wallet" },
    { type: "wallet", name: "Wallet 2" },
    { type: "token", name: "Token" },
    {
      type: "amount",
      name: "Budget",
      asset: { input: "Token" },
      max: { balanceOf: { input: "Wallet" } },
    },
  ];
  const item = {
    ...workflow,
    files: [
      {
        path: "main.md",
        text: "Compare $Wallet 2 and $Wallet with $Budget.",
      },
    ],
    runs: [{ ...mainRun, inputs }],
  };
  openWorkflows(item);
  runtime.account.saveWorkflow.mockResolvedValue(item);
  fireEvent.click(await screen.findByText(workflow.name));
  fireEvent.click(screen.getByRole("button", { name: "Workflow actions" }));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Edit workflow" }),
  );
  const first = await screen.findByLabelText("Input 1 name");
  fireEvent.focus(first);
  for (const value of ["", "Wallet 2", "Primary"])
    fireEvent.change(first, { target: { value } });
  fireEvent.blur(first);
  expect(screen.getByLabelText("Instructions")).toHaveValue(
    "Compare $Wallet 2 and $Primary with $Budget.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Remove Primary" }));
  expect(
    await screen.findByText(/Change the reference in Budget/),
  ).toBeVisible();
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() =>
    expect(runtime.account.saveWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({
        description: workflow.description,
        runs: [
          {
            ...mainRun,
            inputs: [
              { type: "wallet", name: "Primary" },
              inputs[1],
              inputs[2],
              { ...inputs[3], max: { balanceOf: { input: "Primary" } } },
            ],
          },
        ],
      }),
    ),
  );
});

it.each([
  ["needs_signature", "To sign"],
  ["partial", "Partly done"],
  ["confirmed", "Confirmed"],
  ["interrupted", "Failed"],
] as const)(
  "shows %s on the run, not on its schedule",
  async (status, label) => {
    const latest = { ...run, status };
    runtime.account.listScheduledRuns.mockResolvedValue({ runs: [latest] });
    openWorkflows(workflow, [{ ...job, last_run: latest }]);
    fireEvent.click(await screen.findByText("Scheduled"));
    const row = await screen.findByText(job.intent);
    expect(screen.queryByText("Done")).toBeNull();
    // A run to sign also stands above the list.
    if (label !== "To sign") expect(screen.queryByText(label)).toBeNull();
    fireEvent.click(row);
    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByText(label)).toBeVisible();
    expect(dialog.getByText("Scheduled")).toBeVisible();
    expect(screen.queryByText("needs_signature")).toBeNull();
  },
);

const treasury = {
  ...workflow,
  name: "Treasury",
  files: [
    { path: "check.md", text: "Report my $Asset exposure" },
    { path: "hedge.ts", text: "return exposure(inputs)" },
    { path: "exposure.ts", text: "export const exposure = 1" },
  ],
  runs: [
    { ...mainRun, file: "check.md", inputs: [{ name: "Asset", type: "text" }] },
    {
      ...mainRun,
      name: "hedge-sol",
      file: "hedge.ts",
      about: "Prepares the SOL short",
      can_trade: true,
      packages: ["aomi/drift"],
    },
  ],
};

it("lists several runs on the workflow's page and binds the chosen one", async () => {
  runtime.account.runWorkflow.mockResolvedValue({ id: "job" });
  openWorkflows(treasury, [
    { ...conditionJob, workflow_run: "main" },
    { ...conditionJob, id: "hedge", workflow_run: "hedge-sol" },
  ]);
  const row = await screen.findByText(treasury.name);
  expect(screen.queryByRole("button", { name: /^Run / })).toBeNull();
  fireEvent.click(row);
  const page = within(screen.getByRole("dialog"));
  expect(await page.findByText(/2 runs/)).toBeVisible();
  expect(page.queryByText("Run now")).toBeNull();
  expect(
    page.getByText("Prepares the SOL short. Prepares transactions."),
  ).toBeVisible();
  expect(page.getByText(/Read only\.$/)).toBeVisible();
  // Its schedules name their run.
  expect(page.getByText(/^Main · /)).toBeVisible();
  fireEvent.click(page.getByRole("button", { name: "Schedule Hedge sol" }));
  // The other run's condition reads that run's inputs.
  expect(screen.getAllByText("Use condition")).toHaveLength(1);
  expect(screen.queryByLabelText("Asset")).toBeNull();
  fireEvent.click(screen.getByText("Back"));
  fireEvent.click(await page.findByRole("button", { name: "Run Hedge sol" }));
  fireEvent.click(await screen.findByText("Prepare transactions"));
  await waitFor(() =>
    expect(runtime.account.runWorkflow).toHaveBeenCalledWith(treasury.id, {
      request_id: expect.any(String),
      version: 2,
      run: "hedge-sol",
      inputs: {},
    }),
  );
});

it("shows one file of a workflow at a time", async () => {
  openWorkflows(treasury);
  fireEvent.click(await screen.findByText(treasury.name));
  fireEvent.click(await screen.findByText("View files"));
  expect(screen.getByText(/Report my/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "File" }));
  fireEvent.click(await screen.findByText("exposure.ts"));
  expect(screen.getByText("export const exposure = 1")).toBeVisible();
  expect(screen.queryByText(/Report my/)).toBeNull();
});

it("edits one instructions run and keeps the rest of its workflow", async () => {
  openWorkflows(treasury);
  runtime.account.saveWorkflow.mockResolvedValue(treasury);
  fireEvent.click(await screen.findByText(treasury.name));
  fireEvent.click(screen.getByRole("button", { name: "Workflow actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit Main" }));
  fireEvent.change(await screen.findByLabelText("Instructions"), {
    target: { value: "Report every position" },
  });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() =>
    expect(runtime.account.saveWorkflow).toHaveBeenCalledWith({
      id: treasury.id,
      version: treasury.version,
      name: treasury.name,
      description: treasury.description,
      files: [
        { path: "check.md", text: "Report every position" },
        ...treasury.files.slice(1),
      ],
      runs: treasury.runs,
    }),
  );
});

it("names a schedule's run only when its workflow has several", async () => {
  const hedge = { ...conditionJob, intent: "Treasury" };
  openWorkflows(treasury, [{ ...hedge, workflow_run: "hedge-sol" }]);
  fireEvent.click(await screen.findByText("Scheduled"));
  expect(await screen.findByText("Treasury · Hedge sol")).toBeVisible();
  cleanup();
  openWorkflows(workflow, [hedge]);
  fireEvent.click(await screen.findByText("Scheduled"));
  expect(await screen.findByText("Treasury")).toBeVisible();
});

it("names the schedule once and keeps its prompt in a closed row", async () => {
  const prompt = "Check every stablecoin position and report the best market.";
  runtime.account.listScheduledRuns.mockResolvedValue({ runs: [] });
  openWorkflows(workflow, [
    {
      ...job,
      last_run: null,
      inline_text: prompt,
      recurrence_seconds: 300,
      trigger_at: 10,
    },
  ]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText("Track price"));
  const dialog = within(screen.getByRole("dialog", { name: "Track price" }));
  expect(dialog.getByText("Every 5 minutes")).toBeVisible();
  expect(dialog.queryByText(prompt)).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "View instructions" }));
  expect(dialog.getByText(prompt)).toBeVisible();
});

const loan = { ...workflow, name: "Loan health" };
const nightly = {
  ...job,
  intent: loan.name,
  workflow_id: loan.id,
  workflow_version: loan.version,
  workflow_run: "main",
  recurrence_seconds: 86_400,
  trigger_at: 10,
  next_run_at: 4_000_000_000,
};

it("shows a schedule's own status and its latest result, then the runs before it", async () => {
  const failed = {
    ...run,
    thread_id: "newest",
    status: "failed",
    summary: "Couldn’t read Aave",
  };
  runtime.account.listScheduledRuns.mockResolvedValue({ runs: [failed, run] });
  openWorkflows(loan, [{ ...nightly, last_run: failed }]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText(loan.name));
  const dialog = within(screen.getByRole("dialog"));
  expect(await dialog.findByText("Earlier runs")).toBeVisible();
  expect(dialog.getByText("Latest result")).toBeVisible();
  // Its last run failed; the schedule itself is fine.
  expect(dialog.getByText("Scheduled")).toBeVisible();
  fireEvent.click(dialog.getByText("Couldn’t read Aave"));
  await waitFor(() =>
    expect(runtime.account.getWorkflowRun).toHaveBeenCalledWith(
      "newest",
      expect.any(AbortSignal),
    ),
  );
});

it("pauses a schedule from its footer", async () => {
  runtime.account.listScheduledRuns.mockResolvedValue({ runs: [] });
  runtime.account.pauseScheduled.mockResolvedValue({ paused: true });
  openWorkflows(loan, [nightly]);
  fireEvent.click(await screen.findByText("Scheduled"));
  fireEvent.click(await screen.findByText(loan.name));
  fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
  await waitFor(() =>
    expect(runtime.account.pauseScheduled).toHaveBeenCalledWith("job", true),
  );
});

it("says why a scheduled run failed and when it runs again by itself", async () => {
  runtime.account.listScheduled.mockResolvedValue({
    scheduled_threads: [nightly],
  });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [loan],
    runs: [
      {
        ...sampleRun,
        name: loan.name,
        source: "schedule",
        status: "failed",
        summary: "Couldn’t read Aave on Base",
      },
    ],
  });
  render(
    <ScheduledProvider viewer="alice">
      <WorkflowLink kind="run" value="job" />
      <Nav />
    </ScheduledProvider>,
  );
  fireEvent.click(await screen.findByText(loan.name));
  expect(await screen.findByText("Couldn’t read Aave on Base.")).toBeVisible();
  expect(screen.getByText("Runs again by itself")).toBeVisible();
  expect(screen.getByText("Run again")).toBeVisible();
});

it("puts the run to sign above the workflow's schedule and recent runs", async () => {
  runtime.account.listScheduled.mockResolvedValue({ scheduled_threads: [] });
  runtime.account.listWorkflows.mockResolvedValue({
    workflows: [workflow],
    runs: [
      {
        ...sampleRun,
        thread_id: "to-sign",
        permission: "ask",
        status: "needs_signature",
        summary: "Supplies 100 USDC to Aave",
        transactions: [{ state: "needs_signature", expires_at: 4_000_000_000 }],
      },
      {
        ...sampleRun,
        permission: "ask",
        status: "partial",
        summary: "Supplies 90 USDC",
        transactions: [{ state: "confirmed" }, { state: "failed" }],
      },
    ],
  });
  render(
    <ScheduledProvider viewer="alice">
      <Nav />
    </ScheduledProvider>,
  );
  fireEvent.click(screen.getByText(/^Tasks/));
  fireEvent.click(
    (await screen.findAllByText(workflow.name)).at(-1)!.closest("button")!,
  );
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText(workflow.description)).toBeVisible();
  const card = dialog.getByText("Supplies 100 USDC to Aave");
  const row = dialog.getByText("1 of 2 transactions confirmed");
  expect(
    card.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
