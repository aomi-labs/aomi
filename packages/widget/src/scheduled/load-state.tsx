"use client";

import { LoadingPane, SkeletonRow } from "@/ui/aomi/loading-pane";
import { Notice } from "@/ui/aomi/notice";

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
            mark="size-8 rounded-control"
            className="border-aomi-border-soft border-b px-0 py-3.5"
          />
        ))}
      </div>
    );
  if (!failed) return <LoadingPane label={"Loading " + what} />;
  return <Notice onRetry={retry}>Couldn’t load {what}.</Notice>;
}
