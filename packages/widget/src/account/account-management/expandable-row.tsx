import { cn } from "@/lib/cn";
import { Children, useState, type ReactNode } from "react";
import { Fold, FoldCaret } from "@/ui/aomi/fold";

/**
 * A parent row (a login, an agent wallet, Telegram's bots): its mark, name
 * and grey line, a caret, then `trailing`. Clicking it shows or hides `children`, each
 * under a line; it is open while `defaultOpen` (e.g. it holds the Active
 * address) until you toggle it yourself. Without children nothing expands.
 */
export function ExpandableRow({
  label,
  defaultOpen,
  leading,
  title,
  description,
  state,
  trailing,
  children,
}: {
  /** What it shows or hides, e.g. "Privy addresses". */
  label: string;
  defaultOpen: boolean;
  leading: ReactNode;
  title: ReactNode;
  description: ReactNode;
  /** Before the caret, e.g. Paused. */
  state?: ReactNode;
  /** Its actions, after the caret. */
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
          "flex min-h-14 items-center gap-2 pr-3 pl-4",
          expands &&
            "hover:bg-aomi-hover has-[>[aria-expanded]:focus-visible]:ring-aomi-ring transition-colors has-[>[aria-expanded]:focus-visible]:ring-2 has-[>[aria-expanded]:focus-visible]:ring-inset",
        )}
      >
        <button
          type="button"
          disabled={!expands}
          aria-expanded={expands ? open : undefined}
          aria-label={
            expands ? `${open ? "Hide" : "Show"} ${label}` : undefined
          }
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
          {state}
          {expands ? <FoldCaret open={open} /> : null}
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
