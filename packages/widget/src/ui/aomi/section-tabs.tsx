import { cn } from "@/lib/cn";
import { Marker, MarkerGroup } from "./motion";
import { NavigationTab } from "./navigation-tab";
import { NewCount } from "./new-count";
import { RollingNumber } from "./rolling-number";

/** The tabs of a page, a Settings section or a popup: the underline marks
 * where you are. Put it over a hairline; it scrolls sideways when narrow. */
export function SectionTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  counts,
  waiting,
}: {
  label: string;
  items: readonly T[];
  value: T;
  onChange: (item: T) => void;
  counts?: Partial<Record<T, number>>;
  /** What waits on a tab, e.g. `{ Runs: 2 }`. */
  waiting?: Partial<Record<T, number>>;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "isolate -mb-px flex items-center gap-5 overflow-x-auto pb-px [scrollbar-width:none]",
        counts && "max-sm:gap-3",
      )}
    >
      <MarkerGroup>
        {items.map((item) => (
          <NavigationTab
            key={item}
            active={value === item}
            onClick={() => onChange(item)}
            className={cn(
              "text-aomi-muted relative shrink-0 gap-1.5 bg-transparent! px-0 py-3",
              value === item && "text-aomi-accent-strong",
            )}
          >
            {item}
            <NewCount
              value={waiting?.[item] ?? 0}
              label={`${waiting?.[item]} waiting`}
            />
            {counts?.[item] != null && (
              <span className="text-aomi-muted type-meta tabular-nums">
                {" "}
                <RollingNumber value={counts[item]} />
              </span>
            )}
            {value === item && (
              <Marker className="bg-aomi-accent-strong top-auto -bottom-px h-0.5" />
            )}
          </NavigationTab>
        ))}
      </MarkerGroup>
    </div>
  );
}
