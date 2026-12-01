import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/providers")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href:
        "/model-keys" +
        location.searchStr +
        (location.hash ? "#" + location.hash : ""),
      statusCode: 307,
    });
  },
});
