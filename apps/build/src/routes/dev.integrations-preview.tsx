import { createFileRoute, notFound } from "@tanstack/react-router";
import IntegrationsPreview from "@/features/dev/integrations-preview";

export const Route = createFileRoute("/dev/integrations-preview")({
  beforeLoad: () => {
    if (process.env.NODE_ENV === "production") throw notFound();
  },
  component: IntegrationsPreview,
});
