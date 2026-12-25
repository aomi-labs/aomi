"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaretDownIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { DURATION, still } from "./motion";

/** Keeps something mounted while its way out plays. */
function useLinger(open: boolean, ms: number) {
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  useEffect(() => {
    if (open || !there) return;
    const timer = window.setTimeout(() => setThere(false), ms);
    return () => window.clearTimeout(timer);
  }, [open, there, ms]);
  return open || (there && !still());
}

/**
 * Opens in place: the space folds out as the content fades in. Closed content
 * is unmounted once it has folded away; `keep` leaves it mounted. One that
 * arrives open with its page is simply there.
 */
export function Fold({
  open,
  keep = false,
  className,
  clip = "-mx-2 px-2",
  children,
}: {
  open: boolean;
  keep?: boolean;
  className?: string;
  /** How far content may reach past the sides, so focus rings are not cut. */
  clip?: string;
  children: ReactNode;
}) {
  const there = useLinger(open, DURATION.slow);
  // Callers often empty the content as they close it.
  const last = useRef(children);
  if (open || keep) last.current = children;
  const arrived = useRef(open && !keep);
  if (!open) arrived.current = false;
  if (!there && !keep) return null;
  return (
    <div
      aria-hidden={!open}
      inert={!open}
      className={cn(
        "ease-aomi duration-slow grid w-full grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity,visibility] motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        open &&
          !arrived.current &&
          "starting:grid-rows-[0fr] starting:opacity-0",
        className,
      )}
      style={open ? undefined : { visibility: "hidden" }}
    >
      <div className={cn("relative min-h-0 overflow-hidden", clip)}>
        {last.current}
      </div>
    </div>
  );
}

/** The caret of a control that opens in place. It turns over with the fold. */
export const FoldCaret = ({
  open,
  className,
}: {
  open: boolean;
  className?: string;
}) => (
  <CaretDownIcon
    aria-hidden
    className={cn(
      "text-aomi-muted duration-slow ease-aomi size-3.5 shrink-0 transition-[rotate,color,opacity] motion-reduce:transition-none",
      open && "rotate-180",
      className,
    )}
  />
);

/** A line that opens what belongs to it, with the caret at its end. */
export function Disclosure({
  title,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
}: {
  title: ReactNode;
  /** Followed until the person opens or closes it themselves. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The line itself. */
  className?: string;
  children: ReactNode;
}) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? defaultOpen;
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setPicked(!open);
          onOpenChange?.(!open);
        }}
        className={cn(
          "focus-visible:ring-aomi-ring rounded-control flex w-full items-center gap-2 text-left outline-none focus-visible:ring-2",
          className,
        )}
      >
        {title}
        <FoldCaret open={open} />
      </button>
      <Fold open={open}>{children}</Fold>
    </div>
  );
}
