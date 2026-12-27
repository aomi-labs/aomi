import { createFileRoute } from "@tanstack/react-router";
import { CreateView } from "@/features/create/create-view";

export const Route = createFileRoute("/_control/create")({
  component: BuildPage,
});

function BuildPage() {
  return <CreateView />;
}
