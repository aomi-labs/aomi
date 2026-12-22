import { cn } from "@/lib/cn";
import * as React from "react";

import { AomiMark } from "./aomi-mark";

export type AomiLogoProps = React.ComponentProps<"span"> & {
  markClassName?: string;
  wordmarkClassName?: string;
};

/** Canonical Aomi lockup: orbit mark plus the lowercase serif wordmark. */
export function AomiLogo({
  className,
  markClassName,
  wordmarkClassName,
  ...props
}: AomiLogoProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.34em]",
        className,
        "text-aomi-logo",
      )}
      {...props}
    >
      <AomiMark className={cn("size-[1em] shrink-0", markClassName)} />
      <span
        // Brand mark: the wordmark's own tracking (allowed literal).
        className={cn(
          "leading-none font-semibold tracking-[-0.025em]",
          wordmarkClassName,
        )}
        style={{
          fontFamily:
            'var(--aomi-font-wordmark, var(--font-source-serif-4, "Source Serif 4"), ui-serif, Georgia, Cambria, serif)',
        }}
      >
        aomi
      </span>
    </span>
  );
}
