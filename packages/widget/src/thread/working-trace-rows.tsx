"use client";

import { cn } from "@/lib/cn";
import { type FC, memo, useEffect, useRef } from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import {
  CaretRightIcon,
  ClockIcon,
  ProhibitIcon,
  XIcon,
} from "@/icons/ui-icons";

import { useChatViewFlag } from "@aomi-labs/react";
import { MarkdownText } from "./markdown-text";
import type { InterpretedToolStep } from "@aomi-labs/client/trace";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { ToolChipView } from "./tool-chip";
import { noise } from "./trace-labels";
import { testIds } from "@/test-ids";

export { ToolChipView } from "./tool-chip";

/**
 * The primitive rows shared by the mother trace (`working-trace.tsx`) and a
 * delegated agent's subtree (`working-agent.tsx`).
 *
 * They live here rather than in `working-trace.tsx` because the trace imports
 * `WorkingAgent` and the agent renders these rows — keeping them in a leaf
 * module avoids an import cycle between the two. Nothing in here knows about
 * transcript parts or task runs: callers hand over an already-interpreted step.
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

const MAX_VISIBLE_CHIPS = 4;

/**
 * One interpreted tool call, as a flat row: marker · title · chips, with an
 * optional click-to-open `<pre>` detail holding the raw args/result.
 *
 * `done` drives the check/X marker (the interpreted icon shows until then) and
 * `active` is the single live signal — the title shimmers while it is set.
 */
export const ToolStepRow: FC<{
  viewKey?: string;
  interpretation: InterpretedToolStep;
  /** The line shown for the step; its decoded title otherwise. */
  label?: string;
  argsText?: string;
  detailText?: string;
  done: boolean;
  active: boolean;
  animate: boolean;
  animateUpdates?: boolean;
  className?: string;
}> = ({
  viewKey,
  interpretation,
  label = interpretation.title,
  argsText,
  detailText,
  done,
  active,
  animate,
  animateUpdates = false,
  className,
}) => {
  const [open, setOpen] = useChatViewFlag(
    `step:${viewKey ?? interpretation.title + (argsText ?? "")}`,
    false,
  );
  const hasDetail = detailText !== undefined || argsText !== undefined;
  const { packages } = useTraceAttribution();
  const brought = interpretation.chips.find((chip) => chip.packageId);
  const Icon =
    packages?.find((item) => item.id === brought?.packageId)?.Icon ??
    traceIcon(brought?.icon ?? interpretation.icon);
  const outcome =
    interpretation.outcome ?? (interpretation.failed ? "failed" : "success");
  const said = label.toLowerCase();
  const visibleChips = interpretation.chips.filter(
    (chip) =>
      chip.icon != null &&
      !said.includes(chip.label.toLowerCase()) &&
      (chip.essential || chip.attribution || !noise(chip.label)),
  );
  const attributionChips = visibleChips.filter((chip) => chip.attribution);
  const dataChips = visibleChips.filter((chip) => !chip.attribution);
  const essential = dataChips.filter((chip) => chip.essential);
  const available = Math.max(0, MAX_VISIBLE_CHIPS - essential.length);
  const selected = new Set([
    ...attributionChips,
    ...essential,
    ...dataChips.filter((chip) => !chip.essential).slice(0, available),
  ]);
  const shownChips = [
    ...dataChips.filter((chip) => selected.has(chip)),
    ...attributionChips,
  ];
  const chipKeys = visibleChips.map(
    (chip) => chip.key ?? chip.id ?? chip.label.toLowerCase(),
  );
  const shownChipKeys = shownChips.map(
    (chip) => chip.key ?? chipKeys[visibleChips.indexOf(chip)],
  );
  const seenChipKeys = useRef(new Set(animate ? [] : chipKeys));
  useEffect(() => {
    chipKeys.forEach((key) => seenChipKeys.current.add(key));
  });

  return (
    <div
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
        className="aui-working-step-header group/step flex w-full items-center gap-2.5 text-left disabled:cursor-default"
      >
        <span className="relative flex size-4 shrink-0 items-center justify-center">
          {done && !active ? (
            outcome === "failed" ? (
              <XIcon className="text-aomi-danger size-3.5" />
            ) : outcome === "cancelled" ? (
              <ProhibitIcon className="text-aomi-danger size-3.5" />
            ) : outcome === "waiting" || outcome === "incomplete" ? (
              <ClockIcon className="text-aomi-muted size-3.5" />
            ) : (
              <Icon className="text-aomi-muted size-4" />
            )
          ) : (
            <Icon className="text-aomi-muted size-3.5" />
          )}
        </span>
        <span
          className={cn(
            "line-clamp-2 flex-1 type-meta",
            active ? "aui-working-shimmer" : "text-aomi-fg",
          )}
        >
          {label}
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
        <div className="aui-working-step-chips ml-[26px] mt-2 flex max-w-full flex-wrap items-center gap-1.5">
          {shownChips.map((chip, i) => (
            <ToolChipView
              key={shownChipKeys[i]}
              chip={chip}
              index={i}
              animate={
                animate ||
                (animateUpdates && !seenChipKeys.current.has(shownChipKeys[i]))
              }
            />
          ))}
        </div>
      )}

      {open && hasDetail && (
        <div className="aui-working-step-detail ml-[26px] mt-3 flex flex-col gap-1.5">
          {argsText && <pre className={DETAIL_BOX_CLASS}>{argsText}</pre>}
          {detailText !== undefined && (
            <pre className={DETAIL_BOX_CLASS}>{detailText}</pre>
          )}
        </div>
      )}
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
          "min-w-0 flex-1 type-meta leading-5 [&_p+p]:mt-2 [&_p]:my-0",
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
