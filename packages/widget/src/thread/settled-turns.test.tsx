import { createContext, useContext } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import type { Event } from "@aomi-labs/client";
import {
  createMessageSharer,
  projectRuntimeMessages,
} from "../../../react/src/runtime/message-projection";

const { transport, trace } = vi.hoisted(() => ({
  transport: { events: [] as Event[], turnState: "complete" },
  trace: vi.fn((_: { viewKey?: string }) => null),
}));
vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  // As in the app, every row hears every update.
  useOptionalAomiRuntime: () => useContext(Runtime),
  useThreadTaskRuns: () => ({}),
}));
vi.mock("./working-trace", () => ({
  WorkingTrace: trace,
  RenderedText: () => null,
}));
import { AssistantTurnParts } from "./assistant-turn-parts";

const Runtime = createContext<object | null>(null);

function AssistantMessage() {
  return (
    <MessagePrimitive.Root>
      <AssistantTurnParts />
    </MessagePrimitive.Root>
  );
}
const components = { UserMessage: () => null, AssistantMessage };
const share = createMessageSharer();
// One function, as in the runtime: a new one drops every converted message.
const same = (message: ThreadMessageLike) => message;
function Fixture() {
  const runtime = useExternalStoreRuntime({
    messages: share(projectRuntimeMessages(transport.events)),
    isRunning: false,
    onNew: async () => {},
    convertMessage: same,
  });
  return (
    <Runtime.Provider value={{ ...transport }}>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root>
          <ThreadPrimitive.Messages components={components} />
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </Runtime.Provider>
  );
}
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
const step = (turn: string, call: string) =>
  add(turn, {
    type: "tool_complete",
    id: call,
    call_id: call,
    tool_name: "get_balance",
    result: { balance: "1" },
  });
const drawn = (turn: string) =>
  trace.mock.calls.filter(([{ viewKey }]) => viewKey?.includes(turn)).length;

afterEach(cleanup);

it("does not draw a finished turn again while a later one works", () => {
  for (const turn of ["first", "second"]) {
    add(turn, { type: "message", sender: "user", content: turn });
    add(turn, { type: "turn_state_changed", state: "processing" });
    step(turn, `${turn}-call`);
    if (turn === "first")
      add(turn, { type: "turn_state_changed", state: "complete" });
  }
  transport.turnState = "processing";
  const view = render(<Fixture />);
  const [first, second] = [drawn("first"), drawn("second")];
  expect(first).toBeGreaterThan(0);

  step("second", "another-call");
  view.rerender(<Fixture />);
  expect(drawn("second")).toBeGreaterThan(second);
  expect(drawn("first")).toBe(first);

  // Its own news still reaches it.
  step("first", "late-call");
  view.rerender(<Fixture />);
  expect(drawn("first")).toBeGreaterThan(first);
});
