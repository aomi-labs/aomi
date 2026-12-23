import { cn } from "@/lib/cn";
import { CircleNotchIcon } from "@/icons/ui-icons";

/**
 * The one loading state for a pane or section: a quiet spinner centered on
 * both axes of whatever space its flex parent gives it. The label is for
 * screen readers only.
 */
export function LoadingPane({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn(
        "flex min-h-32 w-full flex-1 items-center justify-center",
        className,
      )}
    >
      <CircleNotchIcon
        aria-hidden="true"
        className="text-aomi-muted size-5 animate-spin motion-reduce:animate-none"
      />
    </div>
  );
}

/** A pulsing bar standing in for a short line of text until it loads. */
export function LoadingLine({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-aomi-surface-2 inline-block h-3 w-16 animate-pulse rounded-sm align-middle",
        className,
      )}
    />
  );
}

/** A list row before its data: a mark, two lines and an end value. */
export function SkeletonRow({
  className,
  mark = "size-7 rounded-full",
}: {
  className?: string;
  mark?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex items-center gap-3 [padding:var(--aomi-row-padding)]",
        className,
      )}
    >
      <span className={cn("bg-aomi-surface-2 shrink-0 animate-pulse", mark)} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <LoadingLine className="w-1/3 min-w-20" />
        <LoadingLine className="w-1/4 min-w-14" />
      </span>
      <span className="flex flex-col items-end gap-1.5">
        <LoadingLine className="w-16" />
        <LoadingLine className="w-10" />
      </span>
    </div>
  );
}
