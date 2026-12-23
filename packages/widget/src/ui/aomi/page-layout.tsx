import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const pageLayout =
  "mx-auto flex w-full max-w-[60rem] flex-col gap-6 px-4 pb-16 pt-6 @3xl:px-8 @3xl:pt-8";

/** The page's tabs and tools. They stay in reach while a long list scrolls;
 * the bleed covers the rows' hover fill, which hangs outside the column. */
export function PageBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="bg-aomi-bg sticky top-0 z-10 -mx-2 px-2">
      <div
        className={cn(
          "border-aomi-border flex items-center justify-between gap-1 border-b",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
