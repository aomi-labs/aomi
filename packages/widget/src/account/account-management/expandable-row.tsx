import { cn } from "@/lib/cn";
import { Children, useState, type ReactNode } from "react";
import { CaretRightIcon } from "@/icons/ui-icons";
import { rowStart } from "./controls";
import { Fold } from "@/ui/aomi/fold";

/**
 * A parent row (a login, an agent wallet, Telegram's bots): its mark, name
 * and grey line, then `trailing`. Clicking it shows or hides `children`, each
 * under a line; it is open while `defaultOpen` (e.g. it holds the Active
 * address) until you toggle it yourself. Without children nothing expands.
 */
export function ExpandableRow({
  label,
  defaultOpen,
  leading,
  title,
  description,
  trailing,
  children,
}: {
  /** What it shows or hides, e.g. "Privy addresses". */
  label: string;
  defaultOpen: boolean;
  leading: ReactNode;
  title: ReactNode;
  description: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const [toggled, setOpen] = useState<boolean | null>(null);
  const open = toggled ?? defaultOpen;
  const expands = Children.count(children) > 0;
  return (
    <>
      <div
        className={cn(
          "flex min-h-14 items-center gap-3 pr-3",
          rowStart(expands),
          expands && "hover:bg-aomi-hover transition-colors",
        )}
      >
        {expands ? (
          // Sits in the row's edge (`rowStart`), so rows that don't expand
          // start at the usual edge.
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} ${label}`}
            onClick={(event) => {
              event.stopPropagation();
              setOpen(!open);
            }}
            className="text-aomi-fg focus-visible:ring-aomi-ring rounded-chip -mr-3 flex size-3.5 shrink-0 items-center justify-center outline-none focus-visible:ring-2"
          >
            <CaretRightIcon
              className={cn(
                "duration-slow size-3.5 transition-[rotate] motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          disabled={!expands}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-3 text-left outline-none disabled:cursor-default"
        >
          {leading}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="type-row truncate">{title}</span>
            <span className="type-meta text-aomi-muted truncate">
              {description}
            </span>
          </span>
        </button>
        {trailing}
      </div>
      {expands ? (
        <Fold open={open}>
          {Children.map(children, (child) => (
            <div className="border-aomi-border border-t">{child}</div>
          ))}
        </Fold>
      ) : null}
    </>
  );
}
