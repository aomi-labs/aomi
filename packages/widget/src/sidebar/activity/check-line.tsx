import { cn } from "@/lib/cn";
import { FoldCaret } from "@/ui/aomi/fold";
import { Motif } from "@/ui/aomi/motif";
import { focusRing } from "./presentation";

/** The icon column of a review's rows: 24 px, on the heading's left edge. */
export const factIcon = "flex size-6 shrink-0 items-center justify-center";

/** A label in its full form, or its short form when the card is narrow
 * (the review is the `review` container). One line either way. The
 * element that holds it carries the full form as its accessible name. */
export function Fit({ full, short }: { full: string; short?: string }) {
  if (!short || short === full)
    return <span className="min-w-0 truncate">{full}</span>;
  return (
    <>
      <span className="min-w-0 truncate @max-[17.5rem]/review:hidden">
        {full}
      </span>
      <span
        aria-hidden="true"
        className="hidden min-w-0 truncate @max-[17.5rem]/review:inline"
      >
        {short}
      </span>
    </>
  );
}

/** `[full, short]`: the short form is for a narrow card. */
export type CheckPart = [full: string, short?: string];

const TONE = {
  success: "text-aomi-success",
  warning: "text-aomi-warning-ink",
  plain: "text-aomi-fg",
  muted: "text-aomi-muted",
} as const;

export type Checks = {
  parts: readonly CheckPart[];
  tone: keyof typeof TONE;
  /** How much was checked: 0 nothing, 3 all of it. */
  layers: 0 | 1 | 2 | 3;
};

/** `Checks passed · Within rules ⌄`: what was checked in one line, which opens
 * its details. */
export function CheckLine({
  checks: { parts, tone, layers },
  open,
  onToggle,
  controls,
}: {
  checks: Checks;
  open: boolean;
  onToggle: () => void;
  controls: string;
}) {
  const shown: readonly CheckPart[] = parts.length ? parts : [["Details"]];
  const name = shown.map(([full]) => full).join(" · ");
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={name}
      title={name}
      onClick={onToggle}
      className={cn(
        focusRing,
        "rounded-control group/facts flex h-7 w-full min-w-0 items-center gap-1.5 text-left whitespace-nowrap",
      )}
    >
      <span className={cn("flex min-w-0 items-center gap-3", TONE[tone])}>
        <span className={factIcon}>
          <Motif name="veil" layers={layers} />
        </span>
        <span className="flex min-w-0 items-center gap-1">
          {shown.map(([full, short], index) => (
            <span key={full} className="contents">
              {index > 0 ? <span aria-hidden="true">·</span> : null}
              <Fit full={full} short={short} />
            </span>
          ))}
        </span>
      </span>
      <FoldCaret
        open={open}
        className="group-hover/facts:text-aomi-fg ml-auto size-3"
      />
    </button>
  );
}
