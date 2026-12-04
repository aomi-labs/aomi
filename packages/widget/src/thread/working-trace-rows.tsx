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
import type { DisplayChip } from "@aomi-labs/client";
import {
  chipLabel,
  chipTitle,
  isEmptyAmount,
  statusLabel,
  type StepView,
} from "./trace-display";
import { testIds } from "@/test-ids";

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

/** A key per chip that survives reordering: what it names (kind, label,
 * chain, address), and an occurrence number for exact repeats. */
const chipKeysOf = (chips: readonly DisplayChip[]): string[] => {
  const seen = new Map<string, number>();
  return chips.map((chip) => {
    const key = [
      chip.kind,
      chip.label,
      "chain" in chip ? chip.chain : "",
      "address" in chip ? chip.address : "",
    ].join("|");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key}#${n}` : key;
  });
};

/** How a step stands, for screen readers and the status mark; a failed one
 * in the host's words ("Not sent"). */
const statusText = (view: StepView): string =>
  !view.done
    ? "Running"
    : view.outcome === "failed"
      ? (statusLabel(view) ?? "Failed")
      : view.outcome === "waiting"
        ? "Waiting"
        : view.outcome === "unknown"
          ? "Finished"
          : "Done";

/** A failed or waiting step's mark after its title, in the muted ink. */
const StatusMark: FC<{ view: StepView }> = ({ view }) => {
  const Mark =
    view.done && view.outcome === "failed"
      ? XIcon
      : view.done && view.outcome === "waiting"
        ? ClockIcon
        : undefined;
  return (
    <>
      <span className="sr-only">{statusText(view)}</span>
      {Mark && (
        <Mark
          data-status={view.outcome}
          aria-hidden="true"
          className="text-aomi-muted size-3 shrink-0"
        />
      )}
    </>
  );
};

/** A row's raw detail: the call's args and result. */
const Detail: FC<{ argsText?: string; detailText?: string }> = ({
  argsText,
  detailText,
}) => (
  <>
    {argsText && <pre className={DETAIL_BOX_CLASS}>{argsText}</pre>}
    {detailText !== undefined && (
      <pre className={DETAIL_BOX_CLASS}>{detailText}</pre>
    )}
  </>
);

/** One member of a group row, with the raw detail behind its own toggle. */
export type GroupMember = {
  /** The original call's key. */
  key: string;
  view: StepView;
  argsText?: string;
  detailText?: string;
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
  members?: readonly GroupMember[];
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
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(view.icon, packages, view.badge);
  const shownChips = view.chips.slice(0, MAX_VISIBLE_CHIPS);
  const chipKeys = chipKeysOf(shownChips);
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
          <Icon
            className={cn(
              "text-aomi-muted",
              view.done && !active ? "size-4" : "size-3.5",
            )}
          />
        </span>
        <span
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
        <StatusMark view={view} />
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
              // The lead mark already shows this package's logo.
              bare={chip.kind === "contract" && chip.icon === view.icon}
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
            <div
              data-testid="trace-group-members"
              className="border-aomi-border bg-aomi-surface rounded-control divide-aomi-border-soft divide-y border px-2"
            >
              {members.map((member) => (
                <GroupMemberRow key={member.key} member={member} />
              ))}
            </div>
          ) : (
            <Detail argsText={argsText} detailText={detailText} />
          )}
        </div>
      )}
    </div>
  );
};

/** A group's step on one line: who (wallet, else the step's title), where
 * (chain) and its other chips; it opens its raw detail. */
const GroupMemberRow: FC<{ member: GroupMember }> = ({ member }) => {
  const { packages } = useTraceAttribution();
  const [open, setOpen] = useChatViewFlag(`member:${member.key}`, false);
  const { view, argsText, detailText } = member;
  const who = view.chips.find((chip) => chip.kind === "wallet");
  const chain = view.chips.find((chip) => chip.kind === "chain");
  const rest = view.chips.filter((chip) => chip !== who && chip !== chain);
  const amount = rest.find((chip) => chip.kind === "amount");
  const Who = traceIcon(who?.icon ?? view.icon, packages);
  const Chain = chain && traceIcon(chain.icon, packages);
  const hasDetail = argsText !== undefined || detailText !== undefined;
  return (
    <div>
      <button
        type="button"
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "type-label group/member flex min-h-[30px] w-full min-w-0 items-center gap-2 text-left disabled:cursor-default",
          amount && isEmptyAmount(amount) ? "text-aomi-muted" : "text-aomi-fg",
        )}
      >
        <Who className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {who?.label ?? view.title}
        </span>
        {chain && Chain && (
          <span className="text-aomi-muted inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <Chain className="size-3.5" />
            {chain.label}
          </span>
        )}
        {rest.slice(0, 2).map((chip, index) => (
          <span
            key={index}
            data-member-chip={chip.kind}
            title={chipTitle(chip)}
            className="min-w-0 max-w-[45%] shrink truncate whitespace-nowrap text-right tabular-nums"
          >
            {chipLabel(chip)}
          </span>
        ))}
        {hasDetail && (
          <CaretRightIcon
            className={cn(
              "text-aomi-muted-soft size-3 shrink-0 transition-[transform,opacity]",
              open
                ? "rotate-90 opacity-100"
                : "opacity-0 group-hover/member:opacity-100",
            )}
          />
        )}
      </button>
      {open && hasDetail && (
        <div className="flex flex-col gap-1.5 pb-2">
          <Detail argsText={argsText} detailText={detailText} />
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
