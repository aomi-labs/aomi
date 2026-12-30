import { createFileRoute } from "@tanstack/react-router";
import { resolveAgentIdentity } from "@aomi-labs/client";

/** One agent's own page: every chat started here talks to that agent. */
export const Route = createFileRoute(
  "/_app/agent/$publisher/$name/{-$thread}",
)({
  head: ({ params }) => ({
    meta: [
      {
        title: `${resolveAgentIdentity(`${params.publisher}/${params.name}`).displayName} | Aomi`,
      },
    ],
  }),
});
