import { cn } from "@/lib/cn";
import * as React from "react";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      // text-base (16px) below md: iOS zooms into smaller fields (allowed literal).
      className={cn(
        "border-sm border-input shadow-lift selection:bg-primary selection:text-primary-foreground file:text-foreground placeholder:text-muted-foreground dark:bg-input/30 flex h-9 w-full min-w-0 rounded-control bg-transparent px-3 py-1 text-base outline-none transition-[color,box-shadow] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:type-control file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:type-control",
        "focus-visible:ring-aomi-ring focus-visible:ring-2",
        "aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
