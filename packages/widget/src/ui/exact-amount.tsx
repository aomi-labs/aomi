"use client";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { groupedExact } from "@aomi-labs/client/trace";
import { focusRing } from "@/sidebar/activity/presentation";

/** A cut amount whose exact value (grouped) shows on hover, and on tap or
 * from the keyboard, since touch has no hover; `sign` stays either way.
 * Plain text when nothing is cut. Used by trace chips and the review card. */
export function ExactAmount({
  shown,
  exact,
  sign = "",
  className,
}: {
  shown: string;
  exact?: string;
  sign?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const full = exact && groupedExact(exact);
  if (!full || full === shown)
    return className ? (
      <span className={className}>{`${sign}${shown}`}</span>
    ) : (
      <>{`${sign}${shown}`}</>
    );
  return (
    <button
      type="button"
      title={full}
      aria-pressed={open}
      onClick={() => setOpen((value) => !value)}
      className={cn(
        focusRing,
        "rounded-control inline cursor-pointer appearance-none bg-transparent p-0 text-inherit [font:inherit]",
        className,
      )}
    >
      {sign}
      {open ? full : shown}
    </button>
  );
}
