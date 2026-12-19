import { cn } from "@/lib/cn";
import { NavigationTab } from "./navigation-tab";
export function SectionTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  counts,
  unread,
}: {
  label: string;
  items: readonly T[];
  value: T;
  onChange: (item: T) => void;
  counts?: Partial<Record<T, number>>;
  unread?: T;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex items-center gap-5", counts && "max-sm:gap-3")}
    >
      {items.map((item) => (
        <NavigationTab
          key={item}
          active={value === item}
          onClick={() => onChange(item)}
          className={cn(
            "text-aomi-muted bg-transparent! relative gap-1.5 px-0 py-3",
            "after:bg-aomi-accent-strong after:duration-fast after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:scale-x-0 after:transition-transform aria-pressed:after:scale-x-100 motion-reduce:after:transition-none",
            value === item && "text-aomi-accent-strong",
          )}
        >
          {item}
          {unread === item && (
            <span
              aria-label="Unread"
              className="bg-aomi-accent-strong size-1.5 rounded-full"
            />
          )}
          {counts?.[item] != null && (
            <span className="text-aomi-muted type-meta tabular-nums">
              {" "}
              {counts[item]}
            </span>
          )}
        </NavigationTab>
      ))}
    </div>
  );
}
