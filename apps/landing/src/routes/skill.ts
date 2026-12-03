import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/skill")({
  server: {
    handlers: {
      GET: async () => {
        const handler = await import("@/server/skill-md");
        return handler.GET();
      },
    },
  },
});
