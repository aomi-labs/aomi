"use client";
import type { RefObject } from "react";
import { MagnifyingGlassIcon, XIcon } from "@/icons/ui-icons";
/**
 * The Library's search input. Hosts reuse it with their own name and
 * placeholder; `shortcut` is the key hint shown while it is empty, and
 * `clearOnEscape` lets Escape empty a field that holds a query.
 */
export function SearchField({
  query,
  compact = false,
  onQueryChange,
  searchRef,
  label = "Search library",
  placeholder = "Search packages",
  shortcut = "/",
  clearOnEscape = false,
}: {
  query: string;
  compact?: boolean;
  onQueryChange: (query: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  label?: string;
  placeholder?: string;
  shortcut?: string | null;
  clearOnEscape?: boolean;
}) {
  return (
    <label
      className={
        compact
          ? "border-aomi-border flex h-10 min-w-0 shrink-0 items-center gap-2 border-b px-3"
          : "bg-aomi-surface focus-within:ring-aomi-field-ring rounded-control flex h-10 min-w-0 items-center gap-2 px-3 focus-within:ring-1"
      }
    >
      <MagnifyingGlassIcon className="text-aomi-muted size-4 shrink-0" />
      <input
        autoComplete="off"
        ref={searchRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (clearOnEscape && event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            onQueryChange("");
          }
        }}
        aria-label={label}
        placeholder={placeholder}
        /* text-base (16px) below md: iOS zooms into smaller fields (allowed literal). */
        className="placeholder:text-aomi-muted md:type-control min-w-0 flex-1 bg-transparent text-base outline-none"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onQueryChange("")}
          className="text-aomi-muted hover:bg-aomi-hover flex size-5 items-center justify-center rounded-full"
        >
          <XIcon className="size-3" />
        </button>
      ) : shortcut ? (
        <kbd className="text-aomi-muted type-address px-1.5 py-0.5 leading-3">
          {shortcut}
        </kbd>
      ) : null}
    </label>
  );
}
