import { createFileRoute } from "@tanstack/react-router";
import { ProvidersView } from "@/features/operate/providers-view";

export const Route = createFileRoute("/_control/model-keys")({
  component: ProvidersPage,
});

function ProvidersPage() {
  return <ProvidersView />;
}
