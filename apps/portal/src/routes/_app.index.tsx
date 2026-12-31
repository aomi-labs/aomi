import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/")({
  beforeLoad: ({ location }) => {
    const params = new URLSearchParams(location.searchStr);
    if (params.get("response_type") === "code" && params.get("client_id"))
      throw redirect({
        href: `/api/auth/oauth2/authorize${location.searchStr}`,
        reloadDocument: true,
      });
    // Links from before pages had their own paths.
    const agent = params.get("lock_agent") === "1" && params.get("agent");
    if (agent && /^[^/]+\/[^/]+$/.test(agent)) {
      params.delete("agent");
      params.delete("lock_agent");
      throw redirect({
        href: `/agent/${agent}` + (params.size ? `?${params}` : ""),
        replace: true,
      });
    }
    const thread = params.get("thread")?.trim();
    const portfolio = params.get("page") === "portfolio";
    if (!thread && !portfolio) return;
    params.delete("thread");
    params.delete("page");
    const path = thread ? `/chat/${encodeURIComponent(thread)}` : "/portfolio";
    throw redirect({
      href: path + (params.size ? `?${params}` : ""),
      replace: true,
    });
  },
});
