"use client";

import { cn } from "@/lib/cn";
import { type FC, memo, useEffect, useRef } from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { CaretRightIcon, ClockIcon, XIcon } from "@/icons/ui-icons";

import { useChatViewFlag } from "@aomi-labs/react";
import { MarkdownText } from "./markdown-text";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { ToolChipView } from "./tool-chip";
import { chipIcon, isZeroAmount, type StepView } from "./trace-display";
import { testIds } from "@/test-ids";

export { ToolChipView } from "./tool-chip";

/**
 * The primitive rows shared by the mother trace (`working-trace.tsx`) and a
 * delegated agent's subtree (`working-agent.tsx`).
 *
 * They live here rather than in `working-trace.tsx` because the trace imports
 * `WorkingAgent` and the agent renders these rows — keeping them in a leaf
 * module avoids an import cycle between the two. Nothing in here knows about
 * transcript parts or task runs: callers hand over a step's view.
 */

export const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const toDetailString = (result: unknown): string =>
  typeof result === "string" ? result : JSON.stringify(result, null, 2);

/**
 * The expanded args/result box. Capped to ~20 lines (`max-h-[26rem]`) and made
 * scrollable beyond that, so a long tool payload (e.g. a full transaction dump
 * of raw calldata) scrolls in place instead of marching the trace — and the
 * answer below it — far down the page.
 */
export const DETAIL_BOX_CLASS =
  "border-aomi-border bg-aomi-surface text-aomi-muted max-h-[26rem] overflow-auto whitespace-pre-wrap break-words rounded-control border p-2 type-address leading-relaxed";

const MAX_VISIBLE_CHIPS = 3;

/** The marker in a row's icon column: the step's icon, or how it ended. */
export const StepMarker: FC<{ view: StepView; active: boolean }> = ({
  view,
  active,
}) => {
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(view.icon, packages);
  if (view.done && !active) {
    if (view.outcome === "failed")
      return <XIcon className="text-aomi-danger size-3.5" />;
    if (view.outcome === "waiting")
      return <ClockIcon className="text-aomi-muted size-3.5" />;
    return <Icon className="text-aomi-muted size-4" />;
  }
  return <Icon className="text-aomi-muted size-3.5" />;
};

/**
 * One step, as a flat row: marker · title · chips, with an optional
 * click-to-open detail holding the raw args/result, or a group's members.
 * The title is one line; what does not fit is cut off.
 *
 * `active` is the single live signal: the title shimmers while it is set.
 */
export const ToolStepRow: FC<{
  viewKey?: string;
  view: StepView;
  argsText?: string;
  detailText?: string;
  /** A group's own steps, listed when the row opens. */
  members?: readonly StepView[];
  active: boolean;
  animate: boolean;
  animateUpdates?: boolean;
  className?: string;
}> = ({
  viewKey,
  view,
  argsText,
  detailText,
  members,
  active,
  animate,
  animateUpdates = false,
  className,
}) => {
  const [open, setOpen] = useChatViewFlag(
    `step:${viewKey ?? view.title + (argsText ?? "")}`,
    false,
  );
  const hasDetail =
    members !== undefined || detailText !== undefined || argsText !== undefined;
  const shownChips = view.chips.slice(0, MAX_VISIBLE_CHIPS);
  const chipKeys = shownChips.map((chip) => `${chip.kind}:${chip.label}`);
  const seenChipKeys = useRef(new Set(animate ? [] : chipKeys));
  useEffect(() => {
    chipKeys.forEach((key) => seenChipKeys.current.add(key));
  });

  return (
    <div
      data-quiet={view.quiet || undefined}
      className={cn(
        "aui-working-step py-[9px]",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 duration-slow motion-reduce:animate-none",
        className,
      )}
    >
      <button
        type="button"
        disabled={!hasDetail}
        onClick={() => setOpen((o) => !o)}
        data-testid={testIds.traceStep}
        className="aui-working-step-header group/step flex w-full min-w-0 items-center gap-2.5 text-left disabled:cursor-default"
      >
        <span className="relative flex size-4 shrink-0 items-center justify-center">
          <StepMarker view={view} active={active} />
        </span>
        <span
          title={view.by ? `${view.title} · ${view.by}` : undefined}
          className={cn(
            "type-meta min-w-0 flex-1 truncate",
            active
              ? "aui-working-shimmer"
              : view.quiet
                ? "text-aomi-muted"
                : "text-aomi-fg",
          )}
        >
          {view.title}
        </span>
        {/* Detail affordance stays quiet until the row is hovered (or open). */}
        {hasDetail && (
          <CaretRightIcon
            className={cn(
              "text-aomi-muted-soft size-3 shrink-0 transition-[transform,opacity]",
              open
                ? "rotate-90 opacity-100"
                : "opacity-0 group-hover/step:opacity-100",
            )}
          />
        )}
      </button>

      {shownChips.length > 0 && (
        <div className="aui-working-step-chips ml-[26px] mt-2 flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden">
          {shownChips.map((chip, i) => (
            <ToolChipView
              key={chipKeys[i]}
              chip={chip}
              index={i}
              animate={
                animate ||
                (animateUpdates && !seenChipKeys.current.has(chipKeys[i]!))
              }
            />
          ))}
        </div>
      )}

      {open && hasDetail && (
        <div className="aui-working-step-detail ml-[26px] mt-3 flex flex-col gap-1.5">
          {members ? (
            <GroupMembers members={members} />
          ) : (
            <>
              {argsText && <pre className={DETAIL_BOX_CLASS}>{argsText}</pre>}
              {detailText !== undefined && (
                <pre className={DETAIL_BOX_CLASS}>{detailText}</pre>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

/** A group's steps, one line each: who (wallet), where (chain), what it found. */
const GroupMembers: FC<{ members: readonly StepView[] }> = ({ members }) => {
  const { packages } = useTraceAttribution();
  return (
    <div
      data-testid="trace-group-members"
      className="border-aomi-border bg-aomi-surface rounded-control divide-aomi-border-soft divide-y border px-2"
    >
      {members.map((member, index) => {
        const who =
          member.chips.find((chip) => chip.kind === "wallet") ??
          member.chips.find((chip) => chip.kind !== "chain");
        const chain = member.chips.find((chip) => chip.kind === "chain");
        const amount = member.chips.find((chip) => chip.kind === "amount");
        const Who = traceIcon(who ? chipIcon(who) : member.icon, packages);
        const Chain = chain && traceIcon(chain.icon, packages);
        return (
          <div
            key={index}
            className={cn(
              "type-label flex min-h-[30px] min-w-0 items-center gap-2",
              amount && isZeroAmount(amount)
                ? "text-aomi-muted"
                : "text-aomi-fg",
            )}
          >
            <Who className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {who?.label ?? member.title}
            </span>
            {chain && Chain && (
              <span className="text-aomi-muted inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <Chain className="size-3.5" />
                {chain.label}
              </span>
            )}
            {amount && (
              <span className="min-w-[76px] shrink-0 whitespace-nowrap text-right tabular-nums">
                {amount.label}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};

/**
 * An interstitial line — the model (or a delegated child) talking between tool
 * calls. Rendered as a muted markdown note with a dot marker in the icon column
 * so it lines up with the tool steps on the rail (in order, inside the trace —
 * not in the answer). `active` makes it the single live signal.
 */
export const WorkingNote: FC<{
  text: string;
  animate: boolean;
  active?: boolean;
}> = memo(function WorkingNote({
  text,
  animate,
  active = false,
}: {
  text: string;
  animate: boolean;
  active?: boolean;
}) {
  return (
    <div
      className={cn(
        "aui-working-note flex items-start gap-2 py-1",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 duration-slow motion-reduce:animate-none",
      )}
    >
      <span
        className="relative flex h-[19px] w-4 shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        <span className="bg-aomi-muted-soft size-1 rounded-full" />
      </span>
      <div
        className={cn(
          "type-meta min-w-0 flex-1 leading-5 [&_p+p]:mt-2 [&_p]:my-0",
          active ? "aui-working-shimmer font-medium" : "text-aomi-muted",
        )}
      >
        <TextMessagePartProvider text={text}>
          <MarkdownText />
        </TextMessagePartProvider>
      </div>
    </div>
  );
});
