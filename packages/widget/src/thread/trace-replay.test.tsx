import {
  realpathSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ComponentProps, ReactElement } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  useMessage,
} from "@assistant-ui/react";
import {
  ActionHandler,
  projectConversationEvents,
  type Event,
  type WorkflowRun,
} from "@aomi-labs/client";
import { AomiRuntimeApiProvider, type AomiRuntimeApi } from "@aomi-labs/react";
import {
  logicalTurnRunning,
  projectRuntimeMessages,
} from "../../../react/src/runtime/message-projection";
import {
  amount,
  balance,
  BASE,
  SOLANA,
  step,
  status,
  wallet,
} from "@/test/trace-fixtures";
import { RunTrace } from "../scheduled/run-trace";
import { AssistantTurnParts } from "./assistant-turn-parts";

// The DOM does not expose React keys. Tag the actual components only in this
// test, preserving the widget's grouping, placement, labels and icon resolver.
vi.mock("./working-trace-rows", async (load) => {
  const rows = await load<typeof import("./working-trace-rows")>();
  return {
    ...rows,
    ToolStepRow: (props: ComponentProps<typeof rows.ToolStepRow>) => (
      <div
        data-replay-key={props.viewKey}
        data-members={
          props.members && JSON.stringify(props.members.map((m) => m.key))
        }
      >
        <rows.ToolStepRow {...props} />
      </div>
    ),
  };
});

vi.mock("./trace-icons", async (load) => {
  const icons = await load<typeof import("./trace-icons")>();
  return {
    ...icons,
    traceIcon: (...args: Parameters<typeof icons.traceIcon>) => {
      const Mark = icons.traceIcon(...args);
      return function Observed(props: ComponentProps<typeof Mark>) {
        return (
          <span data-icon-key={args[0]}>
            <Mark {...props} />
          </span>
        );
      };
    },
  };
});

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("Trace replay is offline");
  });
});
afterEach(() => vi.unstubAllGlobals());

function AssistantMessage() {
  const id = useMessage((message) => message.id);
  const custom = useMessage((message) => message.metadata?.custom) as
    | { aomiNoticeKind?: string }
    | undefined;
  // Thread renders a notice separately. It never mounts a second work trace.
  if (
    custom?.aomiNoticeKind === "error" ||
    custom?.aomiNoticeKind === "payment_required"
  )
    return null;
  return (
    <MessagePrimitive.Root data-message={id}>
      <AssistantTurnParts />
    </MessagePrimitive.Root>
  );
}

// Real Session pages discard already published event IDs before projection.
// Some multi-turn captures include an entire earlier page. Keep one frame per
// input event, including replays, without publishing duplicate work intervals.
function replayEvents(raw: Event[]) {
  const seen = new Map<string, Event>();
  return raw.filter((event) => {
    const previous = seen.get(event.event_id);
    if (previous) {
      if (isDeepStrictEqual(previous, event)) return false;
      // As in the session, a replay arriving behind an acknowledged
      // revision cannot replace it or reopen the form.
      if (
        previous.type === "action" &&
        event.type === "action" &&
        previous.id === event.id &&
        previous.turn_id === event.turn_id &&
        previous.revision > event.revision
      )
        return false;
      // An action acknowledgment may advance at the pending event's position.
      if (
        previous.type !== "action" ||
        event.type !== "action" ||
        previous.id !== event.id ||
        previous.turn_id !== event.turn_id ||
        previous.request.type !== event.request.type ||
        previous.revision >= event.revision ||
        previous.sequence > event.sequence
      )
        throw new Error("Conflicting replay event ID");
    }
    seen.set(event.event_id, event);
    return true;
  });
}

function Chat({ events: raw }: { events: Event[] }) {
  const events = replayEvents(raw);
  const messages = projectRuntimeMessages(events);
  const visible = projectConversationEvents(events);
  const actions = new ActionHandler({}, async () => {
    throw new Error("Cannot submit during replay");
  });
  for (const event of visible)
    if (event.type === "action") actions.ingest(event);
  const state = visible.findLast((e) => e.type === "turn_state_changed");
  const turnState =
    state?.type === "turn_state_changed" ? state.state : undefined;
  const runtime = useExternalStoreRuntime({
    messages,
    isRunning: logicalTurnRunning(events, messages, turnState),
    onNew: async () => {},
    convertMessage: (message) => message,
  });
  const api: Partial<AomiRuntimeApi> = {
    events: visible,
    turnId: state?.turn_id,
    turnState,
    pendingActions: actions.pending(),
    actionAttempts: actions.allAttempts(),
  };
  return (
    <AomiRuntimeApiProvider value={api as AomiRuntimeApi}>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root>
          <ThreadPrimitive.Messages
            components={{ UserMessage: () => null, AssistantMessage }}
          />
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </AomiRuntimeApiProvider>
  );
}

const all = (root: Element, selector: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector));

function chips(root: Element) {
  return all(root, "[data-chip]").map((chip) => ({
    kind: chip.dataset.chip,
    label: chip.textContent,
    icons: all(chip, "[data-icon-key]").map((el) => el.dataset.iconKey),
    marks: all(chip, "[data-token-mark], [data-package-icon]").map(
      ({ dataset }) => ({
        url: dataset.tokenMark ?? dataset.packageIcon,
        badge: dataset.tokenBadge,
        symbol: dataset.tokenSymbol,
      }),
    ),
  }));
}

// Fold mounts its children even when closed. Report the folded line and the
// detailed rows separately. Don't read conversation prose or raw tool output.
function inspect(root: Element) {
  return {
    headers: all(root, ".aui-working-trace-header")
      .filter((header) => !header.closest('[aria-hidden="true"]'))
      .map((header) => ({
        open: header.getAttribute("aria-expanded") === "true",
        text: Array.from(header.children)
          .map((el) => el.textContent)
          .filter(Boolean)
          .join(" "),
      })),
    lines: all(root, '[data-testid="trace-burst-title"]').map((title) => {
      const header = title.closest("button")!;
      return {
        title: title.textContent,
        message: header.closest<HTMLElement>("[data-message]")?.dataset.message,
        agent: header.closest<HTMLElement>("[data-agent-id]")?.dataset.agentId,
        icon: header.querySelector<HTMLElement>("[data-icon-key]")?.dataset
          .iconKey,
        count: header.querySelector('[data-flip="count"]')?.textContent,
        chips: chips(header),
      };
    }),
    rows: all(root, "[data-replay-key]").map((row) => {
      // A line's only step is said by the line.
      const button =
        row.querySelector(".aui-working-step-header") ??
        row.closest(".aui-trace-burst")!.querySelector(":scope > button")!;
      return {
        key: row.dataset.replayKey,
        members: row.dataset.members
          ? (JSON.parse(row.dataset.members) as string[])
          : undefined,
        message: row.closest<HTMLElement>("[data-message]")?.dataset.message,
        agent: row.closest<HTMLElement>("[data-agent-id]")?.dataset.agentId,
        title: button.querySelector(
          '[data-testid="trace-burst-title"], .type-meta.truncate',
        )!.textContent,
        icon: button.querySelector<HTMLElement>("[data-icon-key]")?.dataset
          .iconKey,
        status: button.querySelector(".sr-only")?.textContent,
        quiet: !!row.querySelector("[data-quiet]"),
        chips: chips(row),
      };
    }),
  };
}

// Inspect only after the final folded snapshot. The replay wrapper supplies
// member keys on old and new builds. Never copy detail bodies into the report.
function openGroups(root: Element) {
  return all(root, "[data-members]").map((row) => {
    const keys = JSON.parse(row.dataset.members!) as string[];
    const toggle = row.querySelector(".aui-working-step-header");
    // The only row of a line has no header: its members already show.
    if (toggle?.getAttribute("aria-expanded") === "false")
      fireEvent.click(toggle);
    // The members that found nothing are behind a line of their own.
    const rest = all(row, '[data-testid="trace-group-members"] > button')[0];
    if (rest) fireEvent.click(rest);
    const buttons = all(
      row,
      '[data-testid="trace-group-members"] .grid > div > button',
    );
    expect(buttons).toHaveLength(keys.length);
    return {
      key: row.dataset.replayKey,
      count: toggle?.getAttribute("data-group-size"),
      members: buttons.map((button, index) => ({
        key: keys[index],
        caption: button.getAttribute("aria-label") ?? button.textContent,
        detail: button.hasAttribute("aria-expanded"),
      })),
    };
  });
}

async function replay(frames: Iterable<ReactElement>, restored: ReactElement) {
  const live = render(<></>);
  const timeline: ReturnType<typeof inspect>[] = [];
  // assistant-ui syncs its external store asynchronously between frames.
  for (const frame of frames) {
    await act(async () => live.rerender(frame));
    timeline.push(inspect(live.container));
  }
  const groups = openGroups(live.container);
  live.unmount();
  const reload = render(<></>);
  await act(async () => reload.rerender(restored));
  const history = inspect(reload.container);
  const restoredGroups = openGroups(reload.container);
  reload.unmount();
  // The live clock and open/closed state can change after reopening.
  const final = timeline.at(-1);
  const matches = final
    ? isDeepStrictEqual(
        [final.lines, final.rows, groups],
        [history.lines, history.rows, restoredGroups],
      )
    : null;
  return { timeline, history, groups, restoredGroups, matches };
}

function* turns(events: Event[]) {
  for (let i = 1; i <= events.length; i++)
    yield <Chat events={events.slice(0, i)} />;
}

type Capture = {
  events?: Event[];
  restoredEvents?: Event[];
  liveRuns?: WorkflowRun[];
  run?: WorkflowRun;
  expected?: { chat?: object; workflow?: object };
};

async function report({ events, restoredEvents, liveRuns, run }: Capture) {
  if (!events?.length && !run)
    throw new Error("Missing chat events or workflow receipt");
  for (const list of [events, restoredEvents]) {
    if (
      list !== undefined &&
      (!Array.isArray(list) ||
        list.some(
          (event) =>
            !event?.type ||
            !event.event_id ||
            !Number.isFinite(event.sequence) ||
            !Number.isFinite(event.occurred_at),
        ))
    )
      throw new Error("Expected client events with EventMeta");
  }
  if (liveRuns && !run) throw new Error("Missing workflow receipt");
  if (run && !Array.isArray(run.steps))
    throw new Error("Expected a WorkflowRun with steps");
  return {
    chat: events?.length
      ? await replay(turns(events), <Chat events={restoredEvents ?? events} />)
      : undefined,
    workflow: run
      ? await replay(
          (liveRuns ?? []).map((snapshot) => (
            <RunTrace key={snapshot.thread_id} live run={snapshot} />
          )),
          <RunTrace live={false} run={run} />,
        )
      : undefined,
  };
}

it("skips a stale pending action after a newer revision", () => {
  const request = {
    type: "user_input",
    kind: "form",
    title: "Which asset?",
    fields: [],
    call_id: "ask",
  };
  const answered = {
    type: "action",
    id: "input",
    event_id: "event",
    revision: 2,
    turn_id: "turn",
    sequence: 8,
    occurred_at: 1700000008,
    state: "answered",
    request,
  };
  const stale = {
    ...answered,
    state: "pending",
    revision: 1,
    sequence: 6,
    occurred_at: 1700000006,
  };
  expect(replayEvents([answered, stale] as Event[])).toEqual([answered]);
});

it("joins pending and complete code activity once, in order, and detects a missing step on reload", async () => {
  const phase = (ok?: boolean) => ({
    type: "task_activity",
    kind: "code",
    parent_tool: "run_code",
    agent_id: "code:p",
    call_id: "p",
    step_index: 0,
    child_seq: ok ? 2 : 1,
    tool_name: "svm_get_account_info",
    ok,
    display: step("Checked", "SOL balance", {
      icon: "glyph:coins",
      chips: [
        SOLANA,
        amount(SOLANA, "3", "SOL"),
        wallet("phantom", "Phantom", "holder"),
      ],
    }),
  });
  const events = [
    { type: "message", sender: "user", content: "Where is my SOL?" },
    { type: "turn_state_changed", state: "processing" },
    phase(),
    phase(true),
    {
      type: "message",
      sender: "agent",
      content: "",
      tool_name: "run_code",
      tool_call_id: "p",
      tool_result: ["Checked SOL", "{}"],
    },
    { type: "turn_state_changed", state: "complete" },
  ].map((event, i) => ({
    ...event,
    sequence: i + 1,
    turn_id: "turn",
    event_id: String(i + 1),
    occurred_at: 1700000000 + i,
  })) as Event[];
  const result = (await report({ events })).chat!;
  expect(result.timeline[2].rows).toMatchObject([{ status: "Working" }]);
  const replayed = (
    await report({
      events: [...events, ...events],
      restoredEvents: events,
    })
  ).chat!;
  expect(replayed.timeline).toHaveLength(2 * events.length);
  expect(replayed.timeline.at(-1)?.headers[0]?.text).toMatch(/Worked for 4s/);
  expect(replayed.history.headers[0]?.text).toMatch(/Worked for 4s/);
  const completed = events.at(-1)!;
  expect(() =>
    replayEvents([completed, { ...completed, occurred_at: 1700000010 }]),
  ).toThrow("Conflicting replay event ID");
  const failed = (
    await report({
      events: [
        ...events.slice(0, -1),
        {
          type: "message",
          sender: "notice",
          content: "Stopped",
          event_id: "notice",
          sequence: 6,
          turn_id: "turn",
          occurred_at: 1700000005,
        },
        { ...completed, state: "failed", sequence: 7 },
      ] as Event[],
    })
  ).chat!;
  expect(failed.timeline.at(-1)?.headers).toHaveLength(1);
  expect(failed.history.headers).toMatchObject([
    { text: expect.stringMatching(/^Failed after 4s/) },
  ]);
  expect(result.history.rows).toMatchObject([
    {
      key: "code:p:0",
      title: "Checked SOL balance",
      icon: "glyph:coins",
      chips: [
        {
          kind: "chain",
          label: "Solana",
          icons: ["chain:solana:mainnet-beta"],
        },
        {
          kind: "amount",
          label: "3 SOL",
          marks: [{ url: "/api/tokens/sol/icon" }],
        },
        { kind: "wallet", label: "Phantom", icons: ["wallet:phantom"] },
      ],
    },
  ]);
  expect(result.matches).toBe(true);
  expect(
    (
      await report({
        events,
        restoredEvents: events.filter((e) => e.type !== "task_activity"),
      })
    ).chat?.matches,
  ).toBe(false);
});

it("preserves grouped identities and a failed workflow step across a fresh mount", async () => {
  const make = (id: string, value: string) => ({
    label: "Read",
    tool: "evm_call",
    tool_call_id: id,
    status: "ok",
    display: balance(BASE, value, "USDC", id, {
      group: { key: "balance:usdc" },
    }),
  });
  const run: WorkflowRun = {
    thread_id: "t",
    job_id: "j",
    name: "Check",
    inputs: {},
    status: "failed",
    started_at: 1,
    last_active_at: 2,
    source: "manual",
    summary: null,
    steps: [
      make("empty", "0"),
      make("funded", "8"),
      {
        label: "Simulate",
        tool: "evm_simulate",
        tool_call_id: "sim",
        status: "failed",
        display: step("Simulation", "failed", {
          tier: 1,
          icon: "glyph:simulate",
          chips: [status("failed", "Reverted")],
        }),
      },
    ],
  };
  const result = (await report({ run, liveRuns: [run] })).workflow!;
  expect(result.history.rows).toMatchObject([
    { key: "group:t:empty", members: ["t:funded", "t:empty"] },
    { key: "t:sim", title: "Simulation failed", status: "Reverted" },
  ]);
  expect(result.groups).toEqual(result.restoredGroups);
  expect(result.groups[0]?.members.map((m) => m.key)).toEqual([
    "t:funded",
    "t:empty",
  ]);
  expect(result.matches).toBe(true);
});

// Explicit offline input only. Write the diagnostic before failing a parity
// check so a missing row or mismatched chip is still inspectable.
const dir = process.env.AOMI_TRACE_REPLAY_INPUT;
if (dir) {
  const out = process.env.AOMI_TRACE_REPLAY_OUTPUT;
  if (!out || realpathSync(dir) === realpathSync(out))
    throw new Error("A separate trace report directory is required");
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith(".json"))
    .map((file) => file.name)
    .sort();
  if (!files.length) throw new Error("No replay files found");
  it.each(files)(
    "replays %s",
    async (name) => {
      const capture = JSON.parse(
        readFileSync(join(dir, name), "utf8"),
      ) as Capture;
      const result = await report(capture);
      writeFileSync(join(out, name), JSON.stringify(result, null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      for (const surface of ["chat", "workflow"] as const) {
        expect(result[surface]?.matches).not.toBe(false);
        const expected = capture.expected?.[surface];
        if (expected) expect(result[surface]?.history).toMatchObject(expected);
      }
    },
    60_000,
  );
}
