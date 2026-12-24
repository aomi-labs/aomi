"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useIsomorphicLayoutEffect } from "@/thread/trace-motion";
import { focusRing } from "./presentation";

/** Keep an untrusted label from displacing the review. Only clipped labels
 * become controls. Leave spending limits and sign-in origins visible. */
export function ReviewText({ children }: { children: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const [opened, setOpened] = useState<string>();
  const open = opened === children;
  // Turning a label into a button remounts the measured span.
  useIsomorphicLayoutEffect(() => {
    const node = ref.current;
    if (!node || open) return;
    const measure = () => setCut(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [children, cut, open]);

  const text = (
    <span
      ref={ref}
      className={cn("wrap-anywhere", open ? "block" : "line-clamp-2")}
    >
      {children}
    </span>
  );
  return cut ? (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpened(open ? undefined : children)}
      className={cn(
        focusRing,
        "block w-full cursor-pointer text-left text-inherit underline decoration-dotted underline-offset-2 [font:inherit]",
      )}
    >
      {text}
    </button>
  ) : (
    text
  );
}
