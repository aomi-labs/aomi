"use client";

import { LoadingPane, LoadingRows } from "@/ui/aomi/loading-pane";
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
      <LoadingRows
        label={"Loading " + what}
        rows={5}
        flat
        mark="size-8 rounded-control"
      />
    );
  if (!failed) return <LoadingPane label={"Loading " + what} />;
  return <Notice onRetry={retry}>Couldn’t load {what}.</Notice>;
}
