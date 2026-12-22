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
