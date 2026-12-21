import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/build")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href:
        "/new" +
        location.searchStr +
        (location.hash ? "#" + location.hash : ""),
      statusCode: 307,
    });
  },
});
