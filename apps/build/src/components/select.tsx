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
 * The form select: a control-styled field (36px, hairline, 10px corner, the
 * same as `INPUT`) that opens the shared menu panel with `aomi-menu-row`
 * rows. Filters and pick-one toolbar menus use `PillDropdown` instead.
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
          "border-aomi-border bg-aomi-raised text-aomi-fg rounded-control hover:border-aomi-muted-soft data-[state=open]:border-aomi-muted-soft inline-flex h-9 min-w-0 shrink-0 items-center gap-1.5 border pl-3 pr-2.5 type-control transition-colors",
          className,
        )}
      >
        <span className="text-aomi-muted">{label}</span>
        <span className="min-w-0 flex-1 truncate text-left font-medium">
          {current?.label ?? value}
        </span>
        <ControlSelectChevron className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto min-w-[220px] p-1">
        <div role="menu" aria-label={label} className="flex flex-col gap-0.5">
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
              className="aomi-menu-row text-aomi-fg flex min-h-9 w-full items-center gap-2 px-2.5 py-1.5 text-left type-meta"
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
