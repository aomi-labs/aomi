import { createFileRoute } from "@tanstack/react-router";
import { ModelsView } from "@/features/operate/models-view";

export const Route = createFileRoute("/_control/model-keys")({
  component: ProvidersPage,
});

function ProvidersPage() {
  return <ModelsView />;
}
