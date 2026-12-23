import { createFileRoute } from "@tanstack/react-router";
import { RuleChangeClient } from "@/features/rules/rule-change-client";

/**
 * A rule change by id, the page Telegram and the backend's `approve_url`
 * link to. Signed out, the page opens the wallet picker, then the change.
 */
export const Route = createFileRoute("/rules/$changeId")({
  head: () => ({ meta: [{ title: "Review rule change — Aomi" }] }),
  component: function RuleChangePage() {
    return <RuleChangeClient changeId={Route.useParams().changeId} />;
  },
});
