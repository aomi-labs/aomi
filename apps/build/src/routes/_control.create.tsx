import { createFileRoute } from "@tanstack/react-router";
import { BuildView } from "@/features/build/build-view";

export const Route = createFileRoute("/_control/create")({
  component: BuildPage,
});

function BuildPage() {
  return <BuildView />;
}
