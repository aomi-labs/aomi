import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/operate/channels")({
  validateSearch: (search: Record<string, unknown>) =>
    search as Record<string, string | string[] | undefined>,
  beforeLoad: ({ params, search }) => {
    throw redirect({ href: "/channels", statusCode: 307 });
  },
});
