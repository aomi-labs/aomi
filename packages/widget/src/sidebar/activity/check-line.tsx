import type { ReactNode } from "react";
import type { IconComponent } from "@/icons/ui-icons";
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

/** One part of the line; `short` is for a narrow card. */
export type CheckPart = {
  full: string;
  short?: string;
  tone: keyof typeof TONE;
};

const TONE = {
  success: "text-aomi-success",
  warning: "text-aomi-warning-ink",
  danger: "text-aomi-danger",
  plain: "text-aomi-fg",
  muted: "text-aomi-muted",
} as const;

export type Checks = {
  /** The icon takes the first part's tone. */
  parts: readonly [CheckPart, ...CheckPart[]];
  /** How much was checked: 0 nothing, 3 all of it. */
  layers: 0 | 1 | 2 | 3;
  /** In place of how much was checked: what the line is about. */
  Icon?: IconComponent;
};

/** `Full coverage · Within your rules ⌄`: what was checked in one line, which opens
 * its details. */
export function CheckLine({
  checks: { parts, layers, Icon },
  open,
  onToggle,
  controls,
}: {
  checks: Checks;
  open: boolean;
  /** Left out when there are no details to open. */
  onToggle?: () => void;
  controls: string;
}) {
  const name = parts.map(({ full }) => full).join(" · ");
  return (
    <button
      type="button"
      disabled={!onToggle}
      aria-expanded={onToggle && open}
      aria-controls={onToggle && controls}
      aria-label={name}
      title={name}
      onClick={onToggle}
      className={cn(
        focusRing,
        "rounded-control group/facts flex h-7 w-full min-w-0 items-center gap-1.5 text-left whitespace-nowrap",
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className={cn(factIcon, TONE[parts[0].tone])}>
          {Icon ? (
            <Icon aria-hidden className="size-4" />
          ) : (
            <Motif name="veil" layers={layers} />
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1">
          {parts.map(({ full, short, tone }, index) => (
            <span key={full} className="contents">
              {index > 0 ? (
                <span aria-hidden="true" className="text-aomi-muted">
                  ·
                </span>
              ) : null}
              <span className={cn("flex min-w-0", TONE[tone])}>
                <Fit full={full} short={short} />
              </span>
            </span>
          ))}
        </span>
      </span>
      {onToggle ? (
        <FoldCaret
          open={open}
          className="group-hover/facts:text-aomi-fg ml-auto size-3"
        />
      ) : null}
    </button>
  );
}

/** One fact under the line: its icon in the icon column, its name, and what it
 * comes to at the right. What else it says (`children`) starts at the name. */
export function FactRow({
  icon: Icon,
  tone = "muted",
  label,
  title,
  value,
  valueTone = "muted",
  children,
}: {
  icon: IconComponent;
  tone?: keyof typeof TONE;
  label: ReactNode;
  title?: string;
  value?: ReactNode;
  valueTone?: keyof typeof TONE;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3">
      <span className={cn(factIcon, TONE[tone])}>
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="min-w-0 flex-1 py-1">
        <p className="flex min-w-0 justify-between gap-3">
          <span className="text-aomi-fg min-w-0 shrink-0" title={title}>
            {label}
          </span>
          {value ? (
            <span
              className={cn(
                "min-w-0 text-right wrap-anywhere tabular-nums",
                TONE[valueTone],
              )}
            >
              {value}
            </span>
          ) : null}
        </p>
        {children}
      </div>
    </div>
  );
}

/** What stands between a request and the network: what it needs first
 * (`warning`), or why it ended (`danger`). */
export type Trouble = {
  icon: IconComponent;
  tone: "warning" | "danger";
  title: string;
  value?: string;
  detail?: string;
};

export function TroubleRow({ icon, tone, title, value, detail }: Trouble) {
  return (
    <div role={tone === "danger" ? "alert" : "status"}>
      <FactRow
        icon={icon}
        tone={tone}
        label={<span className={cn("font-medium", TONE[tone])}>{title}</span>}
        value={value}
        valueTone={tone}
      >
        {detail ? <p className="text-aomi-muted">{detail}</p> : null}
      </FactRow>
    </div>
  );
}
