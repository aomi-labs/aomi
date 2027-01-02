"use client";

import { cn } from "@/lib/cn";
import { type FC, memo, useContext, useEffect, useRef } from "react";
import {
  useMessage,
  type TextMessagePart,
  type ThreadMessage,
} from "@assistant-ui/react";
import {
  selectTaskRuns,
  useOptionalAomiRuntime,
  useThreadTaskRuns,
  walletContinuationPending,
  type AomiRuntimeApi,
  type TaskRunState,
} from "@aomi-labs/react";
import type { Event, MessageEvent, TurnState } from "@aomi-labs/client";
import {
  buildTraceItems,
  isFinished,
  showToolStep,
  stepOutcome,
  type TraceItem,
  type TraceToolPart,
} from "@aomi-labs/client/trace";
import {
  transcriptAgent,
  visibleAgentSteps,
  type AgentRun,
} from "./working-agent";
import { activityItems } from "./trace-display";
import type { DisplayToolPart } from "./trace-burst";
import { ExploreIdeas, Invite, useOnboarding } from "@/frame/onboarding";
import {
  GuidedAdvice,
  GuidedOutcome,
  GuidedWorking,
  type GuidedStep,
} from "@/frame/guided";
import {
  GuidedEvidence,
  guidedFacts,
  guidedVisual,
  type GuidedBlock,
} from "@/frame/guided-evidence";
import {
  GuidedNext,
  InSignInSlot,
  onlyExplores,
  validNext,
} from "@/frame/guided-next";
import { ReplyPromptsEnabled, ReplySendBlocked } from "./reply-prompts";
import { ScheduledCard } from "@/scheduled/cards";
import { parseToolResultRecord } from "./tool-result";
import { questionStep } from "@/composer/question/model";
import { workLimitNotice } from "./notice-codes";
import {
  RenderedText,
  WorkingTrace,
  type WorkingTraceOutcome,
} from "./working-trace";
import { useActivityPanel } from "@/sidebar/activity/activity-panel-context";
import { AomiButton } from "@/ui/aomi/button";

/** What the runtime projects onto an assistant message for its turn. */
type TurnMetadata = {
  aomiOnboarding?: MessageEvent["onboarding"];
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
  activeTurnId?: string;
  wallet?: Parameters<typeof walletContinuationPending>[2];
};

const turnIdOf = (messageId: string, metadata?: TurnMetadata) =>
  metadata?.aomiTurnId ??
  (messageId.startsWith("turn:") ? messageId.slice("turn:".length) : undefined);

type TracePart = TextMessagePart | DisplayToolPart;

function turnDelegations(
  parts: readonly TracePart[],
  taskRuns: TurnInput["taskRuns"],
  events: TurnInput["events"],
  turnId: string | undefined,
  continuationTurnIds: readonly string[],
) {
  const represented = new Set(
    parts.flatMap((part) =>
      part.type === "tool-call" &&
      (part.toolName === "task" || part.toolName === "run_workflow")
        ? [part.toolCallId]
        : [],
    ),
  );
  const hasCall = (id: string) =>
    represented.has(id) || represented.has(id.replace(/:\d+$/, ""));
  const belongs = (id: string) =>
    id === turnId || continuationTurnIds.includes(id);
  const delegations = Object.values(taskRuns).filter((run) =>
    run.turnId ? belongs(run.turnId) : hasCall(run.callId),
  );
  // The live selector keeps only the newest invocation of a child. Recover
  // earlier attempts from their own call's events, including batch members.
  if (represented.size) {
    const known = new Set(delegations.map((run) => run.callId));
    const calls = new Map<string, Event[]>();
    for (const event of events) {
      if (
        event.type !== "task_started" &&
        event.type !== "task_activity" &&
        event.type !== "task_completed" &&
        event.type !== "task_phase"
      )
        continue;
      if (turnId && event.turn_id && !belongs(event.turn_id)) continue;
      const id = event.call_id;
      if (known.has(id) || !hasCall(id)) continue;
      const group = calls.get(id) ?? [];
      group.push(event);
      calls.set(id, group);
    }
    for (const group of calls.values())
      delegations.push(...Object.values(selectTaskRuns(group)));
  }
  return delegations.sort((a, b) => a.startedAt - b.startedAt);
}

function traceWithRetries(
  traceParts: TracePart[],
  delegations: TaskRunState[],
) {
  const rows = buildTraceItems<DisplayToolPart, AgentRun>(
    traceParts,
    delegations,
  );
  // Consecutive retries of one child share a disclosure. Keep the final
  // status and summary, and preserve the work that led up to the retry.
  const traceItems: typeof rows = [];
  for (const row of rows) {
    const previous = traceItems.at(-1);
    if (
      previous?.kind !== "agent" ||
      row.kind !== "agent" ||
      previous.agentId !== row.agentId
    ) {
      traceItems.push(row);
      continue;
    }
    const { earlier = [], ...before }: AgentRun =
      previous.run ?? transcriptAgent(previous.agentId, previous.tool);
    const after = row.run ?? transcriptAgent(row.agentId, row.tool);
    previous.tool = row.tool ?? previous.tool;
    previous.run = {
      ...after,
      label: after.label || before.label,
      startedAt: before.startedAt || after.startedAt,
      earlier: [...earlier, before],
      durationMs:
        after.durationMs == null
          ? undefined
          : (before.durationMs ?? 0) + after.durationMs,
    };
  }
  return traceItems;
}

/** The prose after the last answered question, up to the next step. */
function standingText(parts: readonly TracePart[], answered: number) {
  const isProse = (part: TracePart) =>
    part.type === "text" && Boolean(part.text.trim());
  const rest = parts.slice(answered + 1);
  const end = rest.findLastIndex(isProse) + 1;
  const start =
    rest.slice(0, end).findLastIndex((part) => part.type === "tool-call") + 1;
  return rest
    .slice(start, end)
    .flatMap((part) => (part.type === "text" && isProse(part) ? part.text : []))
    .join("\n\n");
}

/** Once a callback has started, only a new admission can ask again. */
function walletPrompt(
  ids: readonly string[],
  events: readonly Event[],
  wallet?: TurnInput["wallet"],
) {
  for (const id of ids) {
    if (
      events.some(
        (event) => event.turn_id === id && event.type === "turn_state_changed",
      )
    )
      continue;
    const views = wallet?.commits?.filter(
      (commit) =>
        id ===
        `broadcast-terminal:${commit.batch?.batch_id ?? commit.commit_id}`,
    );
    if (!views?.length) {
      // The admission and commit projection can travel in separate pages.
      const admission = events.findLast(
        (event) =>
          event.type === "commit_admitted" &&
          id === "broadcast-terminal:" + event.operation_id,
      );
      if (admission?.type !== "commit_admitted") return "signature";
      if (admission.wait) return admission.wait;
      continue;
    }
    for (const view of views) {
      if (view.state === "awaiting_approval") return "approval";
      if (
        view.state === "needs_signature" &&
        view.signing_mode !== "auto" &&
        !view.approval &&
        (!view.wallet_attempt ||
          wallet?.commitController?.submissionPhase(view.commit_id) ===
            "awaiting_wallet")
      )
        return "signature";
    }
  }
  return undefined;
}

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
  activeTurnId,
  wallet,
}: TurnInput) {
  // A follow-up splits a turn: the work above it is a closed segment.
  const closed = metadata?.aomiTraceClosedAt !== undefined;
  const pausedAtWorkLimit = Boolean(workLimitNotice(metadata?.aomiNoticeCode));
  const finalAnswerStartIndex = metadata?.aomiFinalAnswerStartIndex;
  const continuationTurnIds = metadata?.aomiContinuationTurnIds ?? [];
  const projectedContinuationStates = metadata?.aomiContinuationTurnStates;
  const turnId = turnIdOf(messageId, metadata);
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
    wallet,
  );
  // One logical turn can include several physical wallet callbacks.
  const live =
    !closed &&
    !ownStopped &&
    (walletContinuation ||
      (isLast &&
        !ownTerminal &&
        (running ||
          ["processing", "awaiting_action"].includes(turnState ?? ""))));
  const prompt =
    live && walletContinuation
      ? walletPrompt(continuationTurnIds, events, wallet)
      : undefined;
  const waiting =
    live &&
    (Boolean(prompt) ||
      ownStatus === "awaiting_action" ||
      continuationTurnIds.some(
        (id) => projectedContinuationStates?.[id] === "awaiting_action",
      ));
  const outcome: WorkingTraceOutcome = live
    ? "running"
    : closed
      ? "complete"
      : ownStatus === "failed" || (isLast && turnState === "failed")
        ? "failed"
        : ownStatus === "interrupted" || (isLast && turnState === "interrupted")
          ? "interrupted"
          : "complete";
  const parts = content.filter(
    (part): part is TextMessagePart | DisplayToolPart =>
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
  const answers = new Set<TracePart>();
  const traceParts = parts.flatMap<TracePart>((part, index) => {
    if (answerIndexes.has(index)) return [];
    if (part.type !== "tool-call") return [part];
    if (["ask_user", "ask_options", "elicit_input"].includes(part.toolName)) {
      const step = questionStep(part, turnId, events);
      // A call that failed comes back as it is, without an answer.
      if (step && step !== part) answers.add(step);
      return step ? [step] : [];
    }
    return showToolStep(part.toolName, part.display, part.result) ? [part] : [];
  });
  // A placeholder has no transcript ID. Never borrow the last ledger turn.
  const traceTurnId =
    turnId ?? (isLast && turnState === "processing" ? activeTurnId : undefined);
  const delegations = turnDelegations(
    traceParts,
    isLast ? taskRuns : {},
    events,
    traceTurnId,
    continuationTurnIds,
  );
  const traceItems = traceWithRetries(traceParts, delegations);
  const answerParts = parts.filter(
    (part, index): part is TextMessagePart =>
      part.type === "text" && answerIndexes.has(index),
  );
  return {
    turnId,
    traceTurnId,
    continuationTurnIds,
    live,
    prompt,
    waiting,
    outcome,
    pausedAtWorkLimit,
    delegations,
    traceItems,
    standing: standingText(
      traceParts,
      traceParts.findLastIndex((part) => answers.has(part)),
    ),
    answerParts,
    // A turn interrupted during preparation still needs its Stopped/Paused
    // header even when there were no visible tool steps.
    hasTrace:
      traceItems.length > 0 ||
      live ||
      (outcome !== "complete" &&
        traceParts.some(
          (part) => part.type === "tool-call" && part.toolName === "run_code",
        )),
  };
}

/** The steps that are over, one pearl each on the guest's track. They come
 * from the rows of the trace, down to the steps inside a subtask. */
function finishedSteps(
  items: readonly TraceItem<TraceToolPart, AgentRun>[],
  scope = "",
): GuidedStep[] {
  return items.flatMap((item) => {
    const id = scope + item.key;
    if (item.kind === "agent") {
      const run = item.run ?? transcriptAgent(item.agentId, item.tool);
      return [...(item.run?.earlier ?? []), run].flatMap((attempt, index) => {
        const steps = finishedSteps(
          activityItems(visibleAgentSteps(attempt)),
          `${id}:${index}:`,
        );
        return steps.length || attempt.status === "running"
          ? steps
          : [{ id: `${id}:${index}`, failed: attempt.status !== "completed" }];
      });
    }
    if (item.kind !== "tool" && item.kind !== "read") return [];
    const parts = item.kind === "tool" ? [item.tool] : item.parts;
    const { display, result } = parts.at(-1)!;
    const outcome = stepOutcome(display, result);
    return parts.every(isFinished) && !display?.quiet && outcome !== "waiting"
      ? [{ id, failed: outcome === "failed" }]
      : [];
  });
}

/** Every row hears every runtime update. One that is not the last, and that no
 * wallet callback can continue, gets its own turn's events alone, so finished
 * turns do not render again with a live one. */
export const AssistantTurnParts: FC<{ sending?: boolean }> = ({
  sending = false,
}) => {
  const runtime = useOptionalAomiRuntime();
  const taskRuns = useThreadTaskRuns("turn");
  const turnId = useMessage((s) => {
    const metadata = s.metadata?.custom as TurnMetadata | undefined;
    return s.isLast || metadata?.aomiContinuationTurnIds?.length
      ? undefined
      : turnIdOf(s.id, metadata);
  });
  const own = useRef<readonly Event[]>([]);
  if (!turnId) return <TurnParts {...{ sending, runtime, taskRuns }} />;
  const next = (runtime?.events ?? []).filter(
    (event) => (event.turn_id ?? turnId) === turnId,
  );
  if (
    next.length !== own.current.length ||
    next.some((event, index) => event !== own.current[index])
  )
    own.current = next;
  return <TurnParts sending={sending} settledEvents={own.current} />;
};

/** Keep working notes with their tools; only the final answer sits outside. */
const TurnParts = memo(function TurnParts({
  sending,
  runtime,
  taskRuns = {},
  settledEvents,
}: {
  sending: boolean;
  runtime?: AomiRuntimeApi | null;
  taskRuns?: TurnInput["taskRuns"];
  settledEvents?: readonly Event[];
}) {
  const guided = useOnboarding();
  const messageId = useMessage((s) => s.id);
  const metadata = useMessage(
    (s) => s.metadata?.custom as TurnMetadata | undefined,
  );
  const content = useMessage((s) => s.content);
  const running = useMessage((s) => s.status?.type === "running");
  const isLast = useMessage((s) => s.isLast);
  const events = settledEvents ?? runtime?.events ?? [];
  const {
    turnId,
    traceTurnId,
    continuationTurnIds,
    live,
    prompt,
    waiting,
    outcome,
    pausedAtWorkLimit,
    delegations,
    traceItems,
    standing,
    answerParts,
    hasTrace,
  } = turnParts({
    messageId,
    metadata,
    content,
    running,
    isLast,
    turnState: runtime?.turnState,
    wallet: runtime ?? undefined,
    activeTurnId: runtime?.isSubmitting
      ? undefined
      : (runtime?.turnId ?? undefined),
    events,
    taskRuns,
  });
  // When the work actually began, for the header's "Worked for Ns". Anchored to
  // the earliest signal available: the moment this turn was first seen live, or
  // the earliest delegation's client-clock start — whichever is older. Mount
  // time alone lies when the trace mounts late, and a delegating turn's `task`
  // part only lands once its children have already finished.
  // The message slot is reused on rerun, including the live placeholder.
  const traceKey = traceTurnId ?? messageId;
  // A sent message gets its turn's id once the backend accepts it: still the
  // same row, so what it plays goes on.
  const row = useRef({ id: traceKey, key: traceKey, sent: false });
  if (row.current.key !== traceKey)
    row.current = {
      ...row.current,
      id: row.current.sent && live ? row.current.id : traceKey,
      key: traceKey,
    };
  row.current.sent = live && !traceTurnId;
  const anchor = useRef<{ key: string; at?: number }>({ key: traceKey });
  if (anchor.current.key !== traceKey) anchor.current = { key: traceKey };
  if (live) anchor.current.at ??= Date.now();
  const firstSeenLive = anchor.current.at;
  const earliestDelegation = delegations.reduce<number | undefined>(
    (earliest, run) =>
      run.startedAt > 0
        ? Math.min(earliest ?? run.startedAt, run.startedAt)
        : earliest,
    undefined,
  );
  const startedAtMs =
    firstSeenLive !== undefined && earliestDelegation !== undefined
      ? Math.min(firstSeenLive, earliestDelegation)
      : (firstSeenLive ?? earliestDelegation);
  // The words a live reply has shown so far. They start in the trace and the
  // answer goes on from them, so its end never lands in one go.
  const reply = useRef<string>(undefined);
  useEffect(() => {
    reply.current ??= "";
  }, []);
  // A plain reply had only the Working row: close it instead of dropping it.
  const lastLive = useRef<string | undefined>(undefined);
  if (live) lastLive.current = messageId;
  const leaving =
    !hasTrace && outcome === "complete" && lastLive.current === messageId;
  const activity = useActivityPanel();
  // An answer or expiry can arrive before the next turn state. During that
  // gap there is nothing to sign unless a wallet action actually remains.
  const pending = waiting
    ? runtime?.pendingActions.filter(
        (action) =>
          action.turn_id === turnId ||
          (action.turn_id !== null &&
            continuationTurnIds.includes(action.turn_id)),
      )
    : undefined;
  const question = pending?.find(
    (action) => action.request.type === "user_input",
  );
  const waitingForInput = Boolean(question);
  // The trace folds when a guest is asked something. What Aomi wrote for the
  // question moves out of it, next to the question.
  const advice = guided && question ? standing : "";
  const failure = outcome === "failed" && !pausedAtWorkLimit && (
    <TurnFailureFallback />
  );
  const trace = (hasTrace || waitingForInput || leaving) && (
    <WorkingTrace
      key={row.current.id}
      viewKey={messageId}
      running={live}
      outcome={
        pausedAtWorkLimit && outcome === "failed" ? "interrupted" : outcome
      }
      paused={pausedAtWorkLimit}
      items={
        advice
          ? traceItems.filter(
              (item) => item.kind !== "note" || item.text !== advice,
            )
          : traceItems
      }
      collapseReady={!live}
      waiting={waiting && (Boolean(pending?.length) || Boolean(prompt))}
      asking={waitingForInput}
      guest={Boolean(guided)}
      latest={isLast}
      sending={sending}
      leaving={leaving}
      reply={reply}
      startedAtMs={startedAtMs}
      phaseEvents={events}
      commits={runtime?.commits}
      phaseTurnIds={traceTurnId ? [traceTurnId, ...continuationTurnIds] : []}
      phaseBounds={{
        start: metadata?.aomiTraceStartedAt,
        end: metadata?.aomiTraceClosedAt,
      }}
    />
  );
  return (
    <>
      {guided && trace ? (
        <GuidedWorking
          key={row.current.id}
          live={live && isLast && !waiting}
          steps={finishedSteps(traceItems)}
          startedAt={startedAtMs}
          stopping={runtime?.isStopping}
          onStop={runtime ? () => runtime.cancelGeneration() : undefined}
        >
          {trace}
          {failure}
        </GuidedWorking>
      ) : (
        trace
      )}
      {advice && (
        <GuidedAdvice key={question!.id}>
          <RenderedText text={advice} />
        </GuidedAdvice>
      )}
      {isLast && activity.reviewing && !activity.open && (
        <AomiButton size="sm" onClick={() => activity.setOpen(true)}>
          Review in Activity
        </AomiButton>
      )}
      {content.map((part) =>
        part.type === "tool-call" && part.toolName === "spawn_thread" ? (
          <ScheduledCard
            key={part.toolCallId}
            result={parseToolResultRecord(part)}
          />
        ) : null,
      )}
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
            <ReplyPromptsEnabled.Provider
              value={
                isLast &&
                outcome === "complete" &&
                !running &&
                !sending &&
                !activity.reviewing &&
                !runtime?.isStopping &&
                !runtime?.isSubmitting &&
                !runtime?.isStartUncertain &&
                !runtime?.pendingActions?.length
              }
            >
              {(guided || metadata?.aomiOnboarding) &&
              index === answerParts.length - 1 &&
              outcome === "complete" ? (
                <GuestAnswer
                  text={part.text}
                  block={metadata?.aomiOnboarding}
                />
              ) : (
                <RenderedText text={part.text} shared={reply} />
              )}
            </ReplyPromptsEnabled.Provider>
          </div>
        ) : null,
      )}
      {/* A work-limit pause has its own notice with Continue. */}
      {!(guided && trace) && failure}
    </>
  );
});

const TurnFailureFallback: FC = () => (
  <p className="text-aomi-danger type-row mt-2 font-normal" role="status">
    This run failed before it could finish.
  </p>
);

function summary(text: string, block?: GuidedBlock | null) {
  if (!block) return;
  const { result } = block;
  const facts = guidedFacts(block);
  if (
    !result ||
    !facts ||
    !validNext(result.action) ||
    !["found", "partial", "blocked", "failed"].includes(result.status) ||
    typeof result.headline !== "string" ||
    !result.headline.trim() ||
    [...result.headline].length > 100
  )
    return;
  return {
    ...result,
    facts,
    details: text.trim() === result.headline ? "" : text,
  };
}

// The model may omit a suggestion or even the summary. Keep a local exit
// on the last settled turn without guessing an intent or sending anything.
function GuestAnswer({
  text,
  block,
}: {
  text: string;
  block?: GuidedBlock | null;
}) {
  const guest = useOnboarding();
  const explore = useContext(ExploreIdeas);
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const result = summary(text, block);
  const exit = enabled && !blocked && explore && (
    <AomiButton
      className="aui-more-ideas"
      variant="ghost"
      size="sm"
      onClick={explore}
    >
      Back to home
    </AomiButton>
  );
  // A plain answer may bring its own invitation.
  const signUp = guest &&
    enabled &&
    !blocked &&
    (block
      ? !result || onlyExplores(result.action, block)
      : !text.includes("{{offer_sign_in")) && (
      <Invite inAgent onInvite={guest.onInvite}>
        {exit}
      </Invite>
    );
  if (!block || !result)
    return (
      <>
        <RenderedText text={text} />
        {signUp || exit}
      </>
    );
  return (
    <GuidedOutcome
      status={result.status}
      headline={result.headline}
      facts={result.facts}
      visual={guidedVisual(block)}
    >
      <GuidedEvidence block={block} />
      {result.details && <RenderedText text={result.details} foldDetails />}
      {signUp ? (
        <InSignInSlot>{signUp}</InSignInSlot>
      ) : (
        <>
          <GuidedNext block={block} />
          {exit}
        </>
      )}
    </GuidedOutcome>
  );
}
