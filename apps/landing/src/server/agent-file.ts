import "@tanstack/react-start/server-only";
import { readAgentFile } from "./assets";

/**
 * An agent file that names this environment's API and MCP server. The MCP host
 * is the API host with `mcp` for `api`; a local API has none of its own, so the
 * file keeps the production address.
 */
export function agentFileResponse(name: string, contentType: string): Response {
  const api = URL.parse(process.env.NEXT_PUBLIC_BACKEND_URL ?? "")?.origin;
  if (!api) {
    return new Response(
      "Landing NEXT_PUBLIC_BACKEND_URL is missing or invalid.",
      {
        status: 503,
        headers: { "cache-control": "no-store" },
      },
    );
  }

  const mcp = api.endsWith(".aomi.dev")
    ? api.replace("//api", "//mcp")
    : "https://mcp.aomi.dev";
  return new Response(
    readAgentFile(name)
      .replaceAll("https://api.aomi.dev", api)
      .replaceAll("https://mcp.aomi.dev", mcp),
    {
      headers: {
        "content-type": `${contentType}; charset=utf-8`,
        "cache-control":
          "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}
