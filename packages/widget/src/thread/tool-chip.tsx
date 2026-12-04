"use client";

import { cn } from "@/lib/cn";
import type { FC } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { ExactAmount } from "@/ui/exact-amount";
import {
  chipExact,
  chipIcon,
  chipLabel,
  chipMark,
  chipTitle,
  type Moved,
} from "./trace-display";
import { traceIcon, type TracePackageIcon } from "./trace-icons";
import { useTraceAttribution } from "./trace-attribution";

/** Base + per-chip stagger for the left-to-right chip cascade (ms). */
const CHIP_BASE_DELAY_MS = 15;
const CHIP_STEP_DELAY_MS = 25;

export const chipAnimationDelay = (index: number): string =>
  `${CHIP_BASE_DELAY_MS + index * CHIP_STEP_DELAY_MS}ms`;

type Marks = NonNullable<Extract<DisplayChip, { kind: "count" }>["marks"]>;

/** A pile of tokens: their actual marks (up to three), overlapping. */
const TokenPile: FC<{
  marks: Marks;
  packages?: readonly TracePackageIcon[];
  className: string;
}> = ({ marks, packages, className }) => (
  <span data-token-pile className="flex shrink-0 items-center">
    {marks.slice(0, 3).map(({ icon, badge, symbol }, index) => {
      const Mark = traceIcon(icon, packages, { badge, symbol });
      return (
        <span
          key={index}
          className={cn(
            "bg-aomi-surface-2 ring-aomi-surface-2 flex rounded-full ring-1",
            index > 0 && "-ml-1",
          )}
        >
          <Mark className={className} />
        </span>
      );
    })}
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

/** One typed chip: its icon in the text colour and its label on one line. A
 * quantity (amount or count) never ellipsizes; other labels ellipsize only
 * when the chip alone is wider than its row. A cut amount shows its exact
 * value on hover, and on tap unless the chip sits inside another control
 * (`inControl`, a burst header) where a nested button can't go. */
export const ToolChipView: FC<{
  chip: DisplayChip;
  index?: number;
  animate?: boolean;
  /** Beside a line of text. */
  compact?: boolean;
  inControl?: boolean;
}> = ({ chip, index = 0, animate = false, compact = false, inControl }) => {
  const { packages } = useTraceAttribution();
  const Glyph = chipGlyph(chip, packages);
  const quantity =
    chip.kind === "amount" || chip.kind === "unbound" || chip.kind === "count";
  const markClass = cn(
    "text-aomi-fg shrink-0",
    compact ? "size-3" : "size-3.5",
  );
  return (
    <span
      title={chipTitle(chip)}
      data-chip={chip.kind}
      className={cn(
        "bg-aomi-surface-2 text-aomi-muted type-label inline-flex items-center gap-1.5 whitespace-nowrap rounded-full tabular-nums leading-none",
        quantity ? "shrink-0" : "min-w-0 max-w-full",
        compact ? "h-[22px] px-2" : "h-[26px] px-2.5",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 fill-mode-both duration-base motion-reduce:animate-none",
      )}
      style={
        animate
          ? {
              animationDelay: chipAnimationDelay(index),
            }
          : undefined
      }
    >
      {chip.kind === "count" && chip.marks?.length ? (
        <TokenPile
          marks={chip.marks}
          packages={packages}
          className={markClass}
        />
      ) : (
        Glyph && <Glyph className={markClass} />
      )}
      <ExactAmount
        shown={chipLabel(chip)}
        exact={inControl ? undefined : chipExact(chip)}
        className={cn("leading-4", !quantity && "min-w-0 truncate")}
      />
    </span>
  );
};

/** Money that moves: what leaves, then what arrives (`−54.79 USDT →
 * +54.51 USDC`). */
export const MovedChips: FC<{
  moved: Moved;
  compact?: boolean;
  inControl?: boolean;
}> = ({ moved, compact, inControl }) => (
  <span data-moved className="flex max-w-full flex-wrap items-center gap-1">
    <ToolChipView chip={moved.chip} compact={compact} inControl={inControl} />
    {moved.received && (
      <>
        <span
          aria-hidden="true"
          className="text-aomi-muted type-label shrink-0"
        >
          →
        </span>
        <ToolChipView
          chip={moved.received}
          compact={compact}
          inControl={inControl}
        />
      </>
    )}
  </span>
);
