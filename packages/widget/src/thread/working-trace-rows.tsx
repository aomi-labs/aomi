"use client";

import { cn } from "@/lib/cn";
import { type FC, memo, useEffect, useRef } from "react";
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
  withoutRepeats,
} from "./trace-display";
import { useRowFit } from "./row-fit";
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
const hasDetailOf = ({ details, argsText, detailText }: DetailProps) =>
  !!details?.length || argsText !== undefined || detailText !== undefined;

/** What the host decoded: the function, each typed result field by name (an
 * address as the chip that names it), the staged call, setup. */
const DecodedDetails: FC<{ details: Details }> = ({ details }) => (
  <dl
    data-testid="trace-details"
    className="border-aomi-border bg-aomi-surface rounded-control type-label grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 border p-2"
  >
    {details.map(({ label, value, chip }, index) => (
      <div key={index} className="contents">
        <dt className="text-aomi-muted min-w-0 max-w-[12rem] truncate whitespace-nowrap">
          {label}
        </dt>
        <dd className="flex min-w-0 justify-start">
          {chip ? (
            <ToolChipView chip={chip} compact />
          ) : (
            <span
              title={value}
              className="type-address text-aomi-fg min-w-0 truncate whitespace-nowrap"
            >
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
 * One step, as one line: marker · title · pills (`useRowFit`: the title
 * ellipsizes first, the lowest-ranked pills hide), with an optional
 * click-to-open detail (decoded fields, else raw args/result), or a group's
 * members. A chain or wallet the row `above` shows is not repeated; opened,
 * the row shows every pill again, wrapped under its title.
 *
 * `active` is the single live signal: the title shimmers while it is set.
 */
export const ToolStepRow: FC<{
  viewKey?: string;
  view: StepView;
  /** The pills of the row above it in the same burst. */
  above?: readonly DisplayChip[];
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
  above = [],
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
  const details = view.display?.details;
  const hasDetail =
    members !== undefined || hasDetailOf({ details, argsText, detailText });
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(view.icon, packages);
  const chips = open ? view.chips : withoutRepeats(view.chips, above);
  const row = useRef<HTMLDivElement>(null);
  const fit = useRowFit(row, view.title, chips, open);
  // The host sends at most four chips and a status, in its order.
  const chipKeys = chipKeysOf(chips);
  const seenChipKeys = useRef(new Set(animate ? [] : chipKeys));
  useEffect(() => {
    chipKeys.forEach((key) => seenChipKeys.current.add(key));
  });
  const toggle = () => setOpen((o) => !o);

  return (
    <div
      data-quiet={view.quiet || undefined}
      className={cn(
        "aui-working-step group/step py-[7px]",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 duration-slow motion-reduce:animate-none",
        className,
      )}
    >
      <div
        ref={row}
        className={cn(
          "aui-working-step-header flex min-h-[22px] w-full min-w-0 items-center gap-x-2.5 gap-y-1.5",
          fit.rowClass,
        )}
      >
        {/* The pills sit outside the button: a cut amount taps open. */}
        <button
          type="button"
          disabled={!hasDetail}
          aria-expanded={hasDetail ? open : undefined}
          onClick={toggle}
          data-testid={testIds.traceStep}
          className="flex min-w-0 items-center gap-2.5 text-left disabled:cursor-default"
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
            ref={fit.title}
            className={cn(
              "type-meta min-w-0 truncate",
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
        </button>
        {chips.length > 0 && (
          <span
            ref={fit.chips}
            className={cn(
              "aui-working-step-chips flex shrink-0 items-center gap-1.5",
              fit.chipsClass,
            )}
          >
            {chips.map((chip, i) => (
              <ToolChipView
                key={chipKeys[i]}
                chip={chip}
                index={i}
                compact
                animate={
                  animate ||
                  (animateUpdates && !seenChipKeys.current.has(chipKeys[i]!))
                }
              />
            ))}
          </span>
        )}
        {/* Detail affordance stays quiet until the row is hovered (or open). */}
        {hasDetail && (
          <CaretRightIcon
            aria-hidden="true"
            onClick={toggle}
            className={cn(
              "text-aomi-muted-soft size-3 shrink-0 cursor-pointer transition-[transform,opacity]",
              open
                ? "rotate-90 opacity-100"
                : "opacity-0 group-hover/step:opacity-100",
            )}
          />
        )}
      </div>

      {open && hasDetail && (
        <div className="aui-working-step-detail ml-[26px] mt-3 flex flex-col gap-1.5">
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
  const subject = SUBJECTS.flatMap(
    (kind) => own.find((chip) => chip.kind === kind) ?? [],
  )[0];
  const rest = own.filter((chip) => chip !== subject);
  const amount = rest.find((chip) => chip.kind === "amount");
  const Who =
    (subject && chipGlyph(subject, packages)) ?? traceIcon(view.icon, packages);
  const details = view.display?.details;
  const hasDetail = hasDetailOf({ details, argsText, detailText });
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
        <span
          title={subject && chipTitle(subject)}
          className="min-w-0 flex-1 truncate whitespace-nowrap"
        >
          {subject ? chipLabel(subject) : view.title}
        </span>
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
