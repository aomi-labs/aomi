import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/create")({
  beforeLoad: () => {
    throw redirect({ to: "/new", replace: true });
  },
});
