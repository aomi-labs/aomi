"use client";

import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { LoadingPane, SkeletonRow } from "@/ui/aomi/loading-pane";
import { WarningCircleIcon } from "@/icons/ui-icons";

/** Before the first data arrives. A later failed poll keeps what is shown. */
export function LoadState({
  what,
  list = false,
  failed = false,
  retry,
}: {
  what: string;
  /** The page's own list: rows hold its place, not a spinner. */
  list?: boolean;
  failed?: boolean;
  retry?: () => void;
}) {
  if (!failed && list)
    return (
      <div role="status" aria-label={"Loading " + what}>
        {[0, 1, 2, 3, 4].map((row) => (
          <SkeletonRow
            key={row}
            mark="rounded-control size-9"
            className="border-aomi-border-soft border-b px-0 py-3.5"
          />
        ))}
      </div>
    );
  if (!failed) return <LoadingPane label={"Loading " + what} />;
  return (
    <div role="alert">
      <EmptyState
        compact={!list}
        icon={list && <WarningCircleIcon />}
        title={`Couldn’t load ${what}`}
        action={<AomiButton onClick={retry}>Try again</AomiButton>}
      />
    </div>
  );
}
