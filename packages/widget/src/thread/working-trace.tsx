"use client";

import { cn } from "@/lib/cn";
import {
  type FC,
  type RefObject,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { CaretRightIcon } from "@/icons/ui-icons";
import { LivingMark, type MarkState } from "@/ui/living-mark";
import { useRowMark } from "./assistant-message-row";
import { traceSucceeded } from "./trace-outcome";

import {
  useChatViewFlag,
  useChatView,
  type TaskRunState,
} from "@aomi-labs/react";
import type { CommitView, Event } from "@aomi-labs/client";
import {
  activeWorkDurationMs,
  phaseTimeMs,
  traceSegments,
  isFinished,
  stepOutcome,
  isSignatureStep as signature,
  type TraceSegment,
  type TraceItem as TraceRow,
} from "@aomi-labs/client/trace";
import { closeFrame } from "@aomi-labs/client/trace";
import { ReplyLabel, ReplyScope } from "./reply";
import { useStreamingReply } from "./streaming-reply";
import { MarkdownText } from "./markdown-text";
import { testIds } from "@/test-ids";
import {
  TraceBurst,
  type BurstItem,
  type DisplayToolPart,
} from "./trace-burst";
import { Swap, useCascade, useFlip } from "./trace-motion";
import { Fold } from "@/ui/aomi/fold";
import { holdStill } from "./use-follow";
import { WorkingAgent, agentStepCount, transcriptAgent } from "./working-agent";
import { formatDuration, plural } from "@/lib/format";
import { STATES } from "@/ui/aomi/states";

/** Interstitial prose and tool progress share one chronological trace. */

export { activeWorkDurationMs };
/** One rendered row of the trace, over this transcript's parts and runs. */
type TraceItem = TraceRow<DisplayToolPart, TaskRunState>;

/** Child steps an agent row contributes to the header step count. */
const childStepCount = (item: TraceItem): number =>
  item.kind === "agent"
    ? agentStepCount(item.run ?? transcriptAgent(item.agentId, item.tool))
    : 0;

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

/** The calls of every burst in a stretch of the trace. */
const burstsIn = (segments: readonly Segment[]) =>
  segments.flatMap((segment) =>
    segment.kind === "burst" ? [segment.items] : [],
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
  /** The chat's commits; the newest reply's mark waits for the ones it made. */
  commits?: readonly CommitView[];
  phaseTurnIds?: readonly string[];
  phaseBounds?: { start?: number; end?: number };
  /** The turn stopped at its work limit and can be continued. */
  paused?: boolean;
  /** The turn paused for the reader's signature or input; the work is not over. */
  waiting?: boolean;
  /** What it waits for is an answer, not a signature. */
  asking?: boolean;
  /** A guest page has room for one thing at a time: the trace, then the
   * question it asks, then the answer. */
  guest?: boolean;
  /** The chat's newest reply, whose mark keeps showing how it ended. */
  latest?: boolean;
  /** The message is still on its way; nothing counts yet. */
  sending?: boolean;
  /** A reply without any steps: the row closes and the answer moves up. */
  leaving?: boolean;
  /** How far the reply has come: what the answer goes on from. */
  reply?: RefObject<string | undefined>;
}> = ({
  viewKey = "trace",
  running,
  outcome = running ? "running" : "complete",
  items,
  collapseReady = true,
  startedAtMs,
  phaseEvents,
  commits,
  phaseTurnIds,
  phaseBounds,
  paused = false,
  waiting = false,
  asking = false,
  guest = false,
  latest = true,
  sending = false,
  leaving = false,
  reply,
}) => {
  const asks = guest && waiting && asking;
  const [open, setOpen] = useChatViewFlag(
    `${viewKey}:open`,
    !asks &&
      (running ||
        waiting ||
        paused ||
        outcome === "failed" ||
        outcome === "interrupted"),
  );
  const header = useFlip<HTMLButtonElement>();
  /** Focus inside moves up to the line that opens the trace again. */
  const fold = useCallback(() => {
    const active = document.activeElement;
    if (
      active !== header.current &&
      header.current?.nextElementSibling?.contains(active)
    )
      header.current.focus({ preventScroll: true });
    setOpen(false);
  }, [header, setOpen]);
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
    running && saved && (!saved.turnId || saved.turnId === turnId)
      ? saved.at
      : Date.now(),
  ).current;
  useLayoutEffect(() => {
    if (!view || !chatTrace) return;
    if (running)
      view.store.patch(view.threadId, { working: { turnId, at: observedAt } });
    else if (wasRunning.current)
      view.store.patch(view.threadId, { working: undefined });
  }, [view, chatTrace, running, turnId, observedAt]);
  const startedAt = useRef(Math.min(startedAtMs ?? observedAt, observedAt));
  const [clockMs, setClockMs] = useState(Date.now);
  // An earlier anchor can arrive after mount (e.g. the first task_started
  // event lands a beat later); only ever move the start backwards.
  if (startedAtMs !== undefined && startedAtMs < startedAt.current) {
    startedAt.current = startedAtMs;
  }

  useEffect(() => {
    if (!running || waiting) return;
    const update = () => setClockMs(Date.now());
    update();
    const timer = setInterval(update, 1_000);
    return () => clearInterval(timer);
  }, [running, waiting]);

  // The open interval is server-stamped but measured against this clock. Read
  // the offset off the newest event as it lands (delivery lag is seconds); a
  // skewed server clock would otherwise inflate the live count by the skew.
  // Never step back: a superseded row stops hearing of later turns.
  const newestEventMs = useRef(0);
  newestEventMs.current = (phaseEvents ?? []).reduce(
    (latest, event) => Math.max(latest, phaseTimeMs(event.occurred_at) || 0),
    newestEventMs.current,
  );
  const latestEventMs = newestEventMs.current;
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
  const firstPhase =
    phaseDuration === null || phaseBounds?.start
      ? undefined
      : phaseEvents?.find(
          (event) =>
            event.type === "turn_state_changed" &&
            event.turn_id === turnId &&
            event.state === "processing",
        );
  const started = phaseTimeMs(firstPhase?.occurred_at);
  const initialWait =
    started > 0 ? Math.max(0, started + clockSkewMs - observedAt) : 0;
  const persistedActiveMs =
    phaseDuration === null ? null : phaseDuration + initialWait;
  const runningSeconds = Math.max(
    0,
    Math.floor((persistedActiveMs ?? clockMs - startedAt.current) / 1_000),
  );

  const segments = useMemo(() => traceLines(items), [items]);
  const around = useMemo(
    () =>
      segments.map((_, index) => ({
        above: burstsIn(segments.slice(0, index)),
        later: burstsIn(segments.slice(index + 1)),
      })),
    [segments],
  );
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
  const lastNews = useRef({ news: -1, waiting, at: Date.now() });
  if (lastNews.current.news !== news || lastNews.current.waiting !== waiting)
    lastNews.current = { news, waiting, at: Date.now() };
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

  const asked = useRef(asks);
  useEffect(() => {
    if (asked.current === asks) return;
    asked.current = asks;
    if (asks) fold();
    else if (running) setOpen(true);
  }, [asks, running, fold, setOpen]);

  // Fold once per completed turn. Inspecting a step only defers the fold
  // while the reader is there, but a guest's answer always comes into view. A
  // deliberate reopen after the answer sticks.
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
      (!guest && (pointerInside || keyboardInside))
    )
      return;
    observedLiveWork.current = false;
    holdStill(header.current, 420);
    fold();
  }, [
    fold,
    guest,
    collapseReady,
    outcome,
    paused,
    running,
    waiting,
    pointerInside,
    keyboardInside,
  ]);

  const completedSeconds =
    persistedActiveMs === null ? elapsed : persistedActiveMs / 1_000;
  const duration =
    completedSeconds != null
      ? formatDuration(Math.max(1, Math.round(completedSeconds)))
      : undefined;
  const doneLabel =
    outcome === "failed"
      ? STATES.failed.label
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
  const foldable = segments.length > 0;
  /** A row in view is at work, and says so itself. */
  const stepping =
    open &&
    items.some((item) =>
      item.kind === "agent"
        ? item.run?.status === "running"
        : item.kind === "tool"
          ? !isFinished(item.tool)
          : item.kind === "read" && !item.parts.every(isFinished),
    );
  const working = running || waiting;
  const body = useCascade<HTMLDivElement>(open, {
    peel: !working,
    live: running,
  });

  const mark = ((): MarkState => {
    if (sending) return "hello";
    if (waiting && !leaving) return asking ? "ask" : "wait";
    if (running) return "work";
    // A plain reply set out to do nothing, so it has nothing to show for it.
    if (!latest || leaving || paused) return "idle";
    if (outcome === "failed") return "fail";
    return outcome === "complete" &&
      traceSucceeded({
        items,
        commits,
        events: phaseEvents,
        turnIds: phaseTurnIds,
      })
      ? "done"
      : "idle";
  })();
  useRowMark(mark);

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
          "grid-template-rows var(--aomi-duration-slow) var(--aomi-ease-out), opacity var(--aomi-duration-slow) ease",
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
            className={cn(
              "aui-working-trace-header animate-in fade-in group/head bg-aomi-bg type-row duration-slow relative flex min-h-7 items-center gap-2.5 text-left font-normal motion-reduce:animate-none",
              running || leaving
                ? // The padding covers steps scrolling under it; the text stays where
                  // the finished header has it.
                  "sticky -top-2 z-5 -mt-2 -mb-1 min-h-10 w-full pt-2 pb-1 shadow-[0_6px_6px_-2px_var(--aomi-bg)]"
                : "focus-visible:outline-aomi-ring rounded-control w-fit outline-offset-[3px] focus-visible:outline-2",
            )}
          >
            <LivingMark state={mark} size={18} className="md:hidden" />
            <span
              className={cn(
                "duration-slow ease-aomi block min-w-0 shrink-0 transition-[opacity,translate] motion-reduce:transition-none",
                sending
                  ? "-translate-x-1 opacity-0"
                  : "translate-x-0 opacity-100 delay-75",
              )}
            >
              <Swap
                id={leaving ? "running" : waiting ? "waiting" : outcome}
                className="shrink-0"
              >
                {waiting && !leaving ? (
                  <span
                    role="status"
                    className="aui-working-waiting text-aomi-fg font-medium"
                  >
                    {asking ? "Waiting for your input" : STATES.toSign.label}
                  </span>
                ) : leaving || outcome === "running" ? (
                  <span
                    // One line shimmers: the running step, or this.
                    className={
                      stepping ? "text-aomi-muted" : "aui-working-shimmer"
                    }
                  >
                    {STATES.working.label}
                  </span>
                ) : (
                  <span className="text-aomi-muted group-hover/head:text-aomi-fg transition-colors">
                    {doneLabel ?? (duration ? "Worked for" : "Finished")}
                    {duration && (
                      <>
                        {doneLabel ? " after " : " "}
                        <span className="text-aomi-fg font-medium">
                          {duration}
                        </span>
                      </>
                    )}
                    {stepCount > 0 && ` · ${plural(stepCount, "step")}`}
                  </span>
                )}
              </Swap>
            </span>
            {(running || leaving) && !sending && (
              <span
                data-flip="time"
                aria-label="Working time"
                // In with the word beside it.
                className="text-aomi-muted type-meta duration-slow tabular-nums transition-opacity delay-75 motion-reduce:transition-none starting:opacity-0"
              >
                {runningSeconds === 0 ? "0s" : formatDuration(runningSeconds)}
              </span>
            )}
            {quiet && (
              <span data-flip="quiet" className="text-aomi-muted type-meta">
                taking a bit longer
              </span>
            )}
            {foldable && !sending && (
              <span data-flip="arrow">
                <CaretRightIcon
                  className={cn(
                    "text-aomi-muted group-hover/head:text-aomi-fg duration-slow size-3 opacity-75 transition-[rotate,opacity,color] group-hover/head:opacity-100",
                    open && "rotate-90",
                  )}
                />
              </span>
            )}
          </button>

          {foldable && (
            <Fold
              keep
              open={open}
              className={cn(!open && !working && "delay-75")}
            >
              <div
                ref={body}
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
                  "aui-working-trace-body flex flex-col gap-3",
                  // Two 28 px rows in a row carry their own air.
                  segments[0]?.kind === "text" ? "pt-3" : "pt-2",
                )}
              >
                {segments.map((segment, index) =>
                  segment.kind === "text" ? (
                    <div key={segment.key} className="aui-working-note">
                      <RenderedText
                        text={segment.text}
                        shared={reply}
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
                          : around[index]!.above
                      }
                      live={running && index === segments.length - 1}
                      animate={running}
                      later={around[index]!.later}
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

/** The references in a text, one a line; replies the reader can send are not
 * drawn in it. */
const referencesIn = (text: string) =>
  [
    ...new Set(
      Array.from(text.matchAll(/\{\{(?!prompt:)([^{}\s]+)\}\}/g), (m) => m[1]),
    ),
  ].join("\n");

/** The references a reply is about to say, drawn out of sight: their names and
 * marks load while the words before them are still coming in. */
const Upcoming = memo(function Upcoming({
  ids,
  box,
}: {
  ids: string;
  box: RefObject<HTMLSpanElement | null>;
}) {
  if (!ids) return null;
  return (
    <span ref={box} hidden aria-hidden>
      <ReplyScope>
        {ids.split("\n").map((id) => (
          <span key={id} data-reference={id}>
            <ReplyLabel id={id} />
          </span>
        ))}
      </ReplyScope>
    </span>
  );
});

export const RenderedText = memo(function RenderedText({
  text: source,
  foldDetails = false,
  streaming = false,
  shared,
}: {
  text: string;
  foldDetails?: boolean;
  streaming?: boolean;
  /** How far the turn's reply has come, from its trace to its answer. */
  shared?: RefObject<string | undefined>;
}) {
  const upcoming = useRef<HTMLSpanElement>(null);
  const ready = useCallback(
    (id: string) =>
      !upcoming.current?.querySelector(
        `[data-reference="${CSS.escape(id)}"] [data-mark-loading]`,
      ),
    [],
  );
  const text = useStreamingReply(source, streaming, shared, ready);
  const partial = streaming || text !== source;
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
    <>
      <TextMessagePartProvider
        text={partial ? closeFrame(text) : text}
        isRunning={streaming && !!text && idleText !== text}
      >
        <MarkdownText reply foldDetails={foldDetails} partial={partial} />
      </TextMessagePartProvider>
      {partial && (
        <Upcoming
          ids={referencesIn(source.slice(text.length))}
          box={upcoming}
        />
      )}
    </>
  );
});
