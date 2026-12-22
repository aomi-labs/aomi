import { createFileRoute, notFound } from "@tanstack/react-router";
import type { WorkflowsTab } from "@aomi-labs/widget/host-composition";

const TABS: readonly string[] = [
  "saved",
  "schedules",
  "runs",
] satisfies WorkflowsTab[];

export const Route = createFileRoute("/_app/workflows/{-$tab}/{-$id}")({
  beforeLoad: ({ params }) => {
    if (params.tab && !TABS.includes(params.tab)) throw notFound();
  },
  head: () => ({ meta: [{ title: "Workflows | Aomi" }] }),
});
