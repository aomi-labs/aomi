import { cn } from "@/lib/cn";
import * as React from "react";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-accent animate-pulse rounded-control", className)}
      {...props}
    />
  );
}

export { Skeleton };
