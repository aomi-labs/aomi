import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { ChannelsView } from "@/features/operate/channels-view";

export const Route = createFileRoute("/_control/channels")({
  component: ChannelsPage,
});

function ChannelsPage() {
  return (
    <Suspense fallback={null}>
      <ChannelsView />
    </Suspense>
  );
}
