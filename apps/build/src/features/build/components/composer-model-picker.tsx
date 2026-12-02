import { cn } from "@aomi-labs/widget";
import { CaretDownIcon, CheckIcon } from "@aomi-labs/widget/icons";
import { useEffect, useId, useRef, useState } from "react";


/**
 * UI-only Create composer model list.
 * Hardcoded — does not fetch models or invent a live backend catalog.
 */
const MODEL_OPTIONS = [
  {
    id: "aomi",
    label: "Aomi",
    available: true,
    hint: "Current",
  },
] as const;

const CURRENT_MODEL_ID = "aomi";

type ComposerModelPickerProps = {
  className?: string;
  disabled?: boolean;
};

/**
 * Cursor-like model control for Create. Selection stays on Aomi.
 */
export function ComposerModelPicker({
  className,
  disabled = false,
}: ComposerModelPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = MODEL_OPTIONS.find((m) => m.id === CURRENT_MODEL_ID)!;

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "context-chip gap-1 pr-1.5",
          open && "context-chip--open",
          disabled && "pointer-events-none opacity-50",
        )}
        title="Model for Create (Preview)"
      >
        <span className="font-medium text-aomi-fg">{current.label}</span>
        <CaretDownIcon
          className={cn(
            "size-3.5 opacity-60 transition-transform duration-fast",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="listbox"
          aria-label="Models"
          className="border-aomi-border bg-aomi-raised text-aomi-fg z-popover absolute bottom-full left-0 mb-2 w-[220px] overflow-hidden rounded-card border shadow-popover"
        >
          <div className="border-aomi-border-soft border-b px-3 py-2">
            <p className="text-aomi-fg type-meta font-medium">Model</p>
            <p className="text-aomi-muted type-label leading-snug">
              Preview — remote models not connected yet
            </p>
          </div>

          <ul className="p-1">
            {MODEL_OPTIONS.map((option) => {
              const selected = option.id === CURRENT_MODEL_ID;
              return (
                <li key={option.id} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    disabled={!option.available}
                    onClick={() => {
                      if (!option.available) return;
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-card px-2.5 py-2 text-left type-meta transition-colors duration-fast",
                      option.available
                        ? "text-aomi-fg hover:bg-aomi-hover"
                        : "text-aomi-muted cursor-not-allowed opacity-70",
                      selected && "menu-item--selected",
                    )}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {selected ? (
                        <CheckIcon className="text-aomi-fg size-3.5" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {option.label}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 type-label",
                        option.available ? "text-aomi-muted" : "text-aomi-muted",
                      )}
                    >
                      {option.hint}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
