import { cn } from "@/lib/cn";
import { CaretDownIcon, type IconComponent } from "@/icons/ui-icons";
import { focusRing } from "./presentation";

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

export type CheckPart = {
  label: string;
  /** For a narrow card. */
  short?: string;
  /** Left out: muted. */
  tone?: "success" | "warning";
  Icon?: IconComponent;
};

/** `Checks passed · Within rules ⌄`: what was checked in one line, which opens
 * its details. */
export function CheckLine({
  parts,
  open,
  onToggle,
  controls,
}: {
  parts: readonly CheckPart[];
  open: boolean;
  onToggle: () => void;
  controls: string;
}) {
  const shown = parts.length ? parts : [{ label: "Details" }];
  const name = shown.map(({ label }) => label).join(" · ");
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
        "type-meta rounded-control group/facts -mx-1 flex w-fit max-w-[calc(100%_+_0.5rem)] min-w-0 items-center gap-1.5 px-1 text-left whitespace-nowrap",
      )}
    >
      {shown.map(({ label, short, tone, Icon }: CheckPart, index) => (
        <span key={label} className="contents">
          {index > 0 ? (
            <span className="text-aomi-muted shrink-0" aria-hidden="true">
              ·
            </span>
          ) : null}
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1.5",
              tone === "success"
                ? "text-aomi-success"
                : tone === "warning"
                  ? "text-aomi-warning"
                  : "text-aomi-muted",
            )}
          >
            {Icon ? <Icon className="size-3.5 shrink-0" /> : null}
            <Fit full={label} short={short} />
          </span>
        </span>
      ))}
      <CaretDownIcon
        aria-hidden="true"
        className={cn(
          "text-aomi-muted group-hover/facts:text-aomi-fg duration-base size-3 shrink-0 transition-transform motion-reduce:transition-none",
          open && "rotate-180",
        )}
      />
    </button>
  );
}
