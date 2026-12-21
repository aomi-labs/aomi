"use client";

import { cn } from "@/lib/cn";
import { tokenChainLabel, type DisplayChip } from "@aomi-labs/client";
import type { FC } from "react";
import { MarkStack } from "@/icons/mark-stack";
import { ExactAmount } from "@/ui/exact-amount";
import { chipExact, chipLabel, chipTitle } from "@aomi-labs/client/trace";
import { chipIcon, chipMark } from "./trace-display";
import { traceIcon, type TracePackageIcon } from "./trace-icons";
import { useTraceAttribution } from "./trace-attribution";

/** Base + per-chip stagger for the left-to-right chip cascade (ms). */
const CHIP_BASE_DELAY_MS = 15;
const CHIP_STEP_DELAY_MS = 25;

export const chipAnimationDelay = (index: number): string =>
  `${CHIP_BASE_DELAY_MS + index * CHIP_STEP_DELAY_MS}ms`;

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

/** One typed chip: its icon in the text colour and its label. A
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
  const quantity =
    chip.kind === "amount" || chip.kind === "unbound" || chip.kind === "count";
  const markClass = cn(
    "text-aomi-fg shrink-0",
    compact ? "size-3" : "size-3.5",
  );
  return (
    <Element
      type={open ? "button" : undefined}
      onClick={open}
      title={chipTitle(chip)}
      data-chip={chip.kind}
      className={cn(
        "bg-aomi-surface-2 text-aomi-muted type-label inline-flex items-center gap-1.5 rounded-full leading-none whitespace-nowrap tabular-nums",
        "max-w-full",
        open &&
          "hover:bg-aomi-fill-hover focus-visible:ring-aomi-accent focus-visible:ring-2",
        quantity ? "shrink-0" : "min-w-0",
        compact
          ? "min-h-[22px]"
          : "h-[26px] px-2.5 has-aria-pressed:h-auto has-aria-pressed:min-h-[26px]",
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
        shown={chipLabel(chip)}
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
