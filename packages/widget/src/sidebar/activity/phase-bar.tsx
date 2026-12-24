import { cn } from "@/lib/cn";

export type Phase = {
  name: string;
  title?: string;
  /** `active` sweeps: this step is under way or waiting. */
  state: "done" | "active" | "next";
  failed?: boolean;
};

/** The steps a To sign row goes through, each a bar over its name. */
export function PhaseBar({
  label,
  phases,
}: {
  label: string;
  phases: readonly Phase[];
}) {
  return (
    <div
      className={cn(
        "mt-2.5 grid gap-1.5",
        phases.length === 3 ? "grid-cols-3" : "grid-cols-4",
      )}
      aria-label={label}
    >
      {phases.map(({ name, title = name, state, failed }) => (
        <div key={name} title={title}>
          <div
            data-active-phase={state === "active" || undefined}
            style={
              state === "active"
                ? {
                    backgroundImage:
                      "linear-gradient(90deg, var(--aomi-accent-subtle), var(--aomi-accent), var(--aomi-accent-subtle))",
                    backgroundSize: "200% 100%",
                  }
                : undefined
            }
            // A CSS loop, not a motion one: it starts the moment the row
            // mounts, even inside a presence that skips first-render
            // animations (that froze a freshly staged row).
            className={cn(
              state === "active" &&
                "animate-phase-sweep motion-reduce:animate-none",
              "h-[3px] rounded-full transition-colors motion-reduce:transition-none",
              failed
                ? "bg-aomi-danger"
                : state === "next"
                  ? "bg-aomi-border"
                  : "bg-aomi-accent",
            )}
          />
          <span
            className={cn(
              "type-label mt-1.5 block truncate leading-3 transition-colors",
              state === "active"
                ? "text-aomi-fg font-medium"
                : state === "done"
                  ? "text-aomi-muted"
                  : "text-aomi-muted-soft",
            )}
          >
            {name}
          </span>
        </div>
      ))}
    </div>
  );
}
