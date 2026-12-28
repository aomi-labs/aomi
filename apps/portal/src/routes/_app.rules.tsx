import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/rules")({
  head: () => ({ meta: [{ title: "Rules | Aomi" }] }),
});
