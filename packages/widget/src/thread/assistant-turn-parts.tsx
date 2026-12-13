"use client";

import { cn } from "@/lib/cn";
import { type FC, useMemo, useRef } from "react";
import {
  useMessage,
  type TextMessagePart,
  type ThreadMessage,
  type ToolCallMessagePart,
} from "@assistant-ui/react";
import {
  useOptionalAomiRuntime,
  useThreadTaskRuns,
  walletContinuationPending,
  type TaskRunState,
} from "@aomi-labs/react";
import type { Action, Event, TurnState } from "@aomi-labs/client";
import { buildTraceItems } from "@aomi-labs/client/trace";
import { isWorkLimitPause } from "./notice-codes";
import {
  RenderedText,
  WorkingTrace,
  type WorkingTraceOutcome,
} from "./working-trace";
import {
  PromotedToolParts,
  resolvePromotedToolParts,
} from "./tool-ui/registry";
import { InlineCommitCard } from "./tool-ui/inline-commit-card";
import type { CommitView } from "@aomi-labs/client";

/** What the runtime projects onto an assistant message for its turn. */
type TurnMetadata = {
  aomiTurnId?: string;
  aomiTraceStartedAt?: number;
  aomiTraceClosedAt?: number;
  aomiNoticeCode?: string;
  aomiFinalAnswerStartIndex?: number;
  aomiContinuationTurnIds?: string[];
  aomiContinuationTurnStates?: Record<string, TurnState>;
  aomiTurnState?: TurnState;
};

export type TurnInput = {
  messageId: string;
  metadata: TurnMetadata | undefined;
  content: ThreadMessage["content"];
  /** The message is still streaming. */
  running: boolean;
  isLast: boolean;
  /** The runtime's turn state, when there is a runtime. */
  turnState: string | undefined;
  events: readonly Event[];
  taskRuns: Readonly<Record<string, TaskRunState>>;
};

/**
 * One assistant message as a trace and an answer: whether its work is live,
 * how it ended, which parts are the trace and which one is the final answer.
 */
export function turnParts({
  messageId,
  metadata,
  content,
  running,
  isLast,
  turnState,
  events,
  taskRuns,
}: TurnInput) {
  // A follow-up splits a turn: the work above it is a closed segment.
  const closed = metadata?.aomiTraceClosedAt !== undefined;
  const pausedAtWorkLimit = isWorkLimitPause(metadata?.aomiNoticeCode);
  const finalAnswerStartIndex = metadata?.aomiFinalAnswerStartIndex;
  const continuationTurnIds = metadata?.aomiContinuationTurnIds ?? [];
  const projectedContinuationStates = metadata?.aomiContinuationTurnStates;
  const turnId =
    metadata?.aomiTurnId ??
    (messageId.startsWith("turn:")
      ? messageId.slice("turn:".length)
      : undefined);
  const ownState = turnId
    ? events.findLast(
        (event) =>
          event.type === "turn_state_changed" && event.turn_id === turnId,
      )
    : undefined;
  const stoppedContinuation = continuationTurnIds
    .map((id) => projectedContinuationStates?.[id])
    .findLast((state) => state === "failed" || state === "interrupted");
  const ownStatus =
    stoppedContinuation ??
    metadata?.aomiTurnState ??
    (ownState?.type === "turn_state_changed" ? ownState.state : undefined);
  const ownTerminal =
    ownStatus !== undefined &&
    ["complete", "failed", "interrupted"].includes(ownStatus);
  const ownStopped = ownStatus === "failed" || ownStatus === "interrupted";
  const walletContinuation = walletContinuationPending(
    continuationTurnIds.filter((id) => {
      const state = projectedContinuationStates?.[id];
      return !state || !["complete", "failed", "interrupted"].includes(state);
    }),
    events,
  );
  // A commit returns before wallet approval and the backend marks its model
  // turn complete. Keep this trace live through the durable commit and its
  // broadcast-terminal continuation. A later turn's processing state must not
  // reanimate an unrelated completed trace.
  const live =
    !closed &&
    !ownStopped &&
    (walletContinuation ||
      (isLast &&
        !ownTerminal &&
        (running ||
          ["processing", "awaiting_action"].includes(turnState ?? ""))));
  // The model turn ended and its transaction needs the reader: nothing runs
  // until a wallet callback starts.
  const callbackRunning = continuationTurnIds.some((id) => {
    const state = events.findLast(
      (event) => event.type === "turn_state_changed" && event.turn_id === id,
    );
    return state?.type === "turn_state_changed" && state.state === "processing";
  });
  const waiting =
    live &&
    !callbackRunning &&
    (ownStatus === "awaiting_action" ||
      (walletContinuation && ownStatus === "complete"));
  const outcome: WorkingTraceOutcome = live
    ? "running"
    : closed
      ? "complete"
      : ownStatus === "failed" || (isLast && turnState === "failed")
        ? "failed"
        : ownStatus === "interrupted" || (isLast && turnState === "interrupted")
          ? "interrupted"
          : "complete";
  const delegations = isLast
    ? Object.values(taskRuns).sort((a, b) => a.startedAt - b.startedAt)
    : [];
  const parts = content.filter(
    (part): part is TextMessagePart | ToolCallMessagePart =>
      part.type === "text" || part.type === "tool-call",
  );
  const lastToolIndex = parts.findLastIndex(
    (part) => part.type === "tool-call",
  );
  const firstToolIndex = parts.findIndex((part) => part.type === "tool-call");
  const explicitAnswerBoundary =
    typeof finalAnswerStartIndex === "number" &&
    finalAnswerStartIndex >= 0 &&
    finalAnswerStartIndex <= parts.length;
  // A response key identifies which prose is the answer, not whether the
  // operation has finished. Parent completion precedes wallet callbacks, and
  // response text can arrive before the callback's durable complete event.
  // Waiting for a signature is not the end: text stays in the open trace
  // until the wallet callback's own answer.
  const answerReady =
    closed ||
    (!live &&
      !ownStopped &&
      (ownStatus === "complete" ||
        (ownStatus === undefined && isLast && turnState === "complete")));
  const represented = new Set(
    parts
      .filter((part) => part.type === "tool-call")
      .map((part) => part.toolCallId),
  );
  const pending = delegations.filter(
    (run) => !run.callId || !represented.has(run.callId),
  );
  // Any live text, including the first part, may still precede a tool call.
  // Completion is the boundary that identifies the final answer; until then
  // keep prose in the trace rather than moving it back when a tool arrives.
  const traceEnd = !answerReady
    ? parts.length
    : explicitAnswerBoundary
      ? finalAnswerStartIndex
      : lastToolIndex + 1;
  // Only one message is the final answer. Earlier narration can follow the
  // last tool too; a transient tool-free interval is not an answer boundary.
  const finalTextIndex = answerReady
    ? explicitAnswerBoundary &&
      parts[finalAnswerStartIndex]?.type === "text" &&
      (parts[finalAnswerStartIndex] as TextMessagePart).text.trim()
      ? finalAnswerStartIndex
      : parts.findLastIndex(
          (part, index) =>
            index >= traceEnd &&
            part.type === "text" &&
            Boolean(part.text.trim()),
        )
    : -1;
  const answerIndexes = new Set(finalTextIndex >= 0 ? [finalTextIndex] : []);
  // A late tool completion or an empty final-answer marker can leave the
  // completed prose before the boundary. Keep the tool in the trace while
  // showing the last nonempty text as the answer instead of hiding it there.
  if (
    answerReady &&
    !live &&
    outcome === "complete" &&
    !ownStopped &&
    answerIndexes.size === 0 &&
    firstToolIndex >= 0
  ) {
    const lastTextIndex = parts.findLastIndex(
      (part) => part.type === "text" && part.text.trim().length > 0,
    );
    if (lastTextIndex > firstToolIndex) answerIndexes.add(lastTextIndex);
  }
  const traceItems = buildTraceItems<ToolCallMessagePart, TaskRunState>(
    parts.filter((_, index) => !answerIndexes.has(index)),
    delegations,
  );
  const answerParts = parts.filter(
    (part, index): part is TextMessagePart =>
      part.type === "text" && answerIndexes.has(index),
  );
  const promotedParts = resolvePromotedToolParts(
    parts.filter(
      (part): part is ToolCallMessagePart => part.type === "tool-call",
    ),
  );
  return {
    turnId,
    continuationTurnIds,
    live,
    waiting,
    outcome,
    pausedAtWorkLimit,
    delegations,
    traceItems,
    promotedParts,
    answerParts,
    hasTrace: traceItems.length > 0 || (live && pending.length === 0),
  };
}

/** Keep working notes with their tools; only the final answer sits outside. */
export const AssistantTurnParts: FC<{ sending?: boolean }> = ({
  sending = false,
}) => {
  const messageId = useMessage((s) => s.id);
  const metadata = useMessage(
    (s) => s.metadata?.custom as TurnMetadata | undefined,
  );
  const content = useMessage((s) => s.content);
  const running = useMessage((s) => s.status?.type === "running");
  const isLast = useMessage((s) => s.isLast);
  const runtime = useOptionalAomiRuntime();
  const taskRuns = useThreadTaskRuns("turn");
  const events = runtime?.events ?? [];
  const {
    turnId,
    continuationTurnIds,
    live,
    waiting,
    outcome,
    pausedAtWorkLimit,
    delegations,
    traceItems,
    promotedParts,
    answerParts,
    hasTrace,
  } = turnParts({
    messageId,
    metadata,
    content,
    running,
    isLast,
    turnState: runtime?.turnState,
    events,
    taskRuns,
  });
  // When the work actually began, for the header's "Worked for Ns". Anchored to
  // the earliest signal available: the moment this turn was first seen live, or
  // the earliest delegation's client-clock start — whichever is older. Mount
  // time alone lies when the trace mounts late, and a delegating turn's `task`
  // part only lands once its children have already finished.
  const firstSeenLive = useRef<number | undefined>(
    live ? Date.now() : undefined,
  );
  if (live && firstSeenLive.current === undefined) {
    firstSeenLive.current = Date.now();
  }
  const earliestDelegation = delegations.reduce<number | undefined>(
    (earliest, run) =>
      run.startedAt > 0
        ? Math.min(earliest ?? run.startedAt, run.startedAt)
        : earliest,
    undefined,
  );
  const startedAtMs =
    firstSeenLive.current !== undefined && earliestDelegation !== undefined
      ? Math.min(firstSeenLive.current, earliestDelegation)
      : (firstSeenLive.current ?? earliestDelegation);
  // A plain reply had only the Working row: close it instead of dropping it.
  const lastLive = useRef<string | undefined>(undefined);
  if (live) lastLive.current = messageId;
  const leaving =
    !hasTrace && outcome === "complete" && lastLive.current === messageId;
  // Surface active Tier 1A commits (awaiting_approval / needs_signature)
  // owned by this turn inline, deduplicating multi-leg batches to their leader.
  const activeInlineCommits = selectTurnInlineCommits(
    runtime?.commits ?? [],
    isLast,
  );
  const turnPendingActions = useMemo(() => {
    const latestById = new Map<string, Action>();
    for (const event of events) {
      if (event.type !== "action") continue;
      if (turnId && event.turn_id !== turnId) continue;
      const prev = latestById.get(event.id);
      if (!prev || event.revision >= prev.revision) {
        latestById.set(event.id, event);
      }
    }
    for (const action of runtime?.pendingActions ?? []) {
      if (turnId && action.turn_id !== turnId) continue;
      const prev = latestById.get(action.id);
      if (!prev || action.revision >= prev.revision) {
        latestById.set(action.id, action);
      }
    }
    return [...latestById.values()].filter((action) => action.state === "pending");
  }, [events, runtime?.pendingActions, turnId]);
  const hasPendingWalletAction =
    activeInlineCommits.length > 0 ||
    turnPendingActions.some((action) => action.request.type !== "user_input");
  const hasPendingUserInput =
    promotedParts.some((part) => part.tier === "1b-hitl") ||
    turnPendingActions.some((action) => action.request.type === "user_input");
  const waitingLabel =
    waiting && hasPendingUserInput && !hasPendingWalletAction
      ? "Waiting for your input"
      : "Waiting for your signature";
  return (
    <>
      {(hasTrace || leaving) && (
        <WorkingTrace
          key="turn-trace"
          viewKey={messageId}
          running={live}
          outcome={
            pausedAtWorkLimit && outcome === "failed" ? "interrupted" : outcome
          }
          paused={pausedAtWorkLimit}
          items={traceItems}
          revealed={traceItems.length}
          collapseReady={!live}
          waiting={waiting}
          waitingLabel={waitingLabel}
          sending={sending}
          leaving={leaving}
          startedAtMs={startedAtMs}
          phaseEvents={events}
          phaseTurnIds={turnId ? [turnId, ...continuationTurnIds] : []}
          phaseBounds={{
            start: metadata?.aomiTraceStartedAt,
            end: metadata?.aomiTraceClosedAt,
          }}
        />
      )}
      <PromotedToolParts parts={promotedParts} />
      {activeInlineCommits.map((commit) => (
        <InlineCommitCard key={commit.commit_id} commit={commit} />
      ))}
      {answerParts.map((part, index) =>
        part.text ? (
          <div
            className={cn(
              "aui-working-answer",
              // Level with the logo when nothing stands above it.
              !hasTrace && !leaving && index === 0 && "pt-[2.5px]",
            )}
            key={`answer:${index}`}
          >
            <RenderedText text={part.text} />
          </div>
        ) : null,
      )}
      {/* A work-limit pause has its own notice with Continue. */}
      {outcome === "failed" && !pausedAtWorkLimit && <TurnFailureFallback />}
    </>
  );
};

const TurnFailureFallback: FC = () => (
  <p className="text-aomi-danger type-row mt-2 font-normal" role="status">
    This run failed before it could finish.
  </p>
);

function selectTurnInlineCommits(
  commits: readonly CommitView[],
  isLast: boolean,
): CommitView[] {
  if (!isLast || commits.length === 0) return [];
  const seenBatches = new Set<string>();
  const active: CommitView[] = [];
  for (const commit of commits) {
    if (
      commit.state !== "awaiting_approval" &&
      commit.state !== "needs_signature"
    ) {
      continue;
    }
    const batchId = commit.batch?.batch_id;
    if (batchId) {
      if (seenBatches.has(batchId)) continue;
      seenBatches.add(batchId);
    }
    active.push(commit);
  }
  return active;
}
