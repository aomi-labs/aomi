"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { cn } from "@/lib/cn";
import { MagnifyingGlassIcon } from "@/icons/ui-icons";
import { AomiButton } from "./button";
import { SearchField } from "./search-field";

/**
 * The one line under a page's title: its tabs at the left, its tools at the
 * right. It stays in reach while a long list scrolls; the bleed covers the
 * rows' hover fill, which hangs outside the column. On a phone the tools take
 * their own line. It paints the page's colour, or the dialog's inside one.
 */
export function PageBar({
  tabs,
  toolsRef,
  end,
  children,
}: {
  tabs?: ReactNode;
  /** The page's own button, last on the line. */
  end?: ReactNode;
  /** Where a list inside the page puts its own `PageTools`. */
  toolsRef?: Ref<HTMLDivElement>;
  /** `PageTools`. */
  children?: ReactNode;
}) {
  return (
    <div className="@container sticky top-0 z-10 -mx-2 bg-[var(--aomi-surface-under,var(--aomi-bg))] px-2">
      <div className="@xl:border-aomi-border flex flex-wrap items-stretch @xl:min-h-11 @xl:flex-nowrap @xl:items-center @xl:gap-x-1 @xl:border-b">
        {tabs ? (
          <div
            className={cn(
              "@max-xl:border-aomi-border min-w-0 shrink-0 @max-xl:border-b @xl:mr-3",
              end ? "@max-xl:flex-1" : "@max-xl:basis-full",
            )}
          >
            {tabs}
          </div>
        ) : null}
        <div
          ref={toolsRef}
          className="flex min-w-0 flex-1 flex-col justify-center empty:hidden @max-xl:order-1 @max-xl:basis-full"
        >
          {children}
        </div>
        {end ? (
          <div className="@max-xl:border-aomi-border ml-auto flex shrink-0 items-center gap-1 @max-xl:border-b @max-xl:pl-2">
            {end}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * What finds things on a page, always in this order: search, filters, Clear
 * while something is filtered, then how the list looks.
 */
export function PageTools({
  search,
  children,
  onClear,
  view,
}: {
  search?: { label: string; query: string; onChange: (query: string) => void };
  /** The filters: `Menu` pills. */
  children?: ReactNode;
  /** Undoes every filter. Pass it only while something is filtered. */
  onClear?: () => void;
  view?: ReactNode;
}) {
  return (
    <div className="flex min-h-11 min-w-0 flex-wrap items-center justify-end gap-1.5 py-1.5 max-md:min-h-12">
      {search ? <PageSearch {...search} /> : null}
      {children}
      {onClear ? (
        <AomiButton
          variant="ghost"
          size="sm"
          onClick={onClear}
          className="duration-base ease-aomi transition-opacity motion-reduce:transition-none starting:opacity-0"
        >
          Clear
        </AomiButton>
      ) : null}
      {view}
    </div>
  );
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Search as an icon that opens into a field: the field grows out of the icon,
 * which slides to its start. It stays open while it holds text. Escape empties
 * it, then closes it. "/" opens it from the page. */
function PageSearch({
  label,
  query,
  onChange,
}: {
  label: string;
  query: string;
  onChange: (query: string) => void;
}) {
  const [opened, setOpened] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Focus follows the person's own opening and closing, nothing else. */
  const focus = useRef(false);
  const open = opened || !!query;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        typing(event.target) ||
        document.querySelector('[role="dialog"], [role="menu"]')
      )
        return;
      event.preventDefault();
      focus.current = true;
      setOpened(true);
      field.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useLayoutEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    (open ? field : button).current?.focus();
  }, [open]);

  if (!open)
    return (
      <AomiButton
        ref={button}
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-keyshortcuts="/"
        title={label + " (/)"}
        onClick={() => {
          focus.current = true;
          setOpened(true);
        }}
      >
        <MagnifyingGlassIcon className="size-4" />
      </AomiButton>
    );
  return (
    <div
      className="duration-base ease-aomi rounded-pill [&_label>*]:duration-base [&_label>*]:ease-aomi @container/search w-44 transition-[clip-path] [clip-path:inset(-2px_-2px_-2px_-2px_round_99px)] motion-reduce:transition-none @max-xl:min-w-24 @max-xl:flex-1 starting:[clip-path:inset(-2px_-2px_-2px_calc(100%-2rem)_round_99px)] [&_label>*]:transition-transform motion-reduce:[&_label>*]:transition-none starting:[&_label>*]:translate-x-[calc(100cqw-2.125rem)]"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setOpened(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || query) return;
        event.stopPropagation();
        focus.current = true;
        setOpened(false);
      }}
    >
      <SearchField
        searchRef={field}
        label={label}
        placeholder="Search"
        query={query}
        onQueryChange={onChange}
        shortcut={null}
        clearOnEscape
      />
    </div>
  );
}
