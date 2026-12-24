"use client";

import { cn } from "@/lib/cn";
import { type FC, memo, useRef } from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { CaretRightIcon, ClockIcon, XIcon } from "@/icons/ui-icons";

import { useChatViewFlag } from "@aomi-labs/react";
import { MarkdownText } from "./markdown-text";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { chipGlyph, ToolChipView } from "./tool-chip";
import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  chipKey,
  chipLabel,
  chipTitle,
  isEmptyAmount,
  memberChips,
  statusLabel,
  type StepView,
  type TraceToolPart,
} from "@aomi-labs/client/trace";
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

/** A key per chip that survives reordering: what it names, and an
 * occurrence number for exact repeats. */
const chipKeysOf = (chips: readonly DisplayChip[]): string[] => {
  const seen = new Map<string, number>();
  return chips.map((chip) => {
    const key = chipKey(chip);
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

type Details = NonNullable<Display["details"]>;
type DetailProps = {
  details?: Details;
  argsText?: string;
  detailText?: string;
};

/** A row has something to open: decoded details or raw args/result. */
const hasDetailOf = (view: StepView, argsText?: string, detailText?: string) =>
  detailText !== undefined ||
  (!view.portfolio &&
    (!!view.display?.details?.length || argsText !== undefined));

// A failed call can echo a requested time or label as a "Result".
// The flat row already shows every pill. Keep the last decoded field
// when removing it would fall back to raw arguments and output.
function rowDetails(view: StepView) {
  const details = view.display?.details;
  if (view.outcome !== "failed" || !details?.length) return details;
  const kept = details.filter(
    ({ label, chip, value }) =>
      label !== "Result" ||
      chip?.kind !== "text" ||
      value != null ||
      !view.chips.some(
        (row) =>
          row.kind === "text" &&
          row.label === chip.label &&
          row.icon === chip.icon,
      ),
  );
  return kept.length ? kept : details;
}

/** What the host decoded: the function, each typed result field by name (an
 * address as the chip that names it), the staged call (an argument a line),
 * setup. A long value wraps, never cut. */
const DecodedDetails: FC<{ details: Details }> = ({ details }) => (
  <dl
    data-testid="trace-details"
    className="border-aomi-border bg-aomi-surface rounded-control type-label grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 border p-2"
  >
    {details.map(({ label, value, chip }, index) => (
      <div key={index} className="contents">
        <dt className="text-aomi-muted max-w-[12rem] min-w-0 break-words">
          {label}
        </dt>
        <dd className="flex min-w-0 justify-start">
          {chip ? (
            <ToolChipView chip={chip} compact />
          ) : (
            <span className="type-address text-aomi-fg min-w-0 [overflow-wrap:anywhere]">
              {value}
            </span>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

/** A row's detail: what the host decoded (every built-in step), else the
 * call's raw args and result (a package or unknown tool that decodes
 * nothing). */
const Detail: FC<DetailProps> = ({ details, argsText, detailText }) =>
  details?.length ? (
    <DecodedDetails details={details} />
  ) : (
    <>
      {argsText && <pre className={DETAIL_BOX_CLASS}>{argsText}</pre>}
      {detailText !== undefined && (
        <pre className={DETAIL_BOX_CLASS}>{detailText}</pre>
      )}
    </>
  );

/** One member of a group row, with its detail behind its own toggle. */
export type GroupMember = {
  /** The original call's key. */
  key: string;
  view: StepView;
  argsText?: string;
  detailText?: string;
};

/**
 * One step, as a flat row: marker · title · chips, with an optional
 * click-to-open detail (decoded fields, else raw args/result), or a group's
 * members. The title is one line; every pill shows on the line under it.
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
  const details = rowDetails(view);
  const count = members ? `${members.length} calls` : undefined;
  const warning = view.chips.find(
    (chip) => chip.kind === "text" && chip.icon === "glyph:warning",
  )?.label;
  const hasDetail =
    members !== undefined || hasDetailOf(view, argsText, detailText);
  const toggle = () => hasDetail && setOpen((o) => !o);
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(view.icon, packages);
  // The host sends at most four chips and a status, in its order.
  const chipKeys = chipKeysOf(view.chips);
  // A chip that arrives on a live row keeps its arrival class, so the next
  // render can't cut the pop short; the ones the row mounted with never pop.
  const mountedChipKeys = useRef(new Set(animate ? [] : chipKeys));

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
        aria-expanded={hasDetail ? open : undefined}
        onClick={toggle}
        data-testid={testIds.traceStep}
        data-group-size={members?.length}
        aria-label={
          count || warning
            ? [view.title, count, warning, statusText(view)]
                .filter(Boolean)
                .join(", ")
            : undefined
        }
        className="aui-working-step-header group/step -my-1.5 flex w-full min-w-0 scroll-mt-12 items-center gap-2.5 py-1.5 text-left disabled:cursor-default"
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
        {/* Touch screens have no hover to reveal the detail affordance. */}
        {hasDetail && (
          <CaretRightIcon
            className={cn(
              "text-aomi-muted-soft size-3 shrink-0 transition-[transform,opacity]",
              open
                ? "rotate-90 opacity-100"
                : "opacity-0 group-hover/step:opacity-100 group-focus-visible/step:opacity-100 pointer-coarse:opacity-100",
            )}
          />
        )}
      </button>

      {view.chips.length > 0 && (
        // A click on the pills opens the row too, except on a pill's own
        // button (an amount's exact value).
        <div
          onClick={(event) => {
            if (!(event.target as Element).closest("button")) toggle();
          }}
          className={cn(
            "aui-working-step-chips mt-2 ml-[26px] flex max-w-full min-w-0 flex-wrap items-center gap-1.5",
            hasDetail && "cursor-pointer",
          )}
        >
          {view.chips.map((chip, i) => (
            <ToolChipView
              key={chipKeys[i]}
              chip={chip}
              index={i}
              animate={
                animate ||
                (animateUpdates && !mountedChipKeys.current.has(chipKeys[i]!))
              }
            />
          ))}
        </div>
      )}

      {open && hasDetail && (
        <div className="aui-working-step-detail mt-3 ml-[26px] flex flex-col gap-1.5">
          {members ? (
            <div
              data-testid="trace-group-members"
              className="border-aomi-border bg-aomi-surface rounded-control divide-aomi-border-soft divide-y border px-2"
            >
              {members.map((member) => (
                <GroupMemberRow key={member.key} member={member} group={view} />
              ))}
            </div>
          ) : (
            <Detail
              details={details}
              argsText={argsText}
              detailText={detailText}
            />
          )}
        </div>
      )}
    </div>
  );
};

/** Who or what a member is about, first match: the person's wallet, a
 * token, a package contract, a stranger, then where it ran. */
const SUBJECTS: readonly DisplayChip["kind"][] = [
  "wallet",
  "token",
  "contract",
  "address",
  "text",
  "chain",
];

/** A group's step on one line: what it alone is about (its subject, else
 * its title) and what it found; it opens its own detail. */
const GroupMemberRow: FC<{ member: GroupMember; group: StepView }> = ({
  member,
  group,
}) => {
  const { packages } = useTraceAttribution();
  const [open, setOpen] = useChatViewFlag(`member:${member.key}`, false);
  const { view, argsText, detailText } = member;
  const own = memberChips(view, group);
  const warning = own.find(
    (chip) => chip.kind === "text" && chip.icon === "glyph:warning",
  );
  const subject = SUBJECTS.flatMap(
    (kind) => own.find((chip) => chip !== warning && chip.kind === kind) ?? [],
  )[0];
  const label = subject ? chipLabel(subject) : view.title;
  const rest = own.filter((chip) => chip !== subject && chip !== warning);
  // Keep the original one-line summary. Incomplete evidence must stay visible.
  const quote = rest.find(
    (chip) =>
      (chip.kind === "amount" || chip.kind === "unbound") &&
      chip.basis === "quoted",
  );
  const shown = warning
    ? [...(quote ? [quote] : rest.slice(0, 1)), warning]
    : rest.slice(0, 2);
  const amount = rest.find((chip) => chip.kind === "amount");
  const Who =
    (subject && chipGlyph(subject, packages)) ?? traceIcon(view.icon, packages);
  const details = view.display?.details;
  const hasDetail = hasDetailOf(view, argsText, detailText);
  return (
    <div>
      <button
        type="button"
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        onClick={() => setOpen((value) => !value)}
        aria-label={[label, ...shown.map(chipLabel)].join(", ")}
        className={cn(
          "type-label group/member flex min-h-[30px] w-full min-w-0 items-center gap-2 text-left disabled:cursor-default",
          amount && isEmptyAmount(amount) ? "text-aomi-muted" : "text-aomi-fg",
        )}
      >
        <Who className="size-3.5 shrink-0" />
        <span
          title={subject && chipTitle(subject)}
          className="min-w-0 flex-1 truncate whitespace-nowrap"
        >
          {label}
        </span>
        {shown.map((chip, index) => (
          <span
            key={index}
            data-member-chip={chip.kind}
            title={chipTitle(chip)}
            className="max-w-[45%] min-w-0 shrink truncate text-right whitespace-nowrap tabular-nums"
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
                : "opacity-0 group-hover/member:opacity-100 group-focus-visible/member:opacity-100 pointer-coarse:opacity-100",
            )}
          />
        )}
      </button>
      {open && hasDetail && (
        <div className="flex flex-col gap-1.5 pb-2">
          <Detail
            details={details}
            argsText={argsText}
            detailText={detailText}
          />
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
  tools: readonly TraceToolPart[];
  workflow: boolean;
  text: string;
  animate: boolean;
  active?: boolean;
}> = memo(function WorkingNote({
  tools,
  workflow,
  text,
  animate,
  active = false,
}: {
  tools: readonly TraceToolPart[];
  workflow: boolean;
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
          "type-meta min-w-0 flex-1 leading-5 [&_p]:my-0 [&_p+p]:mt-2",
          active ? "aui-working-shimmer font-medium" : "text-aomi-muted",
        )}
      >
        <TextMessagePartProvider text={text}>
          <MarkdownText reply={workflow || "labels"} replyTools={tools} />
        </TextMessagePartProvider>
      </div>
    </div>
  );
});
