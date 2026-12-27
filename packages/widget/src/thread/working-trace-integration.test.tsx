import {
  fireEvent,
  cleanup,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import type { Event, TurnState } from "@aomi-labs/client";
import {
  logicalTurnRunning,
  projectRuntimeMessages,
} from "../../../react/src/runtime/message-projection";

const transport = vi.hoisted(() => ({
  events: [] as Event[],
  pendingActions: [],
  turnState: "complete" as TurnState,
  stoppedTurnId: undefined as string | undefined,
  commits: undefined as unknown[] | undefined,
}));
vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => transport,
  useThreadTaskRuns: () => ({}),
}));
import { testIds } from "@/test-ids";
import { linkedReceipt } from "./reference-preview/movement";
import { AssistantTurnParts } from "./assistant-turn-parts";
import { buildTraceItems } from "@aomi-labs/client/trace";
import { WorkingTrace } from "./working-trace";

function AssistantMessage() {
  return (
    <MessagePrimitive.Root data-testid="assistant-row">
      <AssistantTurnParts />
      <ActionBarPrimitive.Root hideWhenRunning>
        <ActionBarPrimitive.Copy aria-label="Copy" />
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}
function Fixture() {
  const messages = projectRuntimeMessages(
    transport.events,
    undefined,
    [],
    transport.stoppedTurnId,
  );
  const runtime = useExternalStoreRuntime({
    messages,
    isRunning:
      !transport.stoppedTurnId &&
      logicalTurnRunning(transport.events, messages, transport.turnState),
    onNew: async () => {},
    convertMessage: (message) => message,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>
        <ThreadPrimitive.Messages
          components={{
            UserMessage: () => null,
            AssistantMessage,
          }}
        />
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

afterEach(() => {
  cleanup();
  transport.stoppedTurnId = undefined;
  transport.commits = undefined;
});

it.each([
  [{ pending_tx_id: 1, chain_id: 8453 }, "svm", true],
  [{ pending_tx_id: 1, chain_id: 8453 }, "evm", false],
  [{ pending_tx_id: 1, cluster: "mainnet-beta" }, "evm", true],
  [{ pending_tx_id: 1, cluster: "mainnet-beta" }, "svm", false],
])("matches a staged step to commits of its own chain family (%o, %s)", (result, family, found) => {
  transport.commits = [
    {
      commit_id: "commit-1",
      stage_id: `${family}:1`,
      chain_family: family,
      state: "expired",
    },
  ];
  const items = buildTraceItems(
    [
      {
        type: "tool-call" as const,
        toolCallId: "stage",
        toolName: "stage_tx",
        args: {},
        argsText: "{}",
        result,
      },
    ],
    [],
  );
  const { container } = render(
    <WorkingTrace running={false} items={items as never} />,
  );
  const header = container.querySelector(".aui-working-trace-header")!;
  expect(!!header.querySelector('[data-motif="orbit"]')).toBe(found);
  expect(header.textContent?.includes("Worked it out")).toBe(found);
});

it("keeps both Lighter signatures and the order in one waiting trace", () => {
  transport.events = [];
  let view: ReturnType<typeof render> | undefined;
  function add(turn_id: string, event: object) {
    const sequence = transport.events.length + 1;
    transport.events = [
      ...transport.events,
      {
        turn_id,
        sequence,
        event_id: String(sequence),
        occurred_at: sequence,
        ...event,
      } as Event,
    ];
  }
  add("root", { type: "message", sender: "user", content: "Open an ETH long" });
  let commits: { commit_id: string; state: string }[] = [];
  let turn = "root";
  for (const [id, tool] of [
    ["restrict", "lighter_connect"],
    ["register", "lighter_connect"],
    ["trade", "lighter_order"],
  ]) {
    const trade = id === "trade";
    const commit = {
      commit_id: id,
      stage_id: `evm-message:${id}`,
      state: trade ? "awaiting_approval" : "needs_signature",
      review: { request: { type: "sign", executionKind: "evm_message" } },
    };
    commits = [...commits, commit];
    transport.commits = commits;
    add(turn, {
      type: "message",
      sender: "agent",
      content: "",
      message_key: id,
      tool_name: tool,
      display: {
        tier: 1,
        icon: "glyph:sign",
        title: { source: "model", running: "Preparing", done: "Prepared" },
        chips: [],
      },
      tool_result: [
        "Sign",
        JSON.stringify({ status: "pending_approval", commits: [commit] }),
      ],
    });
    add(turn, {
      type: "commit_admitted",
      operation_id: id,
      commit_id: id,
      wait: trade ? "approval" : "signature",
    });
    add(turn, { type: "turn_state_changed", state: "awaiting_action" });
    transport.turnState = "awaiting_action";
    if (!view) view = render(<Fixture />);
    else view.rerender(<Fixture />);
    expect(screen.getAllByTestId("assistant-row")).toHaveLength(1);
    expect(
      screen.getByText(
        trade ? "Waiting for your approval" : "Waiting for your signature",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    commits = commits.map((c) => ({
      ...c,
      state: trade ? "expired" : "confirmed",
    }));
    transport.commits = commits;
    view.rerender(<Fixture />);
    expect(screen.getByText("Working")).toBeTruthy();
    add(turn, { type: "turn_state_changed", state: "complete" });
    turn = "broadcast-terminal:" + id;
    add(turn, { type: "turn_state_changed", state: "processing" });
    transport.turnState = "processing";
    view.rerender(<Fixture />);
    expect(screen.getByText("Working")).toBeTruthy();
  }
  add(turn, {
    type: "message",
    sender: "agent",
    content: "Order expired.",
    message_key: turn + ":response",
  });
  add(turn, { type: "turn_state_changed", state: "complete" });
  transport.turnState = "complete";
  view!.rerender(<Fixture />);
  expect(screen.getAllByTestId("assistant-row")).toHaveLength(1);
  expect(screen.queryByText("Waiting for your signature")).toBeNull();
});

it("keeps Copy hidden and one trace active through receipts and a second-chain commit, then settles", async () => {
  transport.events = [];
  let sequence = 0;
  const append = (turn: string, event: Event) => {
    transport.events = [
      ...transport.events,
      {
        ...event,
        sequence: ++sequence,
        event_id: `event-${sequence}`,
        occurred_at: 1_735_000_000_000 + sequence,
        turn_id: turn,
      },
    ];
    if (event.type === "turn_state_changed") transport.turnState = event.state;
  };
  const state = (turn: string, value: TurnState) =>
    append(turn, {
      type: "turn_state_changed",
      state: value,
    } as Event);
  const admission = (turn: string, batch: string, chain: number) =>
    append(turn, {
      type: "message",
      sender: "agent",
      content: "",
      message_key: `${turn}:commit`,
      tool_name: "evm_commit_txs",
      tool_result: [
        "Commit",
        JSON.stringify({
          commits: [1, 2].map((id) => ({
            commit_id: `${batch}-${id}`,
            batch: { batch_id: batch },
            chain_id: chain,
          })),
        }),
      ],
    } as Event);
  const receipt = (turn: string, batch: string, id: number) =>
    append(turn, {
      type: "tool_complete",
      id: `${batch}-receipt-${id}`,
      call_id: `${batch}-call`,
      tool_name: "evm_commit_txs",
      result: {
        status: "success",
        commit_id: `${batch}-${id}`,
        identifier: { kind: "hash", value: `0x${id}` },
        pending_ids: [{ id, chain: "evm" }],
      },
    } as Event);
  append("turn-1", {
    type: "message",
    sender: "user",
    content: "Move funds across chains",
  } as Event);
  admission("turn-1", "batch-1", 1);
  state("turn-1", "complete");
  const view = render(<Fixture />);
  // One open trace throughout: it waits for the reader's signature while
  // paused and says Working while a wallet callback is processing.
  const expectOpen = (header: "Waiting for your signature" | "Working") => {
    view.rerender(<Fixture />);
    expect(screen.getAllByTestId("assistant-row")).toHaveLength(1);
    expect(screen.getAllByTestId(testIds.trace)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    expect(screen.getByText(header)).toBeTruthy();
    expect(
      screen.queryByText(
        header === "Working" ? "Waiting for your signature" : "Working",
      ),
    ).toBeNull();
  };
  expectOpen("Waiting for your signature");
  receipt("turn-1", "batch-1", 1);
  expectOpen("Waiting for your signature");
  receipt("turn-1", "batch-1", 2);
  state("broadcast-terminal:batch-1", "processing");
  expectOpen("Working");
  admission("broadcast-terminal:batch-1", "batch-2", 8453);
  state("broadcast-terminal:batch-1", "complete");
  expectOpen("Waiting for your signature");
  receipt("broadcast-terminal:batch-1", "batch-2", 1);
  receipt("broadcast-terminal:batch-1", "batch-2", 2);
  state("broadcast-terminal:batch-2", "processing");
  expectOpen("Working");
  append("broadcast-terminal:batch-2", {
    type: "message",
    sender: "agent",
    content: "All steps completed.",
    message_key: "broadcast-terminal:batch-2:response",
    is_streaming: false,
  } as Event);
  state("broadcast-terminal:batch-2", "complete");
  view.rerender(<Fixture />);
  expect(screen.getAllByTestId("assistant-row")).toHaveLength(1);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy(),
  );
  expect(screen.queryByText("Working")).toBeNull();
  expect(screen.getByText(/Worked/)).toBeTruthy();
  expect(screen.getByText("All steps completed.")).toBeTruthy();
});

it("renders acknowledged Stop from projected status before the terminal page arrives", async () => {
  transport.events = [
    {
      type: "message",
      sender: "user",
      content: "Explain",
      message_key: "request",
    },
    { type: "turn_state_changed", state: "processing" },
    {
      type: "tool_update",
      id: "search-update",
      call_id: "search-call",
      tool_name: "web_search",
      result: { stage: "started", message: "Checking sources" },
    },
    {
      type: "message",
      sender: "agent",
      content: "Partial answer",
      message_key: "partial",
      is_streaming: true,
    },
  ].map((event, index) => ({
    ...event,
    turn_id: "turn-stop",
    event_id: `stop-${index}`,
    sequence: index + 1,
    occurred_at: index + 1,
  })) as Event[];
  transport.turnState = "interrupted";
  transport.stoppedTurnId = "turn-stop";
  render(<Fixture />);
  await waitFor(() => expect(screen.getByText(/^Stopped/)).toBeInTheDocument());
  expect(screen.queryByText("Working")).not.toBeInTheDocument();
  expect(transport.events.at(-1)?.type).toBe("message");
});

it.each([
  { state: "interrupted", label: "Stopped", otherLabel: "Failed" },
  { state: "failed", label: "Failed", otherLabel: "Stopped" },
])(
  "keeps an older $state trace truthful while a later turn runs and completes",
  async ({ state, label, otherLabel }) => {
    transport.events = [
      {
        type: "message",
        sender: "user",
        content: "First question",
        message_key: "first",
      },
      { type: "turn_state_changed", state: "processing" },
      {
        type: "tool_update",
        id: "first-update",
        call_id: "first-call",
        tool_name: "web_search",
        result: { stage: "started", message: "First search" },
      },
      { type: "turn_state_changed", state },
      {
        type: "message",
        sender: "user",
        content: "Second question",
        message_key: "second",
      },
      { type: "turn_state_changed", state: "processing" },
      {
        type: "tool_update",
        id: "second-update",
        call_id: "second-call",
        tool_name: "web_search",
        result: { stage: "started", message: "Second search" },
      },
    ].map((event, index) => ({
      ...event,
      turn_id: index < 4 ? "first-turn" : "second-turn",
      event_id: `history-${index}`,
      sequence: index + 1,
      occurred_at: index + 1,
    })) as Event[];
    transport.turnState = "processing";
    const view = render(<Fixture />);
    const statusLabel = new RegExp(`^${label}`);
    await waitFor(() =>
      expect(screen.getByText(statusLabel)).toBeInTheDocument(),
    );
    expect(
      screen.queryByText(new RegExp(`^${otherLabel}`)),
    ).not.toBeInTheDocument();
    if (state === "failed")
      expect(
        screen.getByText("This run failed before it could finish."),
      ).toBeInTheDocument();
    expect(screen.getByText("Working")).toBeInTheDocument();
    expect(screen.getAllByTestId("assistant-row")).toHaveLength(2);

    transport.events = [
      ...transport.events,
      {
        type: "turn_state_changed",
        state: "complete",
        turn_id: "second-turn",
        event_id: "history-complete",
        sequence: 8,
        occurred_at: 8,
      } as Event,
    ];
    transport.turnState = "complete";
    view.rerender(<Fixture />);
    await waitFor(() =>
      expect(screen.getByText(/^Worked/)).toBeInTheDocument(),
    );
    expect(screen.getByText(statusLabel)).toBeInTheDocument();
    expect(
      screen.queryByText(new RegExp(`^${otherLabel}`)),
    ).not.toBeInTheDocument();
  },
);

it("previews only a linked, confirmed swap using the two receipt amounts after an approval", async () => {
  const approvalUrl = "https://basescan.org/tx/0x" + "2".repeat(64);
  const url = "https://basescan.org/tx/0x" + "1".repeat(64);
  const from = "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2";
  const to = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
  const amount = (
    direction: string,
    address: string,
    symbol: string,
    whole: string,
  ) => ({
    kind: "amount",
    chain: "eip155:8453",
    direction,
    address,
    symbol,
    whole,
    vouched: true,
    label: whole + " " + symbol,
    amount: whole,
    icon: "token:" + symbol.toLowerCase(),
  });
  const result = {
    kind: "moved",
    chip: amount("out", from, "USDT", "0.049952"),
    received: amount("in", to, "USDC", "0.04974"),
  };
  const replay = (linked: boolean, status: string, target = to) => {
    transport.turnState = "complete";
    transport.events = [
      { type: "message", sender: "user", content: "Swap my USDT on Base" },
      {
        type: "message",
        sender: "agent",
        content: "",
        message_key: "prepare",
        tool_name: "swap_prepare",
        tool_result: [
          "Swap",
          JSON.stringify({
            chain_id: 8453,
            pending_tx_ids: [1, 2],
            from_token: { address: from },
            to_token: { address: target },
          }),
        ],
      },
      {
        type: "message",
        sender: "agent",
        content: "",
        message_key: "send",
        tool_call_id: "commit",
        tool_name: "evm_commit_txs",
        tool_result: [
          "Commit",
          JSON.stringify({
            commits: [1, 2].map((id) => ({
              commit_id: "tx-" + id,
              batch: { batch_id: "pair" },
              chain_id: 8453,
            })),
          }),
        ],
      },
      { type: "turn_state_changed", state: "complete" },
      {
        type: "tool_complete",
        id: "approval",
        call_id: "commit",
        tool_name: "evm_commit_txs",
        result: {
          status: "success",
          commit_id: "tx-1",
          chain_ref: "8453",
          transaction_url: approvalUrl,
          effects: {
            approvals: [{ asset: from, amount: "0.049952", symbol: "FAKE" }],
          },
          pending_ids: [{ id: 1, chain: "evm" }],
        },
      },
      {
        type: "tool_complete",
        id: "swap",
        call_id: "commit",
        tool_name: "evm_commit_txs",
        result: {
          status,
          chain_ref: "8453",
          commit_id: "tx-2",
          transaction_url: url,
          effects: { gas: { native_cost: "0.0000019158555", symbol: "ETH" } },
          pending_ids: [{ id: 2, chain: "evm" }],
        },
        display: {
          title: "Signed",
          icon: "glyph:sign",
          tier: 0,
          chips: [],
          result,
        },
      },
      { type: "turn_state_changed", state: "processing" },
      {
        type: "message",
        sender: "agent",
        content:
          "Swap complete." +
          (linked
            ? "\n\n[Base swap](" +
              url +
              ") · [USDT approval](" +
              approvalUrl +
              ")"
            : ""),
        message_key: "broadcast-terminal:pair:response",
        is_streaming: false,
      },
      { type: "turn_state_changed", state: "complete" },
    ].map((event, i) => ({
      ...event,
      sequence: i + 1,
      event_id: "swap-" + i,
      occurred_at: i + 1,
      turn_id: i < 6 ? "original" : "broadcast-terminal:pair",
    })) as Event[];
    return render(<Fixture />);
  };
  const unlinked = replay(false, "success");
  expect(screen.queryByRole("link", { name: /Base swap/ })).toBeNull();
  unlinked.unmount();
  for (const [status, target] of [
    ["failed", to],
    ["success", from],
  ] as const) {
    const rendered = replay(true, status, target);
    fireEvent.pointerEnter(
      await screen.findByRole("link", { name: /Base swap/ }),
      { pointerType: "mouse" },
    );
    const detail = await screen.findByRole("dialog");
    expect(detail).not.toHaveTextContent("USDC received");
    if (status === "failed") expect(detail).not.toHaveTextContent("Confirmed");
    rendered.unmount();
  }
  const approvalReplay = replay(true, "success");
  fireEvent.pointerEnter(
    await screen.findByRole("link", { name: /USDT approval/ }),
    { pointerType: "mouse" },
  );
  const approval = await screen.findByRole("dialog");
  expect(approval).toHaveTextContent("Token approval");
  expect(approval).not.toHaveTextContent(/FAKE|USDC received/);
  const history = (href: string, commitId: string) =>
    linkedReceipt(transport.events, href, "eip155:8453", { commitId });
  expect(history(approvalUrl, "tx-1")?.approval).toEqual({
    address: from,
    whole: "0.049952",
  });
  expect(history(url, "tx-2")).toMatchObject({
    swap: { received: { symbol: "USDC" } },
    at: 6,
    fee: "0.0000019158555 ETH",
  });
  expect(history(approvalUrl, "tx-2")).toBeUndefined();
  approvalReplay.unmount();
  replay(true, "success");
  const link = await screen.findByRole("link", { name: /Base swap/ });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.pointerEnter(link, { pointerType: "mouse" });
  const card = await screen.findByRole("dialog");
  expect(card).toHaveTextContent("0.049952");
  expect(card).toHaveTextContent("0.04974");
  expect(card).toHaveTextContent("Base");
  expect(card).toHaveTextContent("Confirmed");
  expect(card).toHaveTextContent("USDC received");
});
