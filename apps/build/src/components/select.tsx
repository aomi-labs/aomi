import { useState, type ReactNode } from "react";
import { cn } from "@aomi-labs/widget";
import {
  ControlMenuCheck,
  ControlSelectChevron,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@aomi-labs/widget/host-composition";

export type SelectOption<T extends string> = {
  value: T;
  label: string;
  /** A count at the end of the menu row. */
  count?: number;
  /** A dot or icon before the label. */
  leading?: ReactNode;
};

/**
 * The form select opens the shared menu from a borderless 36px pill.
 * Filters and pick-one toolbar menus use `PillDropdown` instead.
 */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  /** Accessible name; also shown muted before the value. */
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={label}
        className={cn(
          "bg-aomi-surface text-aomi-fg rounded-pill hover:bg-aomi-hover data-[state=open]:bg-aomi-hover type-control inline-flex h-9 min-w-0 shrink-0 items-center gap-1.5 pr-2.5 pl-3 transition-colors",
          className,
        )}
      >
        <span className="text-aomi-muted">{label}</span>
        <span className="min-w-0 flex-1 truncate text-left font-medium">
          {current?.label ?? value}
        </span>
        <ControlSelectChevron className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-auto max-w-[min(24rem,calc(100vw-2rem))] min-w-[220px] overflow-y-auto p-1"
      >
        <div
          role="menu"
          aria-label={label}
          className="flex flex-col gap-0.5"
          onKeyDown={(event) => {
            const rows = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                '[role="menuitemradio"]',
              ),
            );
            const current = rows.indexOf(document.activeElement as HTMLElement);
            const next = {
              ArrowDown: (current + 1) % rows.length,
              ArrowUp: (Math.max(current, 0) - 1 + rows.length) % rows.length,
              Home: 0,
              End: rows.length - 1,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            rows[next]?.focus();
          }}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className="aomi-menu-row text-aomi-fg type-meta flex min-h-9 w-full items-center gap-2 px-2.5 py-1.5 text-left"
            >
              {option.leading}
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.count != null ? (
                <span className="text-aomi-muted type-meta">
                  {option.count}
                </span>
              ) : null}
              <ControlMenuCheck selected={option.value === value} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
