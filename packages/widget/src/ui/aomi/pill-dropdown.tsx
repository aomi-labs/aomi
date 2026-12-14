import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CaretDownIcon, CheckIcon } from "@/icons/ui-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";

export type PillDropdownOption = {
  id: string;
  label: string;
  /** A count or value at the end of the menu row. */
  count?: number | string;
  /** A dot or icon before the row's label. */
  leading?: ReactNode;
};

/**
 * The compact filter and pick-one menu, in Chat and Build: a borderless pill
 * that opens a short list on the shared menu panel. The chosen row is
 * selected like any nav row. Form fields use a control-styled select instead.
 */
export function PillDropdown({
  value,
  label,
  prefix,
  align = "start",
  optionIcon,
  options,
  onChange,
  trigger,
  className,
}: {
  /** Accessible name of the trigger, e.g. "Filter by app". */
  label?: string;
  /** A muted word before the value, e.g. "Status". */
  prefix?: string;
  align?: "start" | "end";
  optionIcon?: ReactNode;
  value: string;
  options: PillDropdownOption[];
  onChange: (id: string) => void;
  /** The trigger's content in place of the chosen label (marks and a name). */
  trigger?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const pointerOpen = useRef(false);
  const current = options.find((o) => o.id === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          onPointerDown={() => {
            pointerOpen.current = true;
          }}
          onKeyDown={() => {
            pointerOpen.current = false;
          }}
          aria-label={label}
          type="button"
          className={cn(
            "bg-aomi-surface-2 text-aomi-fg hover:bg-aomi-fill-hover data-[state=open]:bg-aomi-fill-hover type-row flex min-w-0 max-w-full shrink-0 items-center gap-2 rounded-full px-3.5 py-[7px] font-normal transition-colors",
            className,
          )}
        >
          {prefix ? <span className="text-aomi-muted">{prefix}</span> : null}
          {trigger ?? (
            <span className="min-w-0 truncate">{current?.label ?? value}</span>
          )}
          <CaretDownIcon size={14} aria-hidden="true" className="shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        onOpenAutoFocus={(event) => {
          if (pointerOpen.current) {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }
        }}
        collisionPadding={8}
        aria-label={label ?? current?.label}
        className="grid max-h-[var(--radix-popover-content-available-height)] w-max min-w-[185px] max-w-[var(--radix-popover-content-available-width)] gap-0.5 overflow-y-auto p-[5px]"
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === value}
            onClick={() => {
              onChange(option.id);
              setOpen(false);
            }}
            className="aomi-menu-row text-aomi-fg type-row flex min-h-9 w-full items-center gap-[9px] px-[11px] py-[7px] text-left font-normal"
          >
            {option.leading ?? optionIcon}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {option.count != null ? (
              <span className="text-aomi-muted type-meta tabular-nums">
                {option.count}
              </span>
            ) : null}
            <CheckIcon
              aria-hidden="true"
              className={cn(
                "text-aomi-fg shrink-0",
                option.id !== value && "invisible",
              )}
              size={14}
            />
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
