import { cn } from "@aomi-labs/widget";
import { useId } from "react";

export function HelpBadge({
  label,
  children,
  side = "top",
  align = "start",
}: {
  label: string;
  children: React.ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
}) {
  const tooltipId = useId();

  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        aria-describedby={tooltipId}
        style={{ borderRadius: "9999px" }}
        className="border-aomi-border text-aomi-muted hover:border-aomi-muted hover:text-aomi-fg inline-flex h-[18px] w-[18px] cursor-help items-center justify-center rounded-full border type-label leading-none"
      >
        ?
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={cn(
          "border-aomi-border bg-aomi-surface-2 text-aomi-fg z-popover rounded-chip pointer-events-none invisible absolute w-[190px] type-meta border px-2.5 py-2 text-left normal-case tracking-normal group-focus-within:visible group-hover:visible",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          align === "start" && "left-0",
          align === "center" && "left-1/2 -translate-x-1/2",
          align === "end" && "right-0",
        )}
      >
        {children}
      </span>
    </span>
  );
}
