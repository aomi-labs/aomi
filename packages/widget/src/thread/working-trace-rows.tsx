"use client";

import { cn } from "@/lib/cn";
import { type FC, type ReactNode, memo, useRef } from "react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { CaretRightIcon, ClockIcon, XIcon } from "@/icons/ui-icons";

import { useChatViewFlag } from "@aomi-labs/react";
import { useOnboarding } from "@/frame/onboarding";
import { MarkdownText } from "./markdown-text";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { chipGlyph, ToolChipView, TracePill } from "./tool-chip";
import { chipIcon } from "./trace-display";
import { useJustDone } from "./trace-motion";
import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  chipKey,
  chipLabel,
  chipTitle,
  isEmptyFinding,
  memberChips,
  pairMoves,
  statusLabel,
  type StepView,
  type TraceToolPart,
} from "@aomi-labs/client/trace";
import { testIds } from "@/test-ids";
import { Fold, FoldCaret } from "@/ui/aomi/fold";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { STATES } from "@/ui/aomi/states";
import { plural } from "@/lib/format";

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

/** An opened step's details show this much and scroll on inside themselves, so
 * a raw payload never pushes the answer down the page (px). */
const DETAIL_HEIGHT = 168;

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
 * in the host's words. */
const statusText = (view: StepView): string =>
  !view.done
    ? STATES.working.label
    : view.outcome === "failed"
      ? (statusLabel(view) ?? STATES.failed.label)
      : view.outcome === "waiting"
        ? STATES.toSign.label
        : STATES.done.label;

/** A failed or waiting step's mark after its title, or a word about it, in
 * the muted ink. */
const StatusMark: FC<{ view: StepView }> = ({ view }) => {
  const Mark =
    view.done && view.outcome === "failed"
      ? XIcon
      : view.done && view.outcome === "waiting"
        ? ClockIcon
        : undefined;
  return (
    <>
      {view.note ? (
        <span className="type-label text-aomi-muted shrink-0 font-normal">
          {view.note}
        </span>
      ) : (
        <span className="sr-only">{statusText(view)}</span>
      )}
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

/** What a step opens to. A guest only gets what the host decoded, never a raw
 * request or a tool's raw answer. */
export function useStepDetail(
  view: StepView,
  argsText?: string,
  detailText?: string,
) {
  if (!useOnboarding()) return { view, argsText, detailText };
  const { display } = view;
  const details = display?.details?.filter(
    ({ label }) => label !== "Tool output",
  );
  return {
    view: display ? { ...view, display: { ...display, details } } : view,
  };
}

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
    className="type-label grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5"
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
const Detail: FC<DetailProps & { bare?: boolean }> = ({
  details,
  argsText,
  detailText,
  bare,
}) =>
  details?.length ? (
    <DetailBox label="Details" bare={bare}>
      <DecodedDetails details={details} />
    </DetailBox>
  ) : (
    <>
      {argsText && (
        <DetailBox label="Request" bare={bare}>
          <Raw>{argsText}</Raw>
        </DetailBox>
      )}
      {detailText !== undefined && (
        <DetailBox label="Result" bare={bare}>
          <Raw>{detailText}</Raw>
        </DetailBox>
      )}
    </>
  );

const Raw: FC<{ children: string }> = ({ children }) => (
  <pre className="text-aomi-muted type-address leading-relaxed break-words whitespace-pre-wrap">
    {children}
  </pre>
);

const DetailBox: FC<{ label: string; bare?: boolean; children: ReactNode }> = ({
  label,
  bare,
  children,
}) => (
  <div className={cn(!bare && "bg-aomi-surface-2 rounded-control px-3")}>
    <ScrollRows
      label={label}
      max={DETAIL_HEIGHT}
      bodyClassName={bare ? undefined : "py-3"}
    >
      {children}
    </ScrollRows>
  </div>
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
  /** The line above already says this step: only what it opens to. */
  alone?: boolean;
  className?: string;
}> = ({
  viewKey,
  members,
  active,
  animate,
  animateUpdates = false,
  alone = false,
  className,
  ...step
}) => {
  const { view, argsText, detailText } = useStepDetail(
    step.view,
    step.argsText,
    step.detailText,
  );
  const [opened, setOpen] = useChatViewFlag(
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
  const guest = Boolean(useOnboarding());
  const bare = alone && (hasDetail || guest);
  const open = opened || bare;
  const toggle = () => hasDetail && setOpen((o) => !o);
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(view.icon, packages);
  // The host sends at most four chips and a status, in its order. Right under
  // the line, one that the details repeat is left to them.
  const chips = view.chips.filter(
    (chip) => !bare || !details?.some(({ value }) => value === chip.label),
  );
  const chipKeys = chipKeysOf(chips);
  const pills = pairMoves(chips);
  const keyOf = (pill: (typeof pills)[number]) =>
    chipKeys[chips.indexOf("kind" in pill ? pill : pill[1])]!;
  const shone = useJustDone(viewKey ?? "", active) && !view.quiet;
  // A chip that arrives on a live row keeps its arrival class, so the next
  // render can't cut the pop short; the ones the row mounted with never pop.
  const mountedChipKeys = useRef(new Set(animate ? [] : chipKeys));

  return (
    <div
      data-quiet={view.quiet || undefined}
      className={cn(
        "aui-working-step",
        bare ? "py-1" : "py-[9px]",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 duration-slow motion-reduce:animate-none",
        className,
      )}
    >
      {!bare && (
        <button
          type="button"
          disabled={!hasDetail}
          aria-expanded={hasDetail ? open : undefined}
          onClick={toggle}
          data-testid={testIds.traceStep}
          data-group-size={members?.length}
          aria-label={
            count || warning
              ? [view.title, count, warning, view.note ?? statusText(view)]
                  .filter(Boolean)
                  .join(", ")
              : undefined
          }
          className="aui-working-step-header group/step -my-1.5 flex w-full min-w-0 scroll-mt-12 items-center gap-2.5 py-1.5 text-left disabled:cursor-default"
        >
          <Icon className="text-aomi-muted size-4 shrink-0" />
          <span
            className={cn(
              "type-meta min-w-0 truncate",
              active
                ? "aui-working-shimmer"
                : view.quiet
                  ? "text-aomi-muted"
                  : cn("text-aomi-fg", shone && "aui-working-ink"),
            )}
          >
            {view.title}
          </span>
          {(view.done || active) && <StatusMark view={view} />}
          {/* Touch screens have no hover to reveal the detail affordance. */}
          {hasDetail && (
            <CaretRightIcon
              className={cn(
                "text-aomi-muted-soft duration-slow size-3 shrink-0 transition-[rotate,opacity] motion-reduce:transition-none",
                open
                  ? "rotate-90 opacity-100"
                  : "opacity-0 group-hover/step:opacity-100 group-focus-visible/step:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          )}
        </button>
      )}

      {chips.length > 0 && (
        // A click on the pills opens the row too, except on a pill's own
        // button (an amount's exact value).
        <div
          onClick={(event) => {
            if (!bare && !(event.target as Element).closest("button")) toggle();
          }}
          className={cn(
            "aui-working-step-chips flex max-w-full min-w-0 flex-wrap items-center gap-1.5",
            !bare && "mt-2 ml-[26px]",
            hasDetail && !bare && "cursor-pointer",
          )}
        >
          {pills.map((pill, i) => (
            <TracePill
              key={keyOf(pill)}
              pill={pill}
              index={i}
              animate={
                animate ||
                (animateUpdates && !mountedChipKeys.current.has(keyOf(pill)))
              }
            />
          ))}
        </div>
      )}

      {hasDetail && (
        <Fold open={open}>
          <div
            className={cn(
              "aui-working-step-detail flex flex-col gap-1.5",
              bare ? chips.length > 0 && "mt-2.5" : "mt-3 ml-[26px]",
            )}
          >
            {members ? (
              <GroupMembers viewKey={viewKey} members={members} group={view} />
            ) : (
              <Detail
                details={details}
                argsText={argsText}
                detailText={detailText}
              />
            )}
          </div>
        </Fold>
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

/** Members in view; the rest scroll. */
const MEMBERS = 4;

/** What one member of a group is about, where, and what it found. */
function memberParts(member: GroupMember, group: StepView) {
  const own = memberChips(member.view, group);
  // Incomplete evidence stays in sight, and never counts as "nothing there".
  const warning = own.find(
    (chip) => chip.kind === "text" && chip.icon === "glyph:warning",
  );
  const subject = SUBJECTS.flatMap(
    (kind) => own.find((chip) => chip !== warning && chip.kind === kind) ?? [],
  )[0];
  const rest = own.filter((chip) => chip !== subject && chip !== warning);
  const place = rest.find((chip) => chip.kind === "chain");
  const found =
    // What a quote came to, not what was put in.
    rest.find(
      (chip) =>
        (chip.kind === "amount" || chip.kind === "unbound") &&
        chip.basis === "quoted",
    ) ??
    rest.find((chip) => chip.kind === "amount") ??
    rest.find((chip) => chip !== place);
  return {
    subject,
    place,
    found,
    warning,
    empty: !warning && !!found && isEmptyFinding(found),
    icon: (subject && chipIcon(subject)) ?? member.view.icon,
  };
}

/** The members of a group, in columns: who, where, how much. */
const GroupMembers: FC<{
  viewKey?: string;
  members: readonly GroupMember[];
  group: StepView;
}> = ({ viewKey, members, group }) => {
  const [all, setAll] = useChatViewFlag(`members:${viewKey}`, false);
  const rows = members.map((member) => ({
    member,
    parts: memberParts(member, group),
  }));
  // The ones that found nothing only matter when nobody found anything.
  const found = rows.filter(({ parts }) => !parts.empty);
  const nothing = found.length ? rows.length - found.length : 0;
  return (
    <div className="@container max-w-[460px]">
      <div
        data-testid="trace-group-members"
        className="bg-aomi-surface-2 rounded-control divide-aomi-border divide-y px-3 py-0.5"
      >
        <ScrollRows
          rows={MEMBERS}
          label={group.title}
          bodyClassName="divide-aomi-border grid grid-cols-[minmax(0,1fr)_auto_auto] divide-y"
        >
          {(all || !nothing ? rows : found).map(({ member, parts }) => (
            <GroupMemberRow
              key={member.key}
              member={member}
              {...parts}
              arrives={parts.empty && nothing > 0}
            />
          ))}
        </ScrollRows>
        {nothing > 0 && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((value) => !value)}
            className="type-label text-aomi-muted hover:text-aomi-fg flex min-h-8 w-full items-center gap-1.5 text-left font-normal transition-colors"
          >
            Nothing in {plural(nothing, "other")}
            <FoldCaret open={all} className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
};

const MEMBER_MARK =
  "bg-aomi-raised flex size-[22px] shrink-0 items-center justify-center rounded-full";

/** A group's step on one line: what it alone is about (its subject, else
 * its title) and what it found; it opens its own detail. */
const GroupMemberRow: FC<
  ReturnType<typeof memberParts> & { member: GroupMember; arrives: boolean }
> = ({ member, subject, place, found, warning, empty, icon, arrives }) => {
  const { packages } = useTraceAttribution();
  const [open, setOpen] = useChatViewFlag(`member:${member.key}`, false);
  const { view, argsText, detailText } = useStepDetail(
    member.view,
    member.argsText,
    member.detailText,
  );
  const Who =
    (subject && chipGlyph(subject, packages)) ?? traceIcon(icon, packages);
  const Where = place && chipGlyph(place, packages);
  const details = view.display?.details;
  const hasDetail = hasDetailOf(view, argsText, detailText);
  return (
    <div
      className={cn(
        "col-span-full grid grid-cols-subgrid",
        arrives &&
          "animate-in fade-in-0 slide-in-from-top-1 duration-slow motion-reduce:animate-none",
      )}
    >
      <button
        type="button"
        disabled={!hasDetail}
        aria-expanded={hasDetail ? open : undefined}
        onClick={() => setOpen((value) => !value)}
        aria-label={[
          subject ? chipLabel(subject) : view.title,
          ...[place, found, warning].flatMap((chip) =>
            chip ? chipLabel(chip) : [],
          ),
        ].join(", ")}
        className={cn(
          "type-label group/member col-span-full grid min-h-9 grid-cols-subgrid items-center text-left font-normal disabled:cursor-default",
          empty ? "text-aomi-muted" : "text-aomi-fg",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className={MEMBER_MARK}>
            <Who className="size-3.5" />
          </span>
          <span
            title={subject && chipTitle(subject)}
            className={cn("truncate", !empty && "font-medium")}
          >
            {subject ? chipLabel(subject) : view.title}
          </span>
          {warning && (
            <span data-member-chip="text" className="text-aomi-muted shrink-0">
              {chipLabel(warning)}
            </span>
          )}
          {hasDetail && (
            <CaretRightIcon
              className={cn(
                "text-aomi-muted-soft duration-slow size-3 shrink-0 transition-[rotate,opacity] motion-reduce:transition-none",
                open
                  ? "rotate-90 opacity-100"
                  : "opacity-0 group-hover/member:opacity-100 group-focus-visible/member:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          )}
        </span>
        <span
          data-member-chip={place?.kind}
          title={place && chipTitle(place)}
          className="text-aomi-muted flex items-center gap-1.5"
        >
          {place && (
            <span className="flex items-center gap-1.5 pl-4">
              {Where && <Where className="text-aomi-fg size-3.5 shrink-0" />}
              <span className={cn(Where && "@max-[340px]:sr-only")}>
                {chipLabel(place)}
              </span>
            </span>
          )}
        </span>
        <span
          data-member-chip={found?.kind}
          title={found && chipTitle(found)}
          className={cn(
            "max-w-[180px] truncate pl-6 text-right tabular-nums",
            !empty && "font-medium",
          )}
        >
          {empty ? "0" : found && chipLabel(found)}
        </span>
      </button>
      {hasDetail && (
        <Fold open={open} className="col-span-full">
          <div className="flex flex-col gap-1.5 pb-2 pl-8">
            <Detail
              bare
              details={details}
              argsText={argsText}
              detailText={detailText}
            />
          </div>
        </Fold>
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
          active ? "aui-working-shimmer" : "text-aomi-muted",
        )}
      >
        <TextMessagePartProvider text={text}>
          <MarkdownText reply={workflow || "labels"} replyTools={tools} />
        </TextMessagePartProvider>
      </div>
    </div>
  );
});
