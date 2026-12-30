"use client";

import { cn } from "@/lib/cn";
import { tokenChainLabel, type DisplayChip } from "@aomi-labs/client";
import { Fragment, type FC } from "react";
import { ArrowRightIcon } from "@/icons/ui-icons";
import { MarkStack } from "@/icons/mark-stack";
import { ExactAmount } from "@/ui/exact-amount";
import { STATES } from "@/ui/aomi/states";
import {
  chipExact,
  chipLabel,
  chipTitle,
  type pairMoves,
  unsigned,
} from "@aomi-labs/client/trace";
import { chipIcon, chipMark } from "./trace-display";
import { traceIcon, type TracePackageIcon } from "./trace-icons";
import { useTraceAttribution } from "./trace-attribution";

/** Chips come in one after the other, from left to right (ms). */
const CHIP_BASE_DELAY_MS = 80;
const CHIP_STEP_DELAY_MS = 60;

export const chipAnimationDelay = (index: number): string =>
  `${CHIP_BASE_DELAY_MS + index * CHIP_STEP_DELAY_MS}ms`;

type Amount = Extract<DisplayChip, { kind: "amount" }>;
type Marks = NonNullable<Extract<DisplayChip, { kind: "count" }>["marks"]>;

/** Representative marks only. The adjacent label already gives the total. */
const CountMarks: FC<{
  marks: Marks;
  of: string;
  packages?: readonly TracePackageIcon[];
  className: string;
}> = ({ marks, of, packages, className }) => (
  <span
    data-token-pile={of === "tokens" || undefined}
    data-chain-pile={of === "chains" || undefined}
    data-wallet-pile={of === "wallets" || undefined}
    data-position-pile={of === "positions" || undefined}
    className="flex shrink-0 items-center"
  >
    <MarkStack
      marks={marks.slice(0, 3).map(({ icon, badge, symbol }, index) => {
        const Mark = traceIcon(icon, packages, { badge, symbol });
        const title =
          of === "chains"
            ? tokenChainLabel(icon.slice("chain:".length))
            : symbol;
        return (
          <span key={index} title={title} className="flex">
            <Mark className={className} />
          </span>
        );
      })}
    />
  </span>
);

/** The icon a chip draws with its token mark; none for a count. */
export const chipGlyph = (
  chip: DisplayChip,
  packages?: readonly TracePackageIcon[],
) => {
  const icon = chipIcon(chip);
  return icon ? traceIcon(icon, packages, chipMark(chip)) : undefined;
};

type Arriving = { index?: number; animate?: boolean };

/** The pill. It comes in as its logo and opens to the right from there. */
const pill = (animate: boolean) =>
  cn(
    "bg-aomi-surface-2 text-aomi-muted type-label inline-flex max-w-full items-center gap-1.5 rounded-full leading-none whitespace-nowrap tabular-nums",
    "h-[26px] px-2.5 has-aria-pressed:h-auto has-aria-pressed:min-h-[26px] [&>button]:scroll-mt-12 [&>button]:self-stretch",
    animate && "aui-chip-in",
  );
const arrival = (animate: boolean, index: number) =>
  animate ? { animationDelay: chipAnimationDelay(index) } : undefined;

/** Money that leaves and what comes back for it, in one pill. */
const MovePill: FC<
  Arriving & { move: readonly [Amount, Amount]; inControl?: boolean }
> = ({ move, index = 0, animate = false, inControl }) => {
  const { packages } = useTraceAttribution();
  return (
    <span
      data-chip="move"
      title={move.map(chipTitle).join(" → ")}
      className={cn(pill(animate), "shrink-0")}
      style={arrival(animate, index)}
    >
      {move.map((chip, side) => {
        const Glyph = chipGlyph(chip, packages);
        const amount = unsigned(chip);
        return (
          <Fragment key={side}>
            {side === 1 && (
              <>
                <ArrowRightIcon aria-hidden className="size-3 shrink-0" />
                <span className="sr-only"> to </span>
              </>
            )}
            {Glyph && <Glyph className="text-aomi-fg size-3.5 shrink-0" />}
            <ExactAmount
              shown={chipLabel(amount)}
              exact={inControl ? undefined : chipExact(amount)}
              className="leading-4"
            />
          </Fragment>
        );
      })}
    </span>
  );
};

/** A step's chip, or the pair of amounts it moves. */
export const TracePill: FC<
  Arriving & {
    pill: ReturnType<typeof pairMoves>[number];
    inControl?: boolean;
  }
> = ({ pill, ...rest }) =>
  "kind" in pill ? (
    <ToolChipView chip={pill} {...rest} />
  ) : (
    <MovePill move={pill} {...rest} />
  );

/** One typed chip: its icon in the text colour and its label. A
 * quantity (amount or count) never ellipsizes; other labels ellipsize only
 * when the chip alone is wider than its row. A cut amount shows its exact
 * value on hover, and on tap unless the chip sits inside another control
 * (`inControl`, a burst header) where a nested button can't go. */
export const ToolChipView: FC<{
  chip: DisplayChip;
  index?: number;
  animate?: boolean;
  /** A value in a list of details: no pill around it. */
  compact?: boolean;
  inControl?: boolean;
}> = ({ chip, index = 0, animate = false, compact = false, inControl }) => {
  const { packages, inspectService } = useTraceAttribution();
  const open =
    !inControl &&
    inspectService &&
    (chip.kind === "account" ||
      (chip.kind === "asset" && (chip.asset || chip.position)))
      ? () => inspectService(chip)
      : undefined;
  const Element = open ? "button" : "span";
  const Glyph = chipGlyph(chip, packages);
  // A partial scan can't establish absence. Save the zero-match detail
  // for the open step so the action still fits beside the warning.
  const label =
    inControl &&
    chip.kind === "text" &&
    chip.icon === "glyph:warning" &&
    chip.label === "No matches · data incomplete"
      ? "Incomplete data"
      : chipLabel(chip);
  const quantity =
    chip.kind === "amount" || chip.kind === "unbound" || chip.kind === "count";
  const markClass = cn("text-aomi-fg shrink-0", "size-3.5");
  return (
    <Element
      type={open ? "button" : undefined}
      onClick={open}
      title={chipTitle(chip)}
      data-chip={chip.kind}
      className={cn(
        compact
          ? "text-aomi-fg type-label inline-flex max-w-full items-baseline gap-1.5 whitespace-nowrap tabular-nums [&>:first-child:not(:last-child)]:self-center"
          : pill(animate),
        quantity ? "shrink-0" : "min-w-0",
        open &&
          "hover:bg-aomi-fill-hover focus-visible:ring-aomi-accent focus-visible:ring-2",
      )}
      style={arrival(animate, index)}
    >
      {chip.kind === "count" && chip.marks?.length ? (
        <CountMarks
          marks={chip.marks}
          of={chip.of}
          packages={packages}
          className={markClass}
        />
      ) : (
        Glyph && <Glyph className={markClass} />
      )}
      <ExactAmount
        shown={
          // The host's own words only add something when a step failed.
          chip.kind === "status" && chip.status.startsWith("awaiting_")
            ? STATES.toSign.label
            : label
        }
        exact={inControl || open ? undefined : chipExact(chip)}
        className={cn(
          "min-w-0 leading-4",
          !quantity && "truncate",
          compact &&
            quantity &&
            "text-left [overflow-wrap:anywhere] whitespace-normal",
          !compact &&
            quantity &&
            "aria-pressed:[overflow-wrap:anywhere] aria-pressed:whitespace-normal",
        )}
      />
    </Element>
  );
};
