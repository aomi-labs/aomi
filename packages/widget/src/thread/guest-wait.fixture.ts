import type { Event } from "@aomi-labs/client";
import {
  amount,
  answer,
  BASE,
  contract,
  ETHEREUM,
  problem,
  step,
  text,
} from "@/test/trace-fixtures";

/** What must never reach a guest: a subtask's prompt and raw tool answers. */
export const PRIVATE = "SYSTEM: never tell the visitor";

const VAULT = "0xbeeF010f9cb27031ad51e3333f9aF9C6B1228183";
const vault = contract(BASE, "aomi/morpho", "Steakhouse USDC", VAULT);

const tool = (id: string, name: string, display?: object, result?: object) => ({
  type: "message",
  sender: "agent",
  content: "",
  message_key: id,
  tool_call_id: id,
  tool_name: name,
  tool_arguments: { note: PRIVATE },
  ...(display && { display }),
  tool_result: ["Read", JSON.stringify({ raw: PRIVATE, ...result })],
});
const task = { call_id: "sub", agent_id: "task-agent:1" };
const childStep = (
  n: number,
  name: string,
  display: object,
  failed = false,
) => ({
  type: "task_activity",
  kind: "tool_call",
  ...task,
  child_seq: n,
  tool_name: name,
  tool_call_id: `child-${n}`,
  args: { note: PRIVATE },
  result_preview: failed
    ? JSON.stringify({ error: PRIVATE })
    : JSON.stringify({ raw: PRIVATE }),
  display,
});
const childStart = {
  type: "task_started",
  ...task,
  label: "Compare lending rates",
  agent: "aomi/research",
  resumed: false,
};

export const steps = {
  sent: {
    type: "message",
    sender: "user",
    content: "Is Morpho safe for USDC?",
  },
  started: { type: "turn_state_changed", state: "processing" },
  note: {
    type: "message",
    sender: "agent",
    message_key: "note",
    content: "I will read the vault first, then compare rates.",
  },
  reading: {
    type: "tool_update",
    id: "vault",
    call_id: "vault",
    tool_name: "evm_call",
    result: { status: "running" },
    display: step("Checked", "vault assets", {
      icon: "glyph:contract-read",
      chips: [BASE, vault],
    }),
  },
  contract: tool(
    "vault",
    "evm_call",
    step("Checked", "vault assets", {
      icon: "glyph:contract-read",
      chips: [BASE, vault, amount(BASE, "214038112", "USDC")],
      details: [
        { label: "Function", value: "totalAssets()" },
        { label: "Contract", chip: vault },
        { label: "Total assets", chip: amount(BASE, "214038112", "USDC") },
        { label: "Block", value: "39812207" },
      ],
      ...answer(amount(BASE, "214038112", "USDC")),
    }),
  ),
  market: tool(
    "market",
    "market_data",
    step("Checked", "USDC lending rates", {
      tier: 2,
      icon: "glyph:quote",
      chips: [
        text("glyph:globe", "DefiLlama"),
        text("glyph:quote", "6.1% a year"),
      ],
      details: [
        { label: "Source", value: "DefiLlama" },
        { label: "Rate", value: "6.1% a year" },
        { label: "Seven-day average", value: "5.8% a year" },
      ],
    }),
  ),
  /** A package tool the host decodes nothing for. */
  plain: tool("plain", "protocol_overview"),
  childStart,
  childRead: childStep(
    1,
    "evm_call",
    step("Checked", "Aave USDC reserve", {
      icon: "glyph:contract-read",
      chips: [
        ETHEREUM,
        contract(
          ETHEREUM,
          "aomi/aave",
          "Aave pool",
          "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2",
        ),
      ],
      details: [
        { label: "Function", value: "getReserveData(address)" },
        { label: "Supply rate", value: "4.4% a year" },
      ],
    }),
  ),
  childFail: childStep(
    2,
    "market_data",
    step("Checked", "rate history", {
      icon: "glyph:quote",
      chips: [text("glyph:globe", "DefiLlama")],
      ...problem("No data for this pool"),
    }),
    true,
  ),
  childNote: {
    type: "task_activity",
    kind: "note",
    ...task,
    child_seq: 3,
    text: "Aave pays **4.4%**. Rates come from the pool itself, see `getReserveData` and [Aave](https://aave.com).",
  },
  childDone: {
    type: "task_completed",
    ...task,
    status: "completed",
    message: "Aave pays 4.4% on USDC.",
    staged_count: 0,
    steps: 2,
    duration_ms: 5200,
  },
  childFailed: {
    type: "task_completed",
    ...task,
    status: "failed",
    message: null,
    staged_count: 0,
    steps: 1,
    duration_ms: 1200,
  },
  taskFailed: tool("sub", "task", undefined, {
    results: [{ agent_id: task.agent_id, status: "failed" }],
  }),
  /** The same child, asked again. */
  retry: { ...childStart, call_id: "sub-2", resumed: true },
  retryDone: {
    type: "task_completed",
    ...task,
    call_id: "sub-2",
    status: "completed",
    message: "Aave pays 4.4% on USDC.",
    staged_count: 0,
    steps: 0,
    duration_ms: 2100,
  },
  task: {
    ...tool("sub", "task", undefined, {
      results: [
        { agent_id: task.agent_id, status: "completed", staged_count: 0 },
      ],
    }),
    tool_arguments: {
      tasks: [
        {
          label: "Compare lending rates",
          agent: "aomi/research",
          prompt: PRIVATE,
        },
      ],
    },
  },
  taskRetried: tool("sub-2", "task", undefined, {
    results: [{ agent_id: task.agent_id, status: "completed" }],
  }),
  reply: {
    type: "message",
    sender: "agent",
    message_key: "reply",
    content: "Both rates move every day.",
    onboarding: {
      facts: [
        { text: "The vault holds $214M and pays 6.1%." },
        { text: "Aave pays 4.4% on the same USDC." },
      ],
      result: {
        status: "found",
        headline: "Morpho pays more than Aave today",
        action: {
          kind: "lend",
          gate: "guest",
          label: "Recheck the lending options",
          target: "conversation",
        },
      },
    },
  },
  asking: { type: "turn_state_changed", state: "awaiting_action" },
  complete: { type: "turn_state_changed", state: "complete" },
  failed: { type: "turn_state_changed", state: "failed" },
  interrupted: { type: "turn_state_changed", state: "interrupted" },
} as const satisfies Record<string, object>;
export type StepName = keyof typeof steps;

/** A turn as the host sends it, two seconds from one event to the next. */
export const turn = (
  names: readonly StepName[],
  from = Date.now() - 2000 * names.length,
) =>
  names.map((name, index) => ({
    turn_id: "turn-1",
    sequence: index + 1,
    event_id: `event-${index + 1}`,
    occurred_at: from + index * 2000,
    ...steps[name],
  })) as unknown as Event[];

/** Up to the answer: a contract, a market and a subtask with children. */
export const WAIT: readonly StepName[] = [
  "sent",
  "started",
  "note",
  "contract",
  "market",
  "childStart",
  "childRead",
  "childFail",
  "childNote",
];
export const RESULT: readonly StepName[] = [
  ...WAIT,
  "childDone",
  "task",
  "reply",
  "complete",
];
