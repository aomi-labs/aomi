import { cn } from "@/lib/cn";

/** `index` is the phase's place in the whole path, kept when one is left out. */
export type Phase = { name: string; index: number; title?: string };

/** The steps a To sign row goes through: one line through the stops, from the
 * row's first pixel to its last. */
export function PhaseBar({
  label,
  phases,
  at,
  moving = false,
  wrong = false,
  over = false,
}: {
  label: string;
  phases: readonly Phase[];
  /** The phase it is at: where it goes on, or where it ended. */
  at: number;
  /** That phase is under way or waiting. */
  moving?: boolean;
  /** It was refused or failed there. */
  wrong?: boolean;
  /** Nothing more will happen: the way it came goes grey. */
  over?: boolean;
}) {
  const way = over
    ? "border-aomi-muted-soft bg-aomi-muted-soft"
    : "border-aomi-accent bg-aomi-accent";
  return (
    <ol className="m-0 mt-2.5 flex h-[26px] list-none p-0" aria-label={label}>
      {phases.map(({ name, index, title = name }, position) => {
        const here = index === at;
        const live = moving && here;
        const last = position === phases.length - 1;
        const bad = wrong && here;
        return (
          <li
            key={name}
            className={cn("relative", last ? "w-2 shrink-0" : "flex-1")}
            title={title}
          >
            <span aria-hidden="true" className="flex h-2 items-center">
              {/* The line after the live stop moves. The last stop has no
                  line, so it breathes instead. */}
              <span
                data-active-phase={(live && last) || undefined}
                className={cn(
                  "duration-slow size-2 shrink-0 rounded-full border-[1.5px] transition-[color,background-color,border-color,box-shadow] motion-reduce:transition-none",
                  bad
                    ? "border-aomi-danger bg-aomi-danger"
                    : live
                      ? "border-aomi-accent bg-aomi-well ring-aomi-accent-subtle ring-[3px]"
                      : index <= at
                        ? way
                        : "border-aomi-border",
                  live && last && "animate-pulse motion-reduce:animate-none",
                )}
              />
              {last ? null : (
                <span className="bg-aomi-border relative h-[1.5px] flex-1">
                  <span
                    className={cn(
                      "ease-aomi duration-slow absolute inset-0 origin-left transition-[scale,background-color] motion-reduce:transition-none",
                      way,
                      index < at ? "scale-x-100" : "scale-x-0",
                    )}
                  />
                  {live ? (
                    <span
                      data-active-phase
                      style={{
                        backgroundImage:
                          "linear-gradient(90deg, var(--aomi-border), var(--aomi-accent), var(--aomi-border))",
                        backgroundSize: "200% 100%",
                      }}
                      className="animate-phase-sweep absolute inset-0 motion-reduce:hidden"
                    />
                  ) : null}
                </span>
              )}
            </span>
            <span
              className={cn(
                "type-label duration-slow absolute top-3.5 leading-3 transition-colors",
                position === 0
                  ? "left-0"
                  : last
                    ? "right-0"
                    : "left-1 -translate-x-1/2",
                bad
                  ? "text-aomi-danger font-medium"
                  : live
                    ? "text-aomi-fg font-medium"
                    : "text-aomi-muted",
              )}
            >
              {name}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
