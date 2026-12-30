import { createFileRoute } from "@tanstack/react-router";

import { NewView } from "@/features/packages/new-view";

export const Route = createFileRoute("/_control/new")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { start?: "package" | "agent" } =>
    search.start === "agent" || search.start === "package"
      ? { start: search.start }
      : {},
  component: function NewPage() {
    return <NewView {...Route.useSearch()} />;
  },
});
