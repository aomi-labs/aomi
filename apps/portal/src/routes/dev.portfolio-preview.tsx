import { createFileRoute, notFound } from "@tanstack/react-router";
import { PortfolioPreviewClient } from "@/features/dev/portfolio-preview-client";

export const Route = createFileRoute("/dev/portfolio-preview")({
  beforeLoad: () => {
    if (import.meta.env.PROD) throw notFound();
  },
  component: PortfolioPreviewClient,
});
