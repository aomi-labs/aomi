import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/ui/popover";
import { tokenChainLabel } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { traceIcon } from "../trace-icons";

export type Mark = ComponentType<{ className?: string }>;

export const StaticLabel = createContext(false);

// Keep the anchor in the prose line box. Portalling the detail also lets
// references in a scrolling table or chart open outside its clipping area.
export function Preview({
  children,
  card,
  link = false,
  block = false,
  wide = false,
}: {
  children: ReactNode;
  card: ReactNode;
  link?: boolean;
  block?: boolean;
  /** Room for amounts beside their tokens. */
  wide?: boolean;
}) {
  const plain = useContext(StaticLabel);
  const [open, setOpen] = useState(false);
  // Kept while the card fades, so it does not jump over what is hovered next.
  const [side, setSide] = useState<"top" | "bottom">("top");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  if (plain) return <>{children}</>;
  const change = (next: boolean) => {
    cancel();
    setOpen(next);
    if (!next) return;
    // Give async content (prices, balances) room to grow. Once Radix
    // caps a short panel on one side it can no longer measure a taller one.
    const node = anchor.current;
    const rect = node?.getBoundingClientRect();
    const height = node?.ownerDocument.defaultView?.innerHeight ?? 0;
    setSide(rect && height - rect.bottom > rect.top ? "bottom" : "top");
  };
  const leave = () => {
    cancel();
    timer.current = setTimeout(() => change(false), 180);
  };
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverAnchor asChild>
        <span
          ref={anchor}
          role={link ? undefined : "button"}
          tabIndex={link ? undefined : 0}
          aria-expanded={link ? undefined : open}
          aria-haspopup={link ? undefined : "dialog"}
          className={
            block
              ? "block min-w-0"
              : "hover:text-aomi-accent-strong data-[active=true]:text-aomi-accent-strong cursor-pointer outline-none focus-visible:underline"
          }
          data-active={open}
          onPointerEnter={(e) => {
            if (e.pointerType === "touch") return;
            cancel();
            if (!open) timer.current = setTimeout(() => change(true), 130);
          }}
          onPointerLeave={leave}
          onFocus={(e) => {
            if (e.target.matches(":focus-visible")) change(true);
          }}
          onBlur={leave}
          onClick={link ? undefined : () => change(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") change(false);
            if (
              (!link && (e.key === "Enter" || e.key === " ")) ||
              e.key === "ArrowDown"
            ) {
              e.preventDefault();
              change(true);
              requestAnimationFrame(() =>
                panel.current?.querySelector<HTMLElement>("button, a")?.focus(),
              );
            }
          }}
        >
          {children}
        </span>
      </PopoverAnchor>
      <PopoverContent
        ref={panel}
        side={side}
        sideOffset={8}
        hideWhenDetached
        aria-label="Reference details"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (anchor.current?.contains(e.target as Node)) e.preventDefault();
        }}
        onPointerEnter={cancel}
        onPointerLeave={leave}
        onFocus={cancel}
        onBlur={leave}
        className={cn(
          "rounded-card text-aomi-fg type-meta max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-24px)] overflow-y-auto px-4 py-3.5 font-normal [overflow-wrap:anywhere] data-[state=closed]:pointer-events-none [@media(max-height:480px)]:py-2",
          wide ? "w-[320px]" : "w-[290px]",
        )}
      >
        {card}
      </PopoverContent>
    </Popover>
  );
}

export function Header({
  Icon,
  title,
  detail,
}: {
  Icon?: Mark;
  title: string;
  detail?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {Icon && <Icon className="size-5 shrink-0" />}
      <span className="type-row">{title}</span>
      {detail && (
        <span className="text-aomi-muted ml-auto shrink-0">{detail}</span>
      )}
    </div>
  );
}

export function Network({ chain }: { chain: string }) {
  const Icon = traceIcon("chain:" + chain);
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      <Icon className="size-3" />
      {tokenChainLabel(chain)}
    </span>
  );
}

export function Rows({ children }: { children: ReactNode }) {
  return (
    <div className="border-aomi-border mt-3 space-y-1.5 border-t pt-2.5 empty:hidden">
      {children}
    </div>
  );
}

export function Row({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-aomi-muted shrink-0">{label}</span>
      <span className="text-right font-medium tabular-nums">{children}</span>
    </div>
  );
}
