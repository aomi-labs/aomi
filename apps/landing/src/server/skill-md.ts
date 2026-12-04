import "@tanstack/react-start/server-only";
import { readAgentFile } from "./assets";

/**
 * `/skill.md` and `/skill`: the agent-facing guide to search → run → finish.
 * The file names production hosts; another deployment serves its own API,
 * MCP and site hosts, so an agent following it stays in that environment.
 */
export async function GET(request?: Request) {
  const body = forDeployment(
    readAgentFile("skill.md"),
    process.env.NEXT_PUBLIC_BACKEND_URL,
    request && new URL(request.url).origin,
  );
  return new Response(body, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control":
        "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}

/** `body` with production's hosts swapped for this deployment's. */
export function forDeployment(body: string, api?: string, site?: string) {
  if (!api) return body;
  const apiUrl = new URL(api);
  const mcpUrl = new URL(api);
  mcpUrl.hostname = apiUrl.hostname.replace(/^api(?=[.-])/, "mcp");
  return body
    .replaceAll("https://api.aomi.dev", apiUrl.origin)
    .replaceAll("https://mcp.aomi.dev", mcpUrl.origin)
    .replaceAll("https://aomi.dev", site ?? "https://aomi.dev");
}
