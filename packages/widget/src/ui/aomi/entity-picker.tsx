"use client";

import { useState, type ReactNode } from "react";
import { CaretDownIcon, CheckIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { Popover, PopoverTrigger, PopoverContent } from "@/ui/popover";
import { SearchField } from "./search-field";
import { fieldClass } from "./form-field";

export type EntityOption = {
  id: string;
  label: string;
  leading?: ReactNode;
  detail?: string;
  keywords?: string;
  trailing?: ReactNode;
  action?: ReactNode;
  branches?: readonly EntityOption[];
};

type ListProps = {
  label: string;
  options: readonly EntityOption[];
  /** A list picks several: each choice toggles, and the menu stays open. */
  value: string | readonly string[];
  onChange: (id: string) => void;
  /** Passing a query handler delegates matching to the catalog (e.g. token search). */
  onQuery?: (query: string) => void;
  message?: string;
};

export function EntityOptions({
  label,
  options,
  value,
  onChange,
  onQuery,
  message,
}: ListProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const chosen = (id: string) =>
    typeof value === "string" ? value === id : value.includes(id);
  const q = query.trim().toLowerCase();
  const matches =
    onQuery || !q
      ? options
      : options.filter((o) =>
          [o.label, o.detail, o.keywords].some((x) =>
            x?.toLowerCase().includes(q),
          ),
        );

  function row(o: EntityOption) {
    const open = expanded === o.id;
    const branch = !!o.branches?.length;
    return (
      <div key={o.id}>
        <div className="flex items-center">
          <button
            type="button"
            data-choice=""
            aria-expanded={branch ? open : undefined}
            aria-pressed={branch ? undefined : chosen(o.id)}
            title={o.keywords}
            className="aomi-menu-row type-meta text-aomi-fg aria-expanded:bg-aomi-surface-2 flex min-h-10 min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left"
            onClick={() =>
              branch ? setExpanded(open ? undefined : o.id) : onChange(o.id)
            }
          >
            {o.leading && (
              <span className="flex size-6 shrink-0 items-center justify-center">
                {o.leading}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{o.label}</span>
              {o.detail && (
                <span className="type-label text-aomi-muted block truncate font-normal">
                  {o.detail}
                </span>
              )}
            </span>
            {o.trailing}
            {branch ? (
              <CaretDownIcon
                size={13}
                className={cn("shrink-0", open && "rotate-180")}
              />
            ) : chosen(o.id) ? (
              <CheckIcon size={14} className="shrink-0" />
            ) : null}
          </button>
          {o.action}
        </div>
        {branch && open && (
          <div className="border-aomi-border ml-5 border-l pl-1">
            {o.branches?.map(row)}
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      className="flex min-h-0 flex-col"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter")
          return;
        const buttons = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button[data-choice]",
          ),
        );
        if (e.key === "Enter") {
          if (e.target instanceof HTMLInputElement) {
            e.preventDefault();
            buttons[0]?.click();
          }
          return;
        }
        e.preventDefault();
        const i = buttons.indexOf(e.target as HTMLButtonElement);
        const next = i + (e.key === "ArrowDown" ? 1 : -1);
        if (next < 0) e.currentTarget.querySelector("input")?.focus();
        else buttons[next]?.focus();
      }}
    >
      <EntitySearch
        label={label}
        query={query}
        onChange={(q) => {
          setQuery(q);
          setExpanded(undefined);
          onQuery?.(q);
        }}
      />
      <div className="max-h-72 overflow-y-auto overscroll-contain p-[5px]">
        {message || !matches.length ? (
          <p role="status" className="type-meta text-aomi-muted p-3">
            {message || "No matching " + label + "."}
          </p>
        ) : (
          matches.map(row)
        )}
      </div>
    </div>
  );
}

export function EntityPicker({
  name,
  placeholder,
  icon,
  selected,
  disabled,
  align = "start",
  className,
  onOpenChange,
  ...list
}: ListProps & {
  name: string;
  placeholder: string;
  icon: ReactNode;
  selected?: ReactNode;
  disabled?: boolean;
  align?: "start" | "end";
  className?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = list.options.find((o) => o.id === list.value);
  const toggle = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger
        type="button"
        disabled={disabled}
        aria-label={name}
        className={cn(
          fieldClass,
          "hover:bg-aomi-fill-hover data-[state=open]:bg-aomi-fill-hover flex items-center gap-2 text-left disabled:opacity-60",
          className,
        )}
      >
        {selected ??
          (current ? (
            <>
              {current.leading}
              <span className="truncate">{current.label}</span>
              {current.detail && (
                <span className="type-meta text-aomi-muted truncate">
                  {current.detail}
                </span>
              )}
            </>
          ) : (
            <span className="text-aomi-muted flex items-center gap-2">
              {icon}
              {placeholder}
            </span>
          ))}
        <CaretDownIcon className="text-aomi-muted ml-auto shrink-0" size={14} />
      </PopoverTrigger>
      <PopoverContent
        align={align}
        collisionPadding={8}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[max(var(--radix-popover-trigger-width),15rem)] max-w-[var(--radix-popover-content-available-width)] flex-col overflow-hidden p-0"
      >
        <EntityOptions
          {...list}
          onChange={(id) => {
            list.onChange(id);
            if (typeof list.value === "string") toggle(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function EntitySearch({
  label,
  query,
  onChange,
}: {
  label: string;
  query: string;
  onChange: (q: string) => void;
}) {
  const search = "Search " + label;
  return (
    <SearchField
      compact
      label={search}
      placeholder={search}
      query={query}
      onQueryChange={onChange}
      shortcut={null}
    />
  );
}
