"use client";

import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { LoadingPane } from "@/ui/aomi/loading-pane";

/** Before the first data arrives. A later failed poll keeps what is shown. */
export function LoadState({
  what,
  failed = false,
  retry,
}: {
  what: string;
  failed?: boolean;
  retry?: () => void;
}) {
  if (!failed) return <LoadingPane label={"Loading " + what} />;
  return (
    <div role="alert">
      <EmptyState
        compact
        title={`Couldn’t load ${what}`}
        action={<AomiButton onClick={retry}>Try again</AomiButton>}
      />
    </div>
  );
}
