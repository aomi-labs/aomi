import { cn } from "@/lib/cn";
import { RollingNumber } from "./rolling-number";

/** How many new things a place holds. Nothing when there are none. */
export function NewCount({
  value,
  label,
  className,
}: {
  value: number;
  /** For a screen reader: "2 new reports". */
  label: string;
  className?: string;
}) {
  if (!value) return null;
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "bg-aomi-surface-2 text-aomi-fg type-label min-w-5 rounded-full px-1.5 text-center leading-5 tabular-nums",
        "duration-base ease-aomi transition-opacity motion-reduce:transition-none starting:opacity-0",
        className,
      )}
    >
      <RollingNumber value={value} />
    </span>
  );
}
