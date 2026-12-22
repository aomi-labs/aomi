"use client";
export { SearchField } from "@/ui/aomi/search-field";
import { MagnifyingGlassIcon } from "@/icons/ui-icons";
import { EmptyState } from "@/ui/aomi/empty-state";

export function EmptyList() {
  return (
    <EmptyState
      icon={<MagnifyingGlassIcon />}
      title="No packages found"
      description="Try another search or section."
    />
  );
}
