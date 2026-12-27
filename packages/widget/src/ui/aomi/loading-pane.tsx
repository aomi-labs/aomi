import { cn } from "@/lib/cn";
import { CircleNotchIcon } from "@/icons/ui-icons";
import { listGroupClass } from "./list-group";
import { FadeNext } from "./motion";

/** A fast load is over before its placeholder shows. */
export const loadingIn =
  "animate-in-fade [animation-delay:var(--aomi-stagger)]";

/**
 * A quiet spinner in the middle of a popup or a small box. A page or a list
 * loads as `LoadingRows`. The label is for screen readers only.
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
        loadingIn,
        className,
      )}
    >
      <CircleNotchIcon
        aria-hidden="true"
        className="text-aomi-muted size-5 animate-spin motion-reduce:animate-none"
      />
      <FadeNext />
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

/**
 * A list, a section or (with `header`) a page before its data: grey rows
 * where the real ones land, which then fade in.
 */
export function LoadingRows({
  label,
  rows = 3,
  header = false,
  flat = false,
  mark,
  className,
}: {
  label: string;
  rows?: number;
  /** A title and a line under it come first. */
  header?: boolean;
  /** Rows straight on the page, not in a card. */
  flat?: boolean;
  mark?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn("flex w-full flex-col gap-6", loadingIn, className)}
    >
      {header ? (
        <div className="flex flex-col gap-2">
          <LoadingLine className="h-6 w-40" />
          <LoadingLine className="w-2/3 max-w-md" />
        </div>
      ) : null}
      <div
        className={cn(
          "divide-aomi-border-soft divide-y",
          !flat && listGroupClass,
        )}
      >
        {Array.from({ length: rows }, (_, row) => (
          <SkeletonRow
            key={row}
            mark={mark}
            className={flat ? "px-0 py-3.5" : undefined}
          />
        ))}
      </div>
      <FadeNext />
    </div>
  );
}
