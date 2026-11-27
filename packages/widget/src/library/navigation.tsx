"use client";
import type { RefObject } from "react";
import { MagnifyingGlassIcon, XIcon } from "@/icons/ui-icons";
import { EmptyState } from "@/ui/aomi/empty-state";

export function SearchField({
  query,
  onQueryChange,
  searchRef,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <label className="border-aomi-border bg-aomi-surface focus-within:border-aomi-muted rounded-control flex h-9 min-w-0 items-center gap-2 border px-3">
      <MagnifyingGlassIcon className="text-aomi-muted size-4 shrink-0" />
      <input
        ref={searchRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        aria-label="Search library"
        placeholder="Search packages"
        /* text-base (16px) below md: iOS zooms into smaller fields (allowed literal). */
        className="placeholder:text-aomi-muted min-w-0 flex-1 bg-transparent text-base outline-none md:type-control"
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
      ) : (
        <kbd className="border-aomi-border text-aomi-muted rounded-control border px-1.5 py-0.5 type-address leading-3">
          /
        </kbd>
      )}
    </label>
  );
}

export function EmptyList() {
  return (
    <EmptyState
      icon={<MagnifyingGlassIcon />}
      title="No packages found"
      description="Try another search or section."
    />
  );
}
