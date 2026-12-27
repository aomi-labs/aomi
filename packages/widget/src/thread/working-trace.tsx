"use client";

import { cn } from "@/lib/cn";
import {
  type FC,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { CaretRightIcon } from "@/icons/ui-icons";
import { Motif } from "@/ui/aomi/motif";

import {
  useChatViewFlag,
  useOptionalAomiRuntime,
  useChatView,
  type TaskRunState,
} from "@aomi-labs/react";
import type { Event } from "@aomi-labs/client";
import {
  activeWorkDurationMs,
  phaseTimeMs,
  traceSegments,
  isFinished,
  stepOutcome,
  parseRecord,
  isSignatureStep as signature,
  type TraceSegment,
  type TraceItem as TraceRow,
} from "@aomi-labs/client/trace";
import { useStreamingReply } from "./streaming-reply";
import { MarkdownText } from "./markdown-text";
import { testIds } from "@/test-ids";
import {
  TraceBurst,
  type BurstItem,
  type DisplayToolPart,
} from "./trace-burst";
import { Fold, Swap, useFlip } from "./trace-motion";
import { holdStill } from "./use-follow";
import { WorkingAgent, agentStepCount, transcriptAgent } from "./working-agent";

/** Interstitial prose and tool progress share one chronological trace. */

export const formatDuration = (seconds: number): string => {
  const totalSeconds = Math.max(1, Math.round(seconds));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}m ${s}s`;
};

export { activeWorkDurationMs };
/** One rendered row of the trace, over this transcript's parts and runs. */
type TraceItem = TraceRow<DisplayToolPart, TaskRunState>;

/** Child steps an agent row contributes to the header step count. */
const childStepCount = (item: TraceItem): number =>
  item.kind === "agent"
    ? agentStepCount(item.run ?? transcriptAgent(item.agentId, item.tool))
    : 0;

/** Whether a row shows a failure, including saved-output reads and children. */
const itemFailed = (item: TraceItem): boolean => {
  if (item.kind === "tool")
    return stepOutcome(item.tool.display, item.tool.result) === "failed";
  if (item.kind === "read")
    return item.parts.some(
      (part) => stepOutcome(part.display, part.result) === "failed",
    );
  if (item.kind === "agent")
    return ["failed", "stalled", "cancelled"].includes(
      (item.run ?? transcriptAgent(item.agentId, item.tool)).status,
    );
  return false;
};

/** No news for this long and the header says so. */
const QUIET_MS = 8_000;

type Segment =
  | TraceSegment<BurstItem>
  | (Extract<TraceItem, { kind: "agent" }> & { review?: DisplayToolPart });

/** A child is a line of its own, even while sibling results are arriving.
 * Keep a successful post-task wallet refresh in the details. Errors, new
 * actions, and signature requests keep their own parent rows. */
function traceLines(items: readonly TraceItem[]): Segment[] {
  const lines: Segment[] = [];
  const pending: BurstItem[] = [];
  const flush = () => {
    lines.push(...traceSegments(pending, true));
    pending.length = 0;
  };
  for (const item of items) {
    if (item.kind === "agent") {
      flush();
      lines.push({ ...item });
      continue;
    }
    const last = lines.at(-1);
    if (
      !pending.length &&
      last?.kind === "agent" &&
      !last.review &&
      item.kind === "tool" &&
      item.tool.toolName === "get_user_state" &&
      item.tool.display?.quiet &&
      isFinished(item.tool) &&
      stepOutcome(item.tool.display, item.tool.result) === "success"
    ) {
      last.review = item.tool;
      continue;
    }
    pending.push(item);
  }
  flush();
  return lines;
}

/** For each segment, the calls of every burst before it. */
const burstsBefore = (segments: readonly Segment[]) =>
  segments.map((_, index) =>
    segments
      .slice(0, index)
      .flatMap((segment) => (segment.kind === "burst" ? [segment.items] : [])),
  );

export type WorkingTraceOutcome =
  | "running"
  | "complete"
  | "failed"
  | "interrupted";

export const WorkingTrace: FC<{
  viewKey?: string;
  running: boolean;
  outcome?: WorkingTraceOutcome;
  items: TraceItem[];
  /** Final-answer playback has begun, so the open trace may fold away. */
  collapseReady?: boolean;
  /**
   * When the turn actually started, if known. The card can mount long after
   * the work began (the transcript part for a delegation only lands at the
   * end), so mount time alone under-reports "Orchestrated for Ns" badly.
   */
  startedAtMs?: number;
  phaseEvents?: readonly Event[];
  phaseTurnIds?: readonly string[];
  phaseBounds?: { start?: number; end?: number };
  /** The turn stopped at its work limit and can be continued. */
  paused?: boolean;
  /** The turn paused for the reader's signature or input; the work is not over. */
  waiting?: boolean;
  /** Label shown while waiting (defaults to "Waiting for your signature"). */
  waitingLabel?: string;
  /** The message is still on its way; nothing counts yet. */
  sending?: boolean;
  /** A reply without any steps: the row closes and the answer moves up. */
  leaving?: boolean;
}> = ({
  viewKey = "trace",
  running,
  outcome = running ? "running" : "complete",
  items,
  collapseReady = true,
  startedAtMs,
  phaseEvents,
  phaseTurnIds,
  phaseBounds,
  paused = false,
  waiting = false,
  waitingLabel = "Waiting for your signature",
  sending = false,
  leaving = false,
}) => {
  const [open, setOpen] = useChatViewFlag(
    `${viewKey}:open`,
    running ||
      waiting ||
      paused ||
      outcome === "failed" ||
      outcome === "interrupted",
  );
  const header = useFlip<HTMLButtonElement>();
  const [pointerInside, setPointerInside] = useState(false);
  const [keyboardInside, setKeyboardInside] = useState(false);
  const observedLiveWork = useRef(false);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const wasRunning = useRef(running);
  // The pending row remounts when its server turn ID arrives. Carry only
  // this chat's live browser timestamp across that handoff.
  const view = useChatView();
  const turnId = phaseTurnIds?.[0];
  const chatTrace = !!phaseTurnIds;
  const saved = view?.store.get(view.threadId)?.working;
  const observedAt = useRef(
    running && saved && (!saved.turnId || saved.turnId === turnId) ? saved.at : Date.now(),
  ).current;
  useLayoutEffect(() => {
    if (!view || !chatTrace) return;
    if (running) view.store.patch(view.threadId, { working: { turnId, at: observedAt } });
    else if (wasRunning.current) view.store.patch(view.threadId, { working: undefined });
  }, [view, chatTrace, running, turnId, observedAt]);
  const startedAt = useRef(Math.min(startedAtMs ?? observedAt, observedAt));
  const [clockMs, setClockMs] = useState(Date.now);
  // An earlier anchor can arrive after mount (e.g. the first task_started
  // event lands a beat later); only ever move the start backwards.
  if (startedAtMs !== undefined && startedAtMs < startedAt.current) {
    startedAt.current = startedAtMs;
  }

  useEffect(() => {
    if (!running) return;
    const update = () => setClockMs(Date.now());
    update();
    const timer = setInterval(update, 1_000);
    return () => clearInterval(timer);
  }, [running]);

  // The open interval is server-stamped but measured against this clock. Read
  // the offset off the newest event as it lands (delivery lag is seconds); a
  // skewed server clock would otherwise inflate the live count by the skew.
  const latestEventMs = (phaseEvents ?? []).reduce(
    (latest, event) => Math.max(latest, phaseTimeMs(event.occurred_at) || 0),
    0,
  );
  const clockSkewMs = useMemo(() => {
    const skew = Date.now() - latestEventMs;
    return latestEventMs > 0 && Math.abs(skew) > 60_000 ? skew : 0;
  }, [latestEventMs]);
  const phaseDuration =
    phaseEvents && phaseTurnIds
      ? activeWorkDurationMs(
          phaseEvents,
          phaseTurnIds,
          clockMs - clockSkewMs,
          phaseBounds,
        )
      : null;
  // Count only the local wait before processing, never later approval pauses.
  const firstPhase = phaseDuration === null || phaseBounds?.start ? undefined :
    phaseEvents?.find((event) => event.type === "turn_state_changed" &&
      event.turn_id === turnId && event.state === "processing");
  const started = phaseTimeMs(firstPhase?.occurred_at);
  const initialWait = started > 0 ? Math.max(0, started + clockSkewMs - observedAt) : 0;
  const persistedActiveMs = phaseDuration === null ? null : phaseDuration + initialWait;
  const runningSeconds = Math.max(
    0,
    Math.floor((persistedActiveMs ?? clockMs - startedAt.current) / 1_000),
  );

  const segments = useMemo(() => traceLines(items), [items]);
  const before = useMemo(() => burstsBefore(segments), [segments]);
  // Repeat network and wallet on each request when more than one is present.
  const multipleRequests = items.filter(signature).length > 1;

  // Anything new, a step or more text, counts as news.
  const news = items.reduce(
    (total, item) =>
      total +
      (item.kind === "note"
        ? item.text.length
        : 1_000 +
          childStepCount(item) +
          (item.kind === "tool" && item.tool.result !== undefined ? 1 : 0)),
    0,
  );
  const lastNews = useRef({ news: -1, at: Date.now() });
  if (lastNews.current.news !== news)
    lastNews.current = { news, at: Date.now() };
  const quiet =
    running &&
    !leaving &&
    !waiting &&
    clockMs - lastNews.current.at >= QUIET_MS;

  useEffect(() => {
    if (wasRunning.current && !running) {
      setElapsed((Date.now() - startedAt.current) / 1000);
    }
    // The work goes on after a signature, so its steps are in view again.
    if (!wasRunning.current && running) setOpen(true);
    wasRunning.current = running;
  }, [running, setOpen]);

  // A delegating turn's `task` part only lands once its children have finished,
  // so this trace can mount already-complete and never observe the transition
  // above — leaving it with no duration at all. Its children carry real
  // client-clock spans; report those instead of dropping the label. Never
  // `Date.now()` here: that would grow with the age of reloaded history rather
  // than measure the run.
  const delegatedSpanMs = items.reduce<number | undefined>((span, item) => {
    const run = item.kind === "agent" ? item.run : undefined;
    if (!run || run.startedAt <= 0 || run.durationMs == null) return span;
    const end = run.startedAt + run.durationMs - startedAt.current;
    return Math.max(span ?? 0, end);
  }, undefined);
  useEffect(() => {
    if (running || elapsed !== null || delegatedSpanMs === undefined) return;
    setElapsed(Math.max(0, delegatedSpanMs) / 1000);
  }, [running, elapsed, delegatedSpanMs]);

  // Fold once per completed turn. Inspecting a step only defers the fold
  // while the reader is there. A deliberate reopen after the answer sticks.
  useEffect(() => {
    if (running || waiting) {
      observedLiveWork.current = true;
      return;
    }
    if (
      !observedLiveWork.current ||
      outcome !== "complete" ||
      paused ||
      !collapseReady ||
      pointerInside ||
      keyboardInside
    )
      return;
    observedLiveWork.current = false;
    holdStill(header.current, 260);
    setOpen(false);
  }, [
    collapseReady,
    outcome,
    paused,
    running,
    waiting,
    setOpen,
    pointerInside,
    keyboardInside,
  ]);

  const completedSeconds =
    persistedActiveMs === null ? elapsed : persistedActiveMs / 1_000;
  const duration =
    completedSeconds != null ? formatDuration(completedSeconds) : undefined;
  const doneLabel =
    outcome === "failed"
      ? "Failed"
      : outcome === "interrupted"
        ? paused
          ? "Paused"
          : "Stopped"
        : undefined;

  // A delegation counts its work once. A child without tools is one step.
  const stepCount = items.reduce(
    (total, item) =>
      total + (item.kind === "note" ? 0 : Math.max(1, childStepCount(item))),
    0,
  );
  // A model turn may be complete before its wallet decision arrives.
  const commits = useOptionalAomiRuntime()?.commits;
  const unresolved = commits?.some((commit) =>
    commit.state !== "confirmed" &&
    (phaseTurnIds?.includes(`broadcast-terminal:${commit.batch?.batch_id ?? commit.commit_id}`) ||
      items.some((item) => {
        if (item.kind !== "tool") return false;
        const result = parseRecord(item.tool.result);
        if (result?.pending_tx_id == null) return false;
        // Both families count from 1. EVM records name a chain, Solana a cluster.
        const family = result.cluster != null
          ? "svm"
          : result.chain_id != null
            ? "evm"
            : commit.chain_family;
        return commit.stage_id === `${family}:${result.pending_tx_id}`;
      })),
  );
  const working = leaving || (outcome === "running" && !waiting);
  const found = !unresolved && outcome === "complete" && !waiting && !paused && !running &&
    !items.some(itemFailed) &&
    !phaseEvents?.some((event) => event.turn_id && phaseTurnIds?.includes(event.turn_id) &&
      event.type === "action" && event.state === "rejected");
  const foldable = segments.length > 0;

  return (
    <div
      data-testid={testIds.trace}
      aria-hidden={leaving || undefined}
      inert={leaving}
      className={cn(
        // A plain reply starts level with the logo, 2.5 px down.
        "aui-working-trace grid min-h-[2.5px] w-full grid-cols-[minmax(0,1fr)] motion-reduce:!transition-none",
        leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
      )}
      style={{
        transition:
          "grid-template-rows 200ms cubic-bezier(.22,.8,.26,1), opacity 160ms ease",
      }}
    >
      <div className={cn("min-h-0", leaving && "overflow-hidden")}>
        <div className="pb-3">
          <button
            ref={header}
            type="button"
            disabled={!foldable}
            onClick={() => {
              if (!running && !waiting) observedLiveWork.current = false;
              setOpen((value) => !value);
            }}
            aria-expanded={foldable ? open : undefined}
            aria-description={found && duration ? `Worked for ${duration}` : undefined}
            className={cn(
              "aui-working-trace-header animate-in fade-in group/head bg-aomi-bg type-row relative flex min-h-7 items-center gap-2.5 text-left font-normal duration-500 motion-reduce:animate-none",
              running || leaving
                ? // The padding covers steps scrolling under it; the text stays where
                  // the finished header has it.
                  "sticky -top-2 z-5 -mt-2 -mb-1 min-h-10 w-full pt-2 pb-1 shadow-[0_6px_6px_-2px_var(--aomi-bg)]"
                : "focus-visible:outline-aomi-ring rounded-control w-fit outline-offset-[3px] focus-visible:outline-2",
            )}
          >
            {(running || leaving) && (
              // Sending: a dot where the word will be. Both stay mounted, so one
              // becomes the other without anything moving.
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute left-0 flex size-2.5 transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none",
                  sending ? "scale-100 opacity-100" : "scale-[.3] opacity-0",
                )}
              >
                <span className="bg-aomi-fg size-2.5 animate-pulse rounded-full motion-reduce:animate-none" />
              </span>
            )}
            <span
              className={cn(
                "flex items-center gap-2 min-w-0 shrink-0 transition-[opacity,translate] duration-[420ms] ease-[cubic-bezier(.22,.8,.26,1)] motion-reduce:transition-none",
                sending
                  ? "-translate-x-1 opacity-0"
                  : "translate-x-0 opacity-100 delay-100",
              )}
            >
              {(working || found) && (
                <Motif name="orbit" state={working ? "working" : "still"} className="text-aomi-muted" />
              )}
              <Swap
                id={working || found ? "work" : waiting ? "waiting" : outcome}
                className="shrink-0"
              >
                {waiting && !leaving ? (
                  <span
                    role="status"
                    className="aui-working-waiting text-aomi-fg inline-flex items-center gap-2 font-medium"
                  >
                    <Motif name="pearl" state="held" className="text-aomi-warning" />
                    {waitingLabel}
                  </span>
                ) : leaving || outcome === "running" ? (
                  <span className="aui-working-shimmer font-medium">
                    Working
                  </span>
                ) : (
                  <span className="text-aomi-muted group-hover/head:text-aomi-fg transition-colors">
                    {found ? "Worked it out" : doneLabel ?? (duration ? "Worked for" : "Worked it out")}
                    {!found && duration && (
                      <>
                        {doneLabel ? " after " : " "}
                        <span className="text-aomi-fg font-medium">
                          {duration}
                        </span>
                      </>
                    )}
                  </span>
                )}
              </Swap>
            </span>
            {(running || leaving) && !sending && (
              <span
                data-flip="time"
                aria-label="Working time"
                className="text-aomi-muted type-meta type-figure"
              >
                {runningSeconds === 0 ? "0s" : formatDuration(runningSeconds)}
              </span>
            )}
            {quiet && (
              <span data-flip="quiet" className="text-aomi-muted type-meta">
                taking a bit longer
              </span>
            )}
            {!running && !leaving && stepCount > 0 && (
              <span
                data-flip="steps"
                className="text-aomi-muted type-meta type-figure"
              >
                {found && "· "}{stepCount} {stepCount === 1 ? "step" : "steps"}
              </span>
            )}
            {foldable && !sending && (
              <span data-flip="arrow">
                <CaretRightIcon
                  className={cn(
                    "text-aomi-muted group-hover/head:text-aomi-fg size-3 opacity-75 transition-[rotate,opacity,color] duration-300 group-hover/head:opacity-100",
                    open && "rotate-90",
                  )}
                />
              </span>
            )}
          </button>

          {foldable && (
            <Fold open={open}>
              <div
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") setPointerInside(true);
                }}
                onPointerLeave={() => setPointerInside(false)}
                onPointerCancel={() => setPointerInside(false)}
                onFocusCapture={(event) =>
                  setKeyboardInside(event.target.matches(":focus-visible"))
                }
                onBlurCapture={() => setKeyboardInside(false)}
                className={cn(
                  "flex flex-col gap-3",
                  // Two 28 px rows in a row carry their own air.
                  segments[0]?.kind === "text" ? "pt-3" : "pt-2",
                )}
              >
                {segments.map((segment, index) =>
                  segment.kind === "text" ? (
                    <div key={segment.key} className="aui-working-note">
                      <RenderedText
                        text={segment.text}
                        streaming={
                          running && !waiting && index === segments.length - 1
                        }
                      />
                    </div>
                  ) : segment.kind === "agent" ? (
                    <WorkingAgent
                      key={segment.key}
                      viewKey={segment.key}
                      agentId={segment.agentId}
                      run={segment.run}
                      tool={segment.tool}
                      review={segment.review}
                      active={running && segment.run?.status === "running"}
                      animate={running}
                    />
                  ) : (
                    <TraceBurst
                      key={segment.key}
                      viewKey={segment.key}
                      items={segment.items}
                      above={
                        multipleRequests && signature(segment.items[0])
                          ? undefined
                          : before[index]
                      }
                      live={running && index === segments.length - 1}
                      animate={running}
                    />
                  ),
                )}
              </div>
            </Fold>
          )}
        </div>
      </div>
    </div>
  );
};

export const RenderedText = memo(function RenderedText({
  text: source,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const text = useStreamingReply(source, streaming);
  // A turn stays live across tool calls and idle gaps. The cursor follows
  // visible text changes. Buffered Markdown alone does not restart it.
  const [idleText, setIdleText] = useState<string>();
  useEffect(() => {
    if (!streaming) return;
    const timeout = setTimeout(() => setIdleText(text), 650);
    return () => clearTimeout(timeout);
  }, [streaming, text]);
  const threadId = useChatView()?.threadId;
  const recorded = useRef(false);
  useLayoutEffect(() => {
    if (!recorded.current && text.trim()) {
      recorded.current = true;
      // DOM commit marker, not a claim about compositor paint or answer quality.
      performance.mark?.("aomi:answer-committed", {
        detail: { sessionId: threadId },
      });
    }
  }, [text, threadId]);
  return (
    <TextMessagePartProvider
      text={text}
      isRunning={streaming && !!text && idleText !== text}
    >
      <MarkdownText reply />
    </TextMessagePartProvider>
  );
});
