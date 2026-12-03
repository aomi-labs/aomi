import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/integrations")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href:
        "/channels" +
        location.searchStr +
        (location.hash ? "#" + location.hash : ""),
      statusCode: 307,
    });
  },
});
