import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_control/build")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href:
        "/create" +
        location.searchStr +
        (location.hash ? "#" + location.hash : ""),
      statusCode: 307,
    });
  },
});
