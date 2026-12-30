"use client";

import {
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  CaretDownIcon,
  CheckIcon,
  MagnifyingGlassIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { Fold } from "./fold";
import { still } from "./motion";

/**
 * The one dropdown, in Chat and Build. Every panel sits on one grid: icons in
 * a 20px box, text 10px after it, the check in its own 16px column so amounts
 * line up. `Menu` is the popover, `MenuList` its list alone, `MenuRow` one row.
 */
export type MenuOption = {
  id: string;
  label: string;
  detail?: ReactNode;
  leading?: ReactNode;
  /** An amount, a count or a mark at the row's end, before the check. */
  trailing?: ReactNode;
  /** The step a choice needs first, e.g. "Connect", in the check's place. */
  end?: ReactNode;
  /** A control of its own beside the row, e.g. "Stop watching". */
  action?: ReactNode;
  /** More text the search matches. */
  keywords?: string;
  /** Opens in place instead of choosing. */
  branches?: readonly MenuOption[];
  danger?: boolean;
  disabled?: boolean;
  /** Runs in place of the menu's `onChange`. */
  onSelect?: () => unknown;
};

export type MenuGroup = { label?: string; options: readonly MenuOption[] };

/** A row's frame, for a row that must be a link or an `asChild` slot. */
export const menuRowClass =
  "aomi-menu-row text-aomi-fg flex min-h-9 w-full min-w-0 items-center gap-2.5 px-2.5 py-1.5 text-left outline-none disabled:cursor-not-allowed disabled:opacity-40 max-md:min-h-11";

type RowContent = Pick<
  MenuOption,
  "detail" | "leading" | "trailing" | "end"
> & {
  label: ReactNode;
  /** Set in a menu that picks: keeps the check column on every row. */
  checked?: boolean;
  /** Set on a row that opens in place. */
  expanded?: boolean;
};

export function MenuRowBody({
  label,
  detail,
  leading,
  trailing,
  end,
  checked,
  expanded,
}: RowContent) {
  return (
    <>
      {leading ? (
        <span className="flex size-5 shrink-0 items-center justify-center [&>svg]:size-4">
          {leading}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span
          className={cn("type-row block truncate", !detail && "font-normal")}
        >
          {label}
        </span>
        {detail ? (
          <span className="type-meta text-aomi-muted block truncate font-normal">
            {detail}
          </span>
        ) : null}
      </span>
      {trailing != null ? (
        <span className="type-row flex max-w-[50%] shrink-0 items-center truncate font-normal tabular-nums">
          {trailing}
        </span>
      ) : null}
      {expanded !== undefined ? (
        <CaretDownIcon
          aria-hidden
          className={cn(
            "text-aomi-muted duration-slow size-3.5 shrink-0 transition-[rotate] motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      ) : end ? (
        <span className="type-meta text-aomi-muted flex shrink-0 items-center">
          {end}
        </span>
      ) : checked !== undefined ? (
        <span className="flex size-4 shrink-0 items-center justify-center">
          {checked ? <CheckIcon aria-hidden size={16} /> : null}
        </span>
      ) : null}
    </>
  );
}

export function MenuRow({
  label,
  detail,
  leading,
  trailing,
  end,
  checked,
  expanded,
  danger,
  className,
  ...props
}: RowContent & { danger?: boolean } & Omit<
    ComponentProps<"button">,
    "children"
  >) {
  return (
    <button
      type="button"
      data-choice=""
      aria-expanded={expanded}
      className={cn(menuRowClass, danger && "text-aomi-danger", className)}
      {...props}
    >
      <MenuRowBody
        {...{ label, detail, leading, trailing, end, checked, expanded }}
      />
    </button>
  );
}

/** The line between two parts of a panel, edge to edge. */
export const MenuDivider = () => (
  <div
    role="separator"
    className="bg-aomi-border -mx-1.5 my-1.5 h-px shrink-0"
  />
);

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="type-meta text-aomi-muted px-2.5 pt-1.5 pb-1">{children}</div>
);

type ListProps = {
  options?: readonly MenuOption[];
  /** Named parts, or unnamed ones with a line between them. */
  groups?: readonly MenuGroup[];
  /** The choice. A list picks several, and the menu stays open. Left out, the rows are actions. */
  value?: string | readonly string[];
  onChange?: (id: string) => void;
  /** What the search line looks for, e.g. "wallets"; no search without it. */
  search?: string;
  /** Takes over matching, e.g. a token search on the server. */
  onQuery?: (query: string) => void;
  /** Shown in place of the rows. */
  message?: string;
};

const matches = (option: MenuOption, query: string) =>
  [option.label, option.detail, option.keywords].some(
    (text) => typeof text === "string" && text.toLowerCase().includes(query),
  );

/** Arrow keys, Home and End step through the panel's rows. */
export function moveMenuFocus(event: KeyboardEvent<HTMLElement>) {
  const { key, currentTarget, target } = event;
  if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(key)) return;
  const input = target instanceof HTMLInputElement ? target : null;
  if (input && !("menuSearch" in input.dataset)) return;
  if (input && (key === "Home" || key === "End")) return;
  const rows = Array.from(
    currentTarget.querySelectorAll<HTMLButtonElement>(
      "[data-choice]:not(:disabled)",
    ),
  );
  if (key === "Enter") {
    if (!input) return;
    event.preventDefault();
    rows[0]?.click();
    return;
  }
  event.preventDefault();
  const at = rows.indexOf(target as HTMLButtonElement);
  if (key === "ArrowUp" && at <= 0) {
    const search = currentTarget.querySelector<HTMLInputElement>(
      "input[data-menu-search]",
    );
    return (search ?? rows.at(-1))?.focus();
  }
  const next =
    key === "Home"
      ? 0
      : key === "End"
        ? rows.length - 1
        : at + (key === "ArrowDown" ? 1 : -1);
  rows[next % rows.length]?.focus();
}

export function MenuList({
  options = [],
  groups = [{ options }],
  value,
  onChange,
  search,
  onQuery,
  message,
}: ListProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const wanted = onQuery ? "" : query.trim().toLowerCase();
  const picks = value !== undefined;
  const chosen = (id: string) =>
    typeof value === "string" ? value === id : Boolean(value?.includes(id));
  const shown = groups
    .map((group) => ({
      ...group,
      options: wanted
        ? group.options.filter((option) => matches(option, wanted))
        : group.options,
    }))
    .filter((group) => group.options.length > 0);

  const row = (option: MenuOption) => {
    const branches = option.branches?.length ? option.branches : undefined;
    const open = expanded === option.id;
    return (
      <div key={option.id}>
        <div className="group/option relative">
          <MenuRow
            label={option.label}
            detail={option.detail}
            leading={option.leading}
            trailing={option.trailing}
            end={option.end}
            danger={option.danger}
            disabled={option.disabled}
            title={option.keywords}
            role={picks ? undefined : "menuitem"}
            aria-pressed={picks && !branches ? chosen(option.id) : undefined}
            checked={picks && !branches ? chosen(option.id) : undefined}
            expanded={branches ? open : undefined}
            onClick={() => {
              if (branches) setExpanded(open ? undefined : option.id);
              else if (option.onSelect) void option.onSelect();
              else onChange?.(option.id);
            }}
          />
          {option.action ? (
            // Takes the check's place, so the amounts stay in line.
            <span className="bg-aomi-raised absolute inset-y-0 right-1 my-auto flex h-7 items-center rounded-full group-hover/option:opacity-100 focus-within:opacity-100 pointer-fine:opacity-0">
              {option.action}
            </span>
          ) : null}
        </div>
        {branches ? (
          <Fold open={open}>
            <div className="border-aomi-border ml-5 border-l pl-1">
              {branches.map(row)}
            </div>
          </Fold>
        ) : null}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-col" onKeyDown={moveMenuFocus}>
      {search ? (
        <label className="border-aomi-border flex h-11 shrink-0 cursor-text items-center gap-2.5 border-b px-4 max-md:h-12">
          <span className="flex size-5 shrink-0 items-center justify-center">
            <MagnifyingGlassIcon
              aria-hidden
              className="text-aomi-muted size-4"
            />
          </span>
          <input
            data-menu-search=""
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setExpanded(undefined);
              onQuery?.(event.target.value);
            }}
            aria-label={"Search " + search}
            placeholder={"Search " + search}
            /* text-base (16px) below md: iOS zooms into smaller fields (allowed literal). */
            className="placeholder:text-aomi-muted md:type-row min-w-0 flex-1 bg-transparent text-base outline-none md:font-normal"
          />
        </label>
      ) : null}
      <div className="aui-command-list max-h-[296px] min-h-0 overflow-y-auto overscroll-contain p-1.5">
        {message || !shown.length ? (
          <p role="status" className="type-meta text-aomi-muted px-2.5 py-2">
            {message || `No matching ${search ?? "options"}.`}
          </p>
        ) : (
          shown.map((group, index) => (
            <div
              key={group.label ?? index}
              role="group"
              aria-label={group.label}
            >
              {index > 0 && !group.label ? <MenuDivider /> : null}
              {group.label ? (
                <div className={cn(index > 0 && "pt-1.5")}>
                  <MenuLabel>{group.label}</MenuLabel>
                </div>
              ) : null}
              {group.options.map(row)}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const triggerLook = {
  /** Toolbars and page filters. */
  pill: "bg-aomi-surface-2 hover:bg-aomi-fill-hover data-[state=open]:bg-aomi-fill-hover type-control h-8 max-w-full shrink-0 rounded-full px-3 font-medium",
  /** A form field. */
  field:
    "bg-aomi-surface-2 hover:bg-aomi-fill-hover data-[state=open]:bg-aomi-fill-hover rounded-control type-row focus-visible:ring-aomi-ring h-10 w-full px-3 font-normal focus-visible:ring-2 max-md:h-11 max-md:text-base",
  /** The composer: no fill until you point at it. */
  ghost:
    "hover:bg-aomi-hover data-[state=open]:bg-aomi-hover type-control h-8 shrink-0 rounded-full px-2.5 font-normal",
  /** On a grey field, e.g. the token beside an amount. */
  raised:
    "bg-aomi-raised shadow-lift type-control h-8 shrink-0 rounded-full px-3 font-medium",
};

export type MenuLook = keyof typeof triggerLook;

export const menuTriggerClass = (look: MenuLook = "pill") =>
  cn(
    "text-aomi-fg flex min-w-0 items-center gap-2 text-left outline-none transition-colors disabled:opacity-60",
    triggerLook[look],
  );

/** Turns over while its menu is open. */
export const MenuCaret = ({ className }: { className?: string }) => (
  <CaretDownIcon
    aria-hidden
    className={cn(
      "text-aomi-muted duration-base size-3.5 shrink-0 transition-[rotate] in-[[aria-haspopup][data-state=open]]:rotate-180 motion-reduce:transition-none",
      className,
    )}
  />
);

const CHECK_LANDS = 90;

export type MenuProps = ListProps & {
  /** Accessible name of the trigger and the panel. */
  label?: string;
  look?: MenuLook;
  /** What the trigger shows in place of the chosen option. */
  trigger?: ReactNode;
  /** Shown while nothing is chosen. */
  placeholder?: ReactNode;
  /** A muted word before the value, e.g. "Status". */
  prefix?: string;
  /** Pinned under the list, behind a line. */
  footer?: (close: () => void) => ReactNode;
  align?: "start" | "end";
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
  onOpenChange?: (open: boolean) => void;
  /** A trigger of your own (one element), e.g. an icon button. */
  children?: ReactElement;
};

export function Menu({
  label,
  look = "pill",
  trigger,
  placeholder,
  prefix,
  footer,
  align = "start",
  disabled,
  className,
  contentClassName,
  onOpenChange,
  children,
  ...list
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const pointerOpen = useRef(false);
  const all = list.groups?.flatMap((group) => group.options) ?? list.options;
  const current = all?.find((option) => option.id === list.value);
  const several = typeof list.value === "object";
  const actions = list.value === undefined;
  const toggle = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  const closing = (option: MenuOption): MenuOption => ({
    ...option,
    branches: option.branches?.map(closing),
    onSelect:
      option.onSelect &&
      (() => {
        toggle(false);
        return option.onSelect?.();
      }),
  });
  const groups = (list.groups ?? [{ options: list.options ?? [] }]).map(
    (group) => ({ ...group, options: group.options.map(closing) }),
  );
  return (
    <Popover open={open && !disabled} onOpenChange={toggle}>
      <PopoverTrigger
        asChild
        disabled={disabled}
        aria-haspopup={actions ? "menu" : "dialog"}
        onPointerDown={() => {
          pointerOpen.current = true;
        }}
        onKeyDown={() => {
          pointerOpen.current = false;
        }}
      >
        {children ?? (
          <button
            type="button"
            aria-label={label}
            className={cn(menuTriggerClass(look), className)}
          >
            {prefix ? <span className="text-aomi-muted">{prefix}</span> : null}
            {trigger ??
              (current ? (
                <>
                  {current.leading ? (
                    <span className="flex shrink-0 items-center [&>svg]:size-4">
                      {current.leading}
                    </span>
                  ) : null}
                  <span className="min-w-0 truncate">{current.label}</span>
                  {look === "field" && current.detail ? (
                    <span className="type-meta text-aomi-muted truncate">
                      {current.detail}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-aomi-muted flex min-w-0 items-center gap-2 truncate">
                  {placeholder}
                </span>
              ))}
            <MenuCaret className={cn(look === "field" && "ml-auto")} />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={align}
        {...(actions && { role: "menu" })}
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        onOpenAutoFocus={(event) => {
          // A tap must not raise the phone keyboard or ring the first row.
          const phone = window.matchMedia?.("(max-width: 767px)").matches;
          if (!pointerOpen.current || (list.search && !phone)) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        className={cn(
          "flex max-h-[var(--radix-popover-content-available-height)] max-w-[var(--radix-popover-content-available-width)] flex-col overflow-hidden p-0",
          list.search ? "w-[300px]" : "w-max min-w-[200px]",
          look === "field" &&
            "w-[max(var(--radix-popover-trigger-width),240px)]",
          contentClassName,
        )}
      >
        <MenuList
          {...list}
          options={undefined}
          groups={groups}
          onChange={(id) => {
            list.onChange?.(id);
            if (several) return;
            // The check lands on the choice before the menu goes.
            if (actions || still()) toggle(false);
            else window.setTimeout(toggle, CHECK_LANDS, false);
          }}
        />
        {footer ? (
          <div className="border-aomi-border shrink-0 border-t p-1.5">
            {footer(() => toggle(false))}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
