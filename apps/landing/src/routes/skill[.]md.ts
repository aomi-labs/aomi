import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/skill.md")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const handler = await import("@/server/skill-md");
        return handler.GET(request);
      },
    },
  },
});
