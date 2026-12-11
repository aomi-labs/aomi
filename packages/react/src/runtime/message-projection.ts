import type { ThreadMessageLike } from "@assistant-ui/react";

import {
  projectConversationEvents,
  type Action,
  type Event,
  type MessageEvent,
  type SessionSnapshot,
  type ToolCompleteEvent,
  type TurnState,
  extractCapabilityHints,
  stripCapabilityHints,
} from "@aomi-labs/client";
import {
  mergeTracePart,
  tracePart,
  type TracePart,
} from "@aomi-labs/client/trace";

import { parseTimestamp } from "./timestamp";

type MessageContentPart =
  Exclude<ThreadMessageLike["content"], string> extends readonly (infer U)[]
    ? U
    : never;

const userMessageId = (ordinal: number) => `aomi-user-${ordinal}`;

function toInboundMessage(
  msg: MessageEvent,
  /** Position in the raw list, the id fallback for a notice with no key. */
  rawIndex = 0,
): ThreadMessageLike | null {
  // Internal system records are not client-visible chat turns.
  if (msg.sender === "system") {
    return null;
  }

  // A notice explains a turn that produced no answer. It rides the durable
  // message projection precisely so the explanation survives a reload — the
  // transient `system_error` event cannot, since the backend drains it.
  if (msg.sender === "notice") {
    return {
      id: noticeMessageId(msg, rawIndex),
      role: "assistant",
      content: [{ type: "text" as const, text: msg.content ?? "" }],
      createdAt: new Date(),
      metadata: {
        custom: {
          aomiNoticeKind: "error",
          aomiNoticeTitle: "Error",
          // Why the turn stopped, e.g. `execution_active_timeout`; the UI
          // decides whether that reads as a failure or a pause.
          ...(msg.code ? { aomiNoticeCode: msg.code } : {}),
        },
      },
    };
  }

  return buildInboundMessage(msg);
}

/**
 * Id for a projected notice.
 *
 * Prefers the backend's own `message_key`, which is unique per failure. Content
 * cannot serve here — every notice carries identical copy, so two failed turns
 * in one thread would render under the same id. The index fallback covers
 * rows with no key; it is still position-stable within a projection.
 */
function noticeMessageId(msg: MessageEvent, index: number): string {
  return `aomi-notice-${msg.message_key ?? `idx-${index}`}`;
}

function buildInboundMessage(msg: MessageEvent): ThreadMessageLike | null {
  const content: MessageContentPart[] = [];
  const role: ThreadMessageLike["role"] =
    msg.sender === "user" ? "user" : "assistant";

  const messageText =
    role === "user" ? stripCapabilityHints(msg.content ?? "") : msg.content;
  const capabilityHints =
    role === "user" ? extractCapabilityHints(msg.content ?? "") : [];
  if (messageText && messageText.trim().length > 0) {
    content.push({ type: "text" as const, text: messageText });
  }

  if (content.length === 0 && role === "assistant" && !msg.is_streaming) {
    return null;
  }

  const threadMessage = {
    // A stable id keeps assistant-ui from assigning positional ids that
    // shift (and re-key the row) when earlier projections change shape.
    id: msg.message_key ?? msg.event_id,
    role,
    content: content as ThreadMessageLike["content"],
    createdAt: new Date(parseTimestamp(msg.occurred_at)),
    ...(role === "user"
      ? {
          metadata: {
            custom: {
              ...(msg.message_key
                ? { aomiUserMessageKey: msg.message_key }
                : {}),
              ...(capabilityHints.length > 0
                ? { aomiCapabilityHints: capabilityHints }
                : {}),
            },
          },
        }
      : {}),
  } satisfies ThreadMessageLike;

  return threadMessage;
}

type AssistantProjection = {
  message: ThreadMessageLike & { id: string };
  /** The backend turn; a follow-up splits it into several projections. */
  root: string;
  /** Bounds of this segment of the turn, in ms, when a follow-up split it. */
  startedAt?: number;
  closedAt?: number;
  parts: MessageContentPart[];
  textParts: Map<string, number>;
  toolParts: Map<string, number>;
  finalAnswerStartIndex?: number;
  /** Terminal sequence of the callback turn that owns the answer. */
  finalAnswerSequence?: number;
  responseMessageKey?: string;
};

/** Insert a part once per key, replacing it in place on re-delivery. */
const upsertPart = (
  projection: AssistantProjection,
  registry: Map<string, number>,
  key: string,
  part: MessageContentPart,
) => {
  const index = registry.get(key);
  if (index === undefined) {
    registry.set(key, projection.parts.length);
    projection.parts.push(part);
  } else {
    projection.parts[index] = mergeTracePart(
      projection.parts[index] as TracePart | undefined,
      part as TracePart,
    ) as MessageContentPart;
  }
};

export { CONTEXT_STEP_TOOL, type ContextStep } from "@aomi-labs/client/trace";

/** A durable commit resumes under a new backend turn id after wallet action. */
function commitContinuationOwners(
  events: readonly Event[],
): Map<string, string> {
  const owners = new Map<string, string>();
  for (const event of events) {
    if (!event.turn_id) continue;
    const toolName =
      (event.type === "message" || event.type === "tool_complete") &&
      event.tool_name?.split("::").at(-1);
    const isCommit = /^(evm|svm)_commit_(txs|tx|ix|message)$/.test(
      toolName || "",
    );
    const isInlineCommit =
      event.type === "message" && event.sender === "agent" && isCommit;
    const isTypedCommit = event.type === "tool_complete" && isCommit;
    if (!isInlineCommit && !isTypedCommit) continue;
    try {
      const raw = isInlineCommit
        ? JSON.parse((event as MessageEvent).tool_result?.[1] ?? "null")
        : (event as ToolCompleteEvent).result;
      if (!raw || typeof raw !== "object") continue;
      const result = raw as {
        commits?: unknown;
        commit_id?: unknown;
        batch?: { batch_id?: unknown };
        status?: unknown;
      };
      // A terminal wallet receipt reuses the commit tool name and carries a
      // member commit_id, but only the accepting event starts a continuation.
      const commits = Array.isArray(result.commits)
        ? result.commits
        : result.status === undefined ||
            result.status === "pending_approval" ||
            result.status === "commit_staged"
          ? [result]
          : [];
      for (const entry of commits) {
        if (!entry || typeof entry !== "object") continue;
        const commit = entry as {
          commit_id?: unknown;
          batch?: { batch_id?: unknown };
        };
        const operationId = commit.batch?.batch_id ?? commit.commit_id;
        if (typeof operationId === "string" && operationId.length > 0) {
          const callbackTurn = `broadcast-terminal:${operationId}`;
          if (!owners.has(callbackTurn))
            owners.set(callbackTurn, event.turn_id);
        }
      }
    } catch {
      // A failed or malformed tool has no continuation to group.
    }
  }
  return owners;
}

/** Pending Actions of the visible conversation. An Edit or Rerun hides the
 * Action events of the turns it replaced, so their Actions go with them. */
export function conversationPendingActions(
  pending: Action[],
  events: readonly Event[],
): Action[] {
  const visible = new Set(
    events.flatMap((event) => (event.type === "action" ? [event.id] : [])),
  );
  const kept = pending.filter((action) => visible.has(action.id));
  return kept.length === pending.length ? pending : kept;
}

/** Commits made in turns an Edit or Rerun removed leave with those turns,
 * unless they went out: a sent transaction happened and stays in History.
 * A commit's maker is the first tool result in the ledger that names it;
 * commits no chat tool made (Pipeline, scheduled runs) stay. */
export function conversationCommits<T extends { commit_id: string }>(
  commits: readonly T[],
  ledger: readonly Event[],
): readonly T[] {
  const removed = new Set(
    ledger.flatMap((event) =>
      event.type === "branch" ? event.removed_turn_ids : [],
    ),
  );
  if (removed.size === 0 || commits.length === 0) return commits;
  const placed = new Set<string>();
  const hidden = new Set<string>();
  for (const event of ledger) {
    if (event.type !== "message" || !event.tool_result) continue;
    const text = event.tool_result[1];
    for (const { commit_id: id } of commits) {
      if (placed.has(id) || !text.includes(id)) continue;
      placed.add(id);
      if (event.turn_id && removed.has(event.turn_id)) hidden.add(id);
    }
  }
  for (const commit of commits)
    if (wentOut(commit)) hidden.delete(commit.commit_id);
  return hidden.size === 0
    ? commits
    : commits.filter((commit) => !hidden.has(commit.commit_id));
}

/**
 * The removed turns' tool steps behind commits that went out: the step that
 * made each commit and the stage steps it signed. Unsent staged work of
 * those turns stays removed.
 */
export function retainedActivityEvents(
  commits: readonly object[],
  ledger: readonly Event[],
): readonly Event[] {
  const removed = new Set(
    ledger.flatMap((event) =>
      event.type === "branch" ? event.removed_turn_ids : [],
    ),
  );
  if (removed.size === 0) return [];
  const sent = commits.filter(wentOut) as {
    commit_id: string;
    chain_family?: string;
    stage_id?: string;
    batch?: {
      sources?: { chain_family?: string; source_id?: unknown }[];
    } | null;
  }[];
  if (sent.length === 0) return [];
  const stages = new Set<string>();
  for (const commit of sent) {
    if (commit.stage_id) stages.add(commit.stage_id);
    for (const source of commit.batch?.sources ?? [])
      stages.add(
        `${source.chain_family ?? commit.chain_family}:${String(source.source_id)}`,
      );
  }
  return ledger.filter((event) => {
    if (event.type !== "message" || !event.tool_result) return false;
    if (!event.turn_id || !removed.has(event.turn_id)) return false;
    const text = event.tool_result[1];
    if (sent.some((commit) => text.includes(commit.commit_id))) return true;
    try {
      const result = JSON.parse(text) as Record<string, unknown>;
      const id = result.pending_tx_id;
      if (id == null) return false;
      const family =
        typeof result.cluster === "string" || result.chain_family === "svm"
          ? "svm"
          : "evm";
      return stages.has(`${family}:${String(id)}`);
    } catch {
      return false;
    }
  });
}

/** Signed and handed to the chain (or past it): it has a hash or a state
 * that only a sent transaction reaches. */
function wentOut(commit: object): boolean {
  const view = commit as {
    state?: unknown;
    transaction_id?: unknown;
    wallet_attempt?: { transaction_id?: unknown } | null;
  };
  return (
    Boolean(view.transaction_id || view.wallet_attempt?.transaction_id) ||
    view.state === "awaiting_broadcast" ||
    view.state === "submitted" ||
    view.state === "confirmed"
  );
}

/** The logical turn stays open while its wallet callback has not finished. */
export function walletContinuationPending(
  continuationTurnIds: readonly string[],
  events: readonly Event[],
): boolean {
  return continuationTurnIds.some((callbackId) => {
    const callbackState = events.findLast(
      (candidate) =>
        candidate.type === "turn_state_changed" &&
        candidate.turn_id === callbackId,
    );
    return !(
      callbackState?.type === "turn_state_changed" &&
      ["complete", "failed", "interrupted"].includes(callbackState.state)
    );
  });
}

/** Assistant UI's running state for the latest logical message. */
export function logicalTurnRunning(
  events: readonly Event[],
  messages: readonly ThreadMessageLike[],
  turnState?: TurnState,
  isSubmitting = false,
  pendingUserMessage?: string,
): boolean {
  events = projectConversationEvents(events);
  // An accepted start can precede its durable user event in a later page.
  if (isSubmitting || pendingUserMessage) return true;
  // A late callback completion belongs to its original operation. It must
  // neither stop a newer user turn nor let a stale global state keep Stop on
  // a logical operation whose own durable callback has already completed.
  const latestUserTurn = events.findLast(
    (event) => event.type === "message" && event.sender === "user",
  )?.turn_id;
  const ownState = latestUserTurn
    ? events.findLast(
        (event) =>
          event.type === "turn_state_changed" &&
          event.turn_id === latestUserTurn,
      )
    : undefined;
  const state =
    ownState?.type === "turn_state_changed" ? ownState.state : turnState;
  const latestMessage = latestUserTurn
    ? messages.find((message) => message.id === `turn:${latestUserTurn}`)
    : messages.at(-1);
  const continuationTurnIds =
    latestMessage?.role === "assistant"
      ? (
          latestMessage.metadata?.custom as
            | { aomiContinuationTurnIds?: string[] }
            | undefined
        )?.aomiContinuationTurnIds
      : undefined;
  return (
    state === "processing" ||
    state === "awaiting_action" ||
    walletContinuationPending(continuationTurnIds ?? [], events)
  );
}

/** Walk callback ancestry without allowing malformed cycles to merge turns. */
function rootTurn(turnId: string, owners: ReadonlyMap<string, string>): string {
  let current = turnId;
  const seen = new Set<string>();
  while (true) {
    const parent = owners.get(current);
    if (parent === undefined) return current;
    if (seen.has(current)) return turnId;
    seen.add(current);
    current = parent;
  }
}

/**
 * Pure Assistant UI projection over the ordered event ledger the server sent.
 * Messages and tool parts are grouped by backend turn identity; no transcript
 * or lifecycle state is stored outside ClientSession.
 */
export function projectAssistantMessages(
  events: readonly Event[],
): ThreadMessageLike[] {
  return projectVisibleEvents(projectConversationEvents(events));
}

function projectVisibleEvents(
  events: readonly Event[],
  initialUserOrdinal = 0,
): ThreadMessageLike[] {
  const output: Array<ThreadMessageLike | AssistantProjection> = [];
  const assistantTurns = new Map<string, AssistantProjection>();
  const terminalTurns = new Map<
    string,
    { state: TurnState; sequence: number }
  >();
  for (const event of events) {
    if (event.type === "turn_state_changed" && event.turn_id) {
      terminalTurns.set(event.turn_id, {
        state: event.state,
        sequence: event.sequence,
      });
    }
  }
  const standaloneMessages = new Map<string, number>();
  // Follow-ups seen per turn: each starts a new segment below it.
  const segments = new Map<string, { count: number; at: number }>();
  const segmentKey = (root: string) => {
    const count = segments.get(root)?.count;
    return count ? `${root}#${count}` : root;
  };
  // The notice code that ended each turn, so its trace can drop the generic
  // failure line when the notice already explains what happened.
  const noticeCodes = new Map<string, string>();
  let userMessageOrdinal = initialUserOrdinal;
  let legacyTurnKey = `legacy:${events[0]?.event_id ?? "empty"}`;
  const continuationOwners = commitContinuationOwners(events);
  const continuationTurnIds = new Map<string, string[]>();
  const parentsWithCallbacks = new Set(continuationOwners.values());
  for (const callbackTurn of continuationOwners.keys()) {
    const root = rootTurn(callbackTurn, continuationOwners);
    if (root === callbackTurn) continue;
    const siblings = continuationTurnIds.get(root) ?? [];
    siblings.push(callbackTurn);
    continuationTurnIds.set(root, siblings);
  }
  const wireTurnKeys = events.map((event) => {
    if (event.type === "message" && event.sender === "user") {
      legacyTurnKey = `legacy:${event.event_id}`;
    }
    return event.turn_id ?? legacyTurnKey;
  });
  const turnKeys = wireTurnKeys.map((turnKey) =>
    rootTurn(turnKey, continuationOwners),
  );
  // Inline transcript results and typed progress are revisions of the same
  // persisted call, even when a wallet callback has a different wire turn.
  // A tool name alone is not identity: repeated calls must remain distinct.
  const assistantTurn = (event: Event, index: number): AssistantProjection => {
    const root = turnKeys[index]!;
    const key = segmentKey(root);
    const existing = assistantTurns.get(key);
    if (existing) return existing;
    const projection: AssistantProjection = {
      message: {
        id: `turn:${key}`,
        role: "assistant",
        content: [],
        createdAt: new Date(parseTimestamp(event.occurred_at)),
      },
      root,
      startedAt: segments.get(root)?.at,
      parts: [],
      textParts: new Map(),
      toolParts: new Map(),
    };
    assistantTurns.set(key, projection);
    output.push(projection);
    return projection;
  };

  for (const [index, event] of events.entries()) {
    if (event.type === "message") {
      if (event.sender === "system") continue;
      if (event.sender === "agent") {
        const projection = assistantTurn(event, index);
        const { key, part } = tracePart(event)!;
        if (part.type === "tool-call") {
          upsertPart(
            projection,
            projection.toolParts,
            key,
            part as MessageContentPart,
          );
        } else {
          const terminal = terminalTurns.get(event.turn_id ?? "");
          if (
            continuationOwners.has(event.turn_id ?? "") &&
            !parentsWithCallbacks.has(event.turn_id ?? "") &&
            turnKeys[index] !== event.turn_id &&
            key === `${event.turn_id}:response`
          ) {
            // Sibling callbacks (one per chain's commit) each answer. The one
            // that finished last saw every earlier result, so it is the
            // answer; the earlier ones stay in the trace.
            const finished =
              terminal?.state === "complete"
                ? terminal.sequence
                : event.sequence;
            if (finished >= (projection.finalAnswerSequence ?? -Infinity)) {
              projection.finalAnswerSequence = finished;
              projection.finalAnswerStartIndex =
                projection.textParts.get(key) ?? projection.parts.length;
            }
          }
          if (
            event.message_key &&
            event.content.trim() &&
            event.is_streaming !== true &&
            terminal?.state === "complete"
          )
            projection.responseMessageKey = event.message_key;
          upsertPart(
            projection,
            projection.textParts,
            key,
            part as MessageContentPart,
          );
        }
        continue;
      }

      if (event.sender === "notice" && event.code && event.turn_id)
        noticeCodes.set(turnKeys[index]!, event.code);
      let projected = toInboundMessage(event, output.length);
      if (!projected) continue;
      const key = event.message_key ?? event.event_id;
      const existingIndex = standaloneMessages.get(key);
      if (existingIndex === undefined) {
        if (projected.role === "user") {
          projected = { ...projected, id: userMessageId(userMessageOrdinal++) };
          // A follow-up within a turn closes the work above it.
          const root = turnKeys[index]!;
          const open = assistantTurns.get(segmentKey(root));
          if (open) {
            const at = parseTimestamp(event.occurred_at);
            open.closedAt = at;
            segments.set(root, {
              count: (segments.get(root)?.count ?? 0) + 1,
              at,
            });
          }
        }
        standaloneMessages.set(key, output.length);
        output.push(projected);
      } else {
        const previous = output[existingIndex];
        output[existingIndex] =
          projected.role === "user" && previous && !("parts" in previous)
            ? { ...projected, id: previous.id }
            : projected;
      }
      continue;
    }

    // Context steps and typed tool progress.
    const entry = tracePart(event);
    if (entry) {
      const projection = assistantTurn(event, index);
      upsertPart(
        projection,
        projection.toolParts,
        entry.key,
        entry.part as MessageContentPart,
      );
    }
  }

  return output
    .map((entry) => {
      if (!("parts" in entry)) return entry;
      const root = entry.root;
      const segmented =
        entry.message.id !== `turn:${root}` || entry.closedAt !== undefined;
      const callbackTurns = continuationTurnIds.get(root);
      const callbackTerminalStates = Object.fromEntries(
        (callbackTurns ?? []).flatMap((turnId) => {
          const state = terminalTurns.get(turnId)?.state;
          return state && ["complete", "failed", "interrupted"].includes(state)
            ? [[turnId, state]]
            : [];
        }),
      );
      return {
        ...entry.message,
        content: entry.parts as ThreadMessageLike["content"],
        ...(entry.finalAnswerStartIndex !== undefined ||
        callbackTurns ||
        entry.responseMessageKey ||
        noticeCodes.has(root) ||
        terminalTurns.has(root) ||
        segmented
          ? {
              metadata: {
                custom: {
                  ...(segmented
                    ? {
                        aomiTurnId: root,
                        aomiTraceStartedAt: entry.startedAt,
                        aomiTraceClosedAt: entry.closedAt,
                      }
                    : {}),
                  ...(terminalTurns.has(root)
                    ? { aomiTurnState: terminalTurns.get(root)!.state }
                    : {}),
                  ...(entry.responseMessageKey
                    ? { aomiResponseMessageKey: entry.responseMessageKey }
                    : {}),
                  ...(entry.finalAnswerStartIndex !== undefined
                    ? { aomiFinalAnswerStartIndex: entry.finalAnswerStartIndex }
                    : {}),
                  ...(callbackTurns
                    ? { aomiContinuationTurnIds: callbackTurns }
                    : {}),
                  ...(Object.keys(callbackTerminalStates).length
                    ? { aomiContinuationTurnStates: callbackTerminalStates }
                    : {}),
                  ...(noticeCodes.has(root)
                    ? { aomiNoticeCode: noticeCodes.get(root) }
                    : {}),
                },
              },
            }
          : {}),
      };
    })
    .filter(
      (message) =>
        typeof message.content === "string" || message.content.length > 0,
    );
}

/**
 * Keeps the previous object of every message whose projection did not change.
 * Each snapshot rebuilds every message, and assistant-ui caches conversion by
 * object identity, so without this every finished turn re-renders on every
 * runtime update. Pass a fresh sharer per chat.
 */
export function createMessageSharer() {
  let previous: readonly ThreadMessageLike[] = [];
  return (next: ThreadMessageLike[]): ThreadMessageLike[] => {
    const byId = new Map(previous.map((message) => [message.id, message]));
    const shared = next.map((message, index) => {
      const before =
        message.id === undefined ? previous[index] : byId.get(message.id);
      return before !== undefined && sameValue(before, message)
        ? before
        : message;
    });
    previous = shared;
    return shared;
  };
}

/** Structural equality for projected messages: plain data and dates. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (a instanceof Date || b instanceof Date)
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) =>
      Object.hasOwn(b, key) &&
      sameValue(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
      ),
  );
}

export type DurableRuntimeProjection = {
  visible: readonly Event[];
  storedKeys: ReadonlySet<string>;
  messages: readonly ThreadMessageLike[];
  totalUserCount: number;
  tailRoot?: string;
  prefixMessages: readonly ThreadMessageLike[];
  prefixUserCount: number;
  tailEvents: readonly Event[];
  knownRoots: ReadonlySet<string>;
  lastBaseSequence: number;
  continuationOwners: ReadonlyMap<string, string>;
  hiddenTurns: ReadonlySet<string>;
  hiddenKeys: ReadonlySet<string>;
  interruptedAtSequence: ReadonlyMap<string, number>;
};

function countUserMessages(messages: readonly ThreadMessageLike[]): number {
  let count = 0;
  for (const message of messages) {
    if (message.role === "user") count += 1;
  }
  return count;
}

function spliceLiveMessages(
  base: readonly Event[],
  liveMessages: readonly MessageEvent[],
): Event[] {
  const combined = [...base];
  for (const message of liveMessages) {
    let index = combined.findIndex((event) => {
      const runtimeSequence = event.runtime_sequence;
      if (
        event.turn_id === message.turn_id &&
        runtimeSequence !== undefined &&
        message.runtime_sequence !== undefined
      )
        return runtimeSequence > message.runtime_sequence;
      return event.sequence > message.sequence;
    });
    if (index < 0) index = combined.length;
    combined.splice(index, 0, message);
  }
  return combined;
}

/**
 * Project the durable event ledger once per durable update so live token
 * frames only re-project the active tail turn instead of the full history.
 */
export function projectDurableRuntimeState(
  events: readonly Event[],
  stoppedTurnId?: string,
  terminalTurns: SessionSnapshot["terminalTurns"] = [],
): DurableRuntimeProjection {
  const storedKeys = new Set<string>();
  const hiddenTurns = new Set<string>();
  const hiddenKeys = new Set<string>();
  const interruptedAtSequence = new Map<string, number>();
  for (const event of events) {
    if (event.type === "message" && !event.is_streaming && event.message_key) {
      storedKeys.add(event.message_key);
    } else if (event.type === "branch") {
      for (const turnId of event.removed_turn_ids) hiddenTurns.add(turnId);
      for (const key of event.removed_message_keys) hiddenKeys.add(key);
    } else if (
      event.type === "turn_state_changed" &&
      event.state === "interrupted" &&
      event.turn_id &&
      !interruptedAtSequence.has(event.turn_id)
    ) {
      interruptedAtSequence.set(event.turn_id, event.sequence);
    }
  }
  const baseVisible = projectConversationEvents(events);
  const lastBaseSequence = baseVisible.at(-1)?.sequence ?? 0;
  const visible = [...baseVisible];
  // Scoped ACKs can precede their durable events in bounded history. Retain
  // the actual outcome across newer turns, without changing the audit ledger.
  const acknowledged = new Map(
    (terminalTurns ?? []).map((turn) => [turn.turnId, turn.state]),
  );
  if (stoppedTurnId && !acknowledged.has(stoppedTurnId))
    acknowledged.set(stoppedTurnId, "interrupted");
  for (const [turnId, state] of acknowledged) {
    const latestState = visible.findLast(
      (event) =>
        event.type === "turn_state_changed" && event.turn_id === turnId,
    );
    if (
      latestState?.type === "turn_state_changed" &&
      ["complete", "failed", "interrupted"].includes(latestState.state)
    )
      continue;
    const durableTerminal = visible.findLast(
      (event) =>
        event.type === "turn_state_changed" &&
        event.turn_id === turnId &&
        ["complete", "failed", "interrupted"].includes(event.state),
    );
    visible.push({
      type: "turn_state_changed",
      event_id: `terminal-ack:${turnId}`,
      turn_id: turnId,
      state:
        durableTerminal?.type === "turn_state_changed"
          ? durableTerminal.state
          : state,
      sequence: (visible.at(-1)?.sequence ?? 0) + 1,
      occurred_at: Date.now() / 1000,
    });
  }
  // The Stopped trace already says a user's own Stop ended the turn; the
  // interrupt notice is for runs something else interrupted.
  const userStopped = new Set(
    (terminalTurns ?? [])
      .filter((t) => t.state === "interrupted")
      .map((t) => t.turnId),
  );
  const filteredVisible = visible.filter(
    (event) =>
      !(
        event.type === "message" &&
        event.sender === "notice" &&
        event.code === "execution_interrupted" &&
        userStopped.has(event.turn_id ?? "")
      ),
  );
  const continuationOwners = commitContinuationOwners(filteredVisible);
  const messages = projectVisibleEvents(filteredVisible);
  const totalUserCount = countUserMessages(messages);
  const knownRoots = new Set<string>();
  for (const event of filteredVisible) {
    if (event.turn_id) {
      knownRoots.add(rootTurn(event.turn_id, continuationOwners));
    }
  }
  let tailRoot: string | undefined;
  let prefixMessages: readonly ThreadMessageLike[] = messages;
  let prefixUserCount = totalUserCount;
  let tailEvents: readonly Event[] = [];
  const lastTurnId = filteredVisible.at(-1)?.turn_id;
  if (lastTurnId) {
    const candidateRoot = rootTurn(lastTurnId, continuationOwners);
    let tailStart = filteredVisible.length;
    while (tailStart > 0) {
      const turnId = filteredVisible[tailStart - 1]!.turn_id;
      if (!turnId || rootTurn(turnId, continuationOwners) !== candidateRoot)
        break;
      tailStart -= 1;
    }
    const contiguous =
      tailStart < filteredVisible.length &&
      filteredVisible
        .slice(0, tailStart)
        .every(
          (event) =>
            !event.turn_id ||
            rootTurn(event.turn_id, continuationOwners) !== candidateRoot,
        );
    if (contiguous) {
      tailRoot = candidateRoot;
      tailEvents = filteredVisible.slice(tailStart);
      const tailMessages = projectVisibleEvents(tailEvents);
      const prefixCount = messages.length - tailMessages.length;
      prefixMessages = messages.slice(0, prefixCount);
      prefixUserCount = countUserMessages(prefixMessages);
    }
  }
  return {
    visible: filteredVisible,
    storedKeys,
    messages,
    totalUserCount,
    tailRoot,
    prefixMessages,
    prefixUserCount,
    tailEvents,
    knownRoots,
    lastBaseSequence,
    continuationOwners,
    hiddenTurns,
    hiddenKeys,
    interruptedAtSequence,
  };
}

/**
 * Overlay live streaming drafts and optimistic user/steer rows onto a
 * pre-projected durable state, reusing completed prefix messages by identity.
 */
export function projectLiveRuntimeMessages(
  durable: DurableRuntimeProjection,
  pendingUserMessage?: string,
  liveMessages: readonly MessageEvent[] = [],
  pendingReplacesMessageKey?: string,
  pendingSteers: readonly string[] = [],
): ThreadMessageLike[] {
  // A stored message retires its live draft. Frames and events travel on
  // different paths, so the draft can outlive it: the same key, or any draft
  // of a wallet callback turn (`:draft:<id>`, `:trace:<id>`) once that turn's
  // `:response` is stored.
  const activeLive: MessageEvent[] = [];
  for (const message of liveMessages) {
    const key = message.message_key ?? "";
    const turn = message.turn_id ?? "";
    if (
      durable.storedKeys.has(key) ||
      (turn !== "" &&
        key.startsWith(`${turn}:`) &&
        durable.storedKeys.has(`${turn}:response`)) ||
      durable.hiddenKeys.has(key) ||
      (turn !== "" && durable.hiddenTurns.has(turn))
    )
      continue;
    const interruptedAt = turn
      ? durable.interruptedAtSequence.get(turn)
      : undefined;
    if (
      message.is_streaming &&
      interruptedAt !== undefined &&
      message.sequence >= interruptedAt
    )
      continue;
    activeLive.push(message);
  }

  let projected: ThreadMessageLike[];
  if (activeLive.length === 0) {
    projected = [...durable.messages];
  } else if (
    durable.tailRoot !== undefined &&
    activeLive.every(
      (message) =>
        Boolean(message.turn_id) &&
        rootTurn(message.turn_id!, durable.continuationOwners) ===
          durable.tailRoot,
    )
  ) {
    const tailWithLive = spliceLiveMessages(durable.tailEvents, activeLive);
    projected = [
      ...durable.prefixMessages,
      ...projectVisibleEvents(tailWithLive, durable.prefixUserCount),
    ];
  } else if (
    activeLive.every(
      (message) =>
        Boolean(message.turn_id) &&
        message.sequence >= durable.lastBaseSequence &&
        !durable.knownRoots.has(
          rootTurn(message.turn_id!, durable.continuationOwners),
        ),
    )
  ) {
    projected = [
      ...durable.messages,
      ...projectVisibleEvents(
        spliceLiveMessages([], activeLive),
        durable.totalUserCount,
      ),
    ];
  } else {
    projected = projectVisibleEvents(
      spliceLiveMessages(durable.visible, activeLive),
    );
  }

  const pending = [...pendingSteers];
  if (pendingUserMessage !== undefined) {
    // Edit and Rerun replace the conversation from this user message onward.
    const replaced = projected.findIndex(
      (message) =>
        message.role === "user" &&
        message.metadata?.custom?.aomiUserMessageKey ===
          pendingReplacesMessageKey,
    );
    if (pendingReplacesMessageKey && replaced >= 0) projected.length = replaced;
    pending.unshift(pendingUserMessage);
  }
  let userMessageOrdinal = countUserMessages(projected);
  for (const text of pending) {
    const capabilityHints = extractCapabilityHints(text);
    projected.push({
      id: userMessageId(userMessageOrdinal++),
      role: "user",
      content: [{ type: "text", text: stripCapabilityHints(text) }],
      createdAt: new Date(),
      ...(capabilityHints.length > 0
        ? { metadata: { custom: { aomiCapabilityHints: capabilityHints } } }
        : {}),
    });
  }
  return projected;
}

/**
 * Project the external-store snapshot, including the user message that has
 * been submitted but has not reached the event ledger yet.
 *
 * User ids are ordinal because the ledger is append-only. This gives the
 * optimistic row and its eventual server row the same identity, so
 * assistant-ui updates the row instead of retaining both as sibling branches.
 */
export function projectRuntimeMessages(
  events: readonly Event[],
  pendingUserMessage?: string,
  liveMessages: readonly MessageEvent[] = [],
  stoppedTurnId?: string,
  terminalTurns: SessionSnapshot["terminalTurns"] = [],
  pendingReplacesMessageKey?: string,
  pendingSteers: readonly string[] = [],
): ThreadMessageLike[] {
  return projectLiveRuntimeMessages(
    projectDurableRuntimeState(events, stoppedTurnId, terminalTurns),
    pendingUserMessage,
    liveMessages,
    pendingReplacesMessageKey,
    pendingSteers,
  );
}
