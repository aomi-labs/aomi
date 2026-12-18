import { createFileRoute, redirect } from "@tanstack/react-router";
import { PortalAomiFrame } from "@/components/shell/portal-aomi-frame";

export const Route = createFileRoute("/")({
  beforeLoad: ({ location }) => {
    const params = new URLSearchParams(location.searchStr);
    if (params.get("response_type") === "code" && params.get("client_id"))
      throw redirect({
        href: `/api/auth/oauth2/authorize${location.searchStr}`,
        reloadDocument: true,
      });
  },
  component: PortalAomiFrame,
});
