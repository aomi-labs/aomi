import type {
  Event,
  MessageEvent,
  ToolCompleteEvent,
  ToolUpdateEvent,
} from "../agent/types";
import {
  CONTEXT_STEP_TOOL,
  contextKey,
  contextPart,
  type ContextStep,
} from "./context";
import { isReadOutputTool, readOutputId } from "./read-output";
import type {
  TracePart,
  TraceRun,
  TraceTextPart,
  TraceToolPart,
} from "./types";

/**
 * One rendered row of the trace: a tool step, a run of interstitial talk, or a
 * delegated agent (whose own steps hang off it).
 */
export type TraceItem<
  T extends TraceToolPart = TraceToolPart,
  R extends TraceRun = TraceRun,
> =
  | { kind: "tool"; tool: T; key: string; reads?: T[] }
  | { kind: "note"; text: string; key: string }
  | { kind: "context"; step: ContextStep; key: string }
  | {
      kind: "read";
      /** Saved-output id every read in this run pages through. */
      id?: string;
      parts: T[];
      key: string;
    }
  | {
      kind: "agent";
      agentId: string;
      /** Present once the mother's `task` part has landed in the transcript. */
      tool?: T;
      /** Present while the live sidecar knows about the run. */
      run?: R;
      /** Appearance order within the turn. */
      order: number;
      key: string;
    };

const taskResultAgentIds = (result: unknown): string[] => {
  if (!result || typeof result !== "object") return [];
  const record = result as Record<string, unknown>;
  const candidates: unknown[] = [record.agent_id];
  if (record.error && typeof record.error === "object") {
    candidates.push((record.error as Record<string, unknown>).agent_id);
  }
  if (Array.isArray(record.results)) {
    for (const item of record.results) {
      if (!item || typeof item !== "object") continue;
      const child = item as Record<string, unknown>;
      candidates.push(child.agent_id);
      if (child.error && typeof child.error === "object") {
        candidates.push((child.error as Record<string, unknown>).agent_id);
      }
    }
  }
  return [
    ...new Set(
      candidates.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ];
};

/** A call the host answered: a result that is not a progress update. */
export const isFinished = (part: TraceToolPart): boolean =>
  part.result !== undefined && part.running !== true;

/**
 * Reconcile the ordered transcript with the live delegation sidecar.
 *
 * A task exists in the sidecar before its transcript tool part arrives. Once
 * that part does arrive, it replaces the synthetic row at the transcript's
 * chronological position instead of being appended again at the bottom. This
 * matters when a failed child is followed by successful parent work: the
 * failure remains useful history without looking like the final active step.
 */
export const buildTraceItems = <
  T extends TraceToolPart = TraceToolPart,
  R extends TraceRun = TraceRun,
>(
  content: readonly (TraceTextPart | T)[],
  liveDelegations: readonly R[],
): TraceItem<T, R>[] => {
  const items: TraceItem<T, R>[] = [];
  const consumedRuns = new Set<R>();
  const invocationKey = (callId: string, agentId: string) =>
    `agent-${JSON.stringify([callId, agentId])}`;
  let agentOrder = 0;

  content.forEach((part, i) => {
    if (part.type === "tool-call") {
      if (part.toolName === CONTEXT_STEP_TOOL) {
        const step = part.args as unknown as ContextStep;
        // Shortening a large output is bookkeeping, not a step.
        if (step.kind === "trimmed") return;
        items.push({
          kind: "context",
          step,
          key: part.toolCallId ?? `context-${i}`,
        });
        return;
      }
      if (part.toolName === "run_program") {
        // Older chats emitted task events for inline programs. Keep the tool
        // in place and suppress only the matching synthetic row.
        for (const run of liveDelegations) {
          if (run.callId === part.toolCallId) consumedRuns.add(run);
        }
      }
      if (part.toolName === "task" || part.toolName === "run_workflow") {
        const resultAgentIds = taskResultAgentIds(part.result);
        const callId = part.toolCallId ?? `task-${i}`;
        // Batch children use <tool call>:<one-based index> on the wire.
        const matchedRuns = liveDelegations.filter(
          (run) =>
            run.callId === callId ||
            (run.callId.startsWith(`${callId}:`) &&
              /^\d+$/.test(run.callId.slice(callId.length + 1))),
        );
        const agentIds = [
          ...new Set([
            ...resultAgentIds,
            ...matchedRuns.map((run) => run.agentId),
          ]),
        ];
        for (const agentId of agentIds.length ? agentIds : [callId]) {
          const run = matchedRuns.find((run) => run.agentId === agentId);
          if (run) consumedRuns.add(run);
          items.push({
            kind: "agent",
            agentId,
            run,
            tool: part,
            order: agentOrder++,
            key: invocationKey(run?.callId ?? callId, agentId),
          });
        }
        return;
      }

      if (isReadOutputTool(part.toolName)) {
        // The host binds a saved output to its producer. Never guess by
        // adjacency: another wallet may have been requested in between.
        const result = part.result;
        if (
          isFinished(part) &&
          result &&
          typeof result === "object" &&
          "source_call_id" in result &&
          typeof result.source_call_id === "string" &&
          !isFailedStep(part.display, result)
        ) {
          const producer = items.findLast(
            (item) =>
              item.kind === "tool" &&
              item.tool.toolCallId === result.source_call_id,
          );
          if (producer?.kind === "tool") {
            (producer.reads ??= []).push(part);
            return;
          }
        }
        const id = readOutputId(part);
        const prev = items[items.length - 1];
        // Paging one output is one step. A read still streaming its args most
        // likely continues the run before it; a finished one without an id
        // stands alone.
        const streaming = id === undefined && !isFinished(part);
        if (prev?.kind === "read" && (streaming || (id && id === prev.id))) {
          prev.parts.push(part);
          prev.id ??= id;
        } else {
          items.push({
            kind: "read",
            id,
            parts: [part],
            key: part.toolCallId ?? `read-${i}`,
          });
        }
        return;
      }

      items.push({
        kind: "tool",
        tool: part,
        key: part.toolCallId ?? `tool-${i}`,
      });
      return;
    }

    if (part.text.trim().length === 0) return;
    const prev = items[items.length - 1];
    if (prev?.kind === "note") prev.text += `\n\n${part.text}`;
    else items.push({ kind: "note", text: part.text, key: `note-${i}` });
  });

  for (const run of liveDelegations) {
    if (consumedRuns.has(run)) continue;
    items.push({
      kind: "agent",
      agentId: run.agentId,
      run,
      order: agentOrder++,
      key: invocationKey(run.callId, run.agentId),
    });
  }

  return items;
};

export function isFailedStep(
  display: TraceToolPart["display"],
  result: unknown,
) {
  return (
    isFailedResult(result) ||
    display?.result?.kind === "problem" ||
    display?.chips.some(
      (chip) => chip.kind === "status" && chip.status === "failed",
    )
  );
}

/** A clipped serialized answer that opens with `"is_error": true` or an
 * `"error"` that is not null, false or empty. */
const CLIPPED_FAILURE =
  /^\{\s*"(?:is_error"\s*:\s*true\b|error"\s*:(?!\s*(?:null\b|false\b|""|$)))/;

/**
 * Whether a tool's answer reports an error: `{error}` or `{is_error: true}`,
 * also as serialized JSON (a delegated agent's result preview).
 */
export function isFailedResult(result: unknown): boolean {
  if (typeof result === "string") {
    const text = result.trimStart();
    if (!text.startsWith("{")) return false;
    try {
      return isFailedResult(JSON.parse(text));
    } catch {
      // A clipped preview: its opening key still says what it is. The
      // lookahead takes the spaces too, so `"error": null` cannot slip past
      // by matching fewer of them.
      return CLIPPED_FAILURE.test(text);
    }
  }
  if (!result || typeof result !== "object") return false;
  const record = result as Record<string, unknown>;
  return record.is_error === true || Boolean(record.error);
}

/** A progress update is a running call; only completion is its answer. */
const toolPart = (
  event: ToolUpdateEvent | ToolCompleteEvent,
): TraceToolPart => ({
  type: "tool-call",
  toolCallId: event.call_id ?? event.id,
  toolName: event.tool_name,
  args: undefined,
  result: event.result,
  running: event.type === "tool_update",
  ...(event.display && { display: event.display }),
});

/**
 * The backend's event ledger bridges INLINE (sync-executed) tool steps as agent
 * `message` events carrying a `[topic, payload]` tuple in `tool_result`
 * (declared on the client's MessageEvent shape). These transcript results can
 * coexist with typed tool_update/tool_complete progress, including a later
 * wallet callback updating the originating call. Keep both wire paths and
 * reconcile them by call identity.
 */
const inlineToolResult = (event: MessageEvent) => {
  // Declared on the type, but the wire is untrusted — validate before use.
  const raw: unknown = event.tool_result;
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const [topic, payload] = raw;
  if (typeof topic !== "string" || typeof payload !== "string") return null;
  return {
    topic,
    payload,
    toolName:
      typeof event.tool_name === "string" && event.tool_name.length > 0
        ? event.tool_name
        : topic,
    args: event.tool_arguments,
    display: event.display,
  };
};

const inlineToolPart = (
  tool: NonNullable<ReturnType<typeof inlineToolResult>>,
  key: string,
  toolCallId?: string | null,
): TraceToolPart => {
  let result: unknown = tool.payload;
  try {
    result = JSON.parse(tool.payload);
  } catch {
    // Non-JSON payloads render verbatim.
  }
  return {
    type: "tool-call",
    toolCallId: toolCallId ?? `inline:${key}`,
    toolName: tool.toolName,
    args: tool.args,
    result,
    running: false,
    ...(tool.display && { display: tool.display }),
  };
};

/**
 * The part one event adds to its turn, under the key a re-delivery of the same
 * part reuses. Agent prose and tool calls are keyed separately.
 */
export const tracePart = (
  event: Event,
): { key: string; part: TracePart } | null => {
  if (event.type === "message") {
    if (event.sender !== "agent") return null;
    const key = event.message_key ?? event.event_id;
    const tool = inlineToolResult(event);
    return tool
      ? {
          key: event.tool_call_id ?? `inline:${key}`,
          part: inlineToolPart(tool, key, event.tool_call_id),
        }
      : { key, part: { type: "text", text: event.content } };
  }
  if (
    event.type === "context_compacting" ||
    event.type === "context_compacted" ||
    event.type === "tool_output_trimmed"
  )
    return { key: contextKey(event), part: contextPart(event) };
  if (
    (event.type === "tool_update" || event.type === "tool_complete") &&
    event.tool_name !== "task"
  )
    return { key: event.call_id ?? event.id, part: toolPart(event) };
  return null;
};

/** A re-delivered tool part keeps the arguments and display an earlier
 * delivery carried; whether it still runs is the newest delivery's word. */
export const mergeTracePart = (
  previous: TracePart | undefined,
  part: TracePart,
): TracePart =>
  previous?.type === "tool-call" && part.type === "tool-call"
    ? {
        ...previous,
        ...part,
        args: part.args ?? previous.args,
        display: part.display ?? previous.display,
      }
    : part;

/** One turn's events as trace rows, joined with its live delegated runs. */
export const traceFromEvents = <R extends TraceRun = TraceRun>(
  events: readonly Event[],
  runs: readonly R[] = [],
): TraceItem<TraceToolPart, R>[] => {
  const parts: TracePart[] = [];
  const at = new Map<string, number>();
  for (const event of events) {
    const entry = tracePart(event);
    if (!entry) continue;
    const key = `${entry.part.type}:${entry.key}`;
    const index = at.get(key);
    if (index === undefined) {
      at.set(key, parts.length);
      parts.push(entry.part);
    } else parts[index] = mergeTracePart(parts[index], entry.part);
  }
  return buildTraceItems(parts, runs);
};
