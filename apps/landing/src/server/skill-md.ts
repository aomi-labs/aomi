import "@tanstack/react-start/server-only";
import { readAgentFile } from "./assets";

const mcpOrigins: Readonly<Record<string, string>> = {
  "https://api.aomi.dev": "https://mcp.aomi.dev",
  "https://api-staging.aomi.dev": "https://mcp-staging.aomi.dev",
  "https://api-rc.aomi.dev": "https://mcp-rc.aomi.dev",
};

const expectedBackends: Readonly<Record<string, string>> = {
  "https://aomi.dev": "https://api.aomi.dev",
  "https://staging.aomi.dev": "https://api-staging.aomi.dev",
};

export async function GET(request: Request) {
  const site = new URL(request.url).origin;
  const configured = process.env.BACKEND_URL;
  const api = configured ? URL.parse(configured)?.origin : undefined;
  const expected = expectedBackends[site];
  if (!api || (expected && api !== expected)) {
    return new Response(
      "Landing BACKEND_URL is missing or invalid for this site.",
      {
        status: 503,
        headers: { "cache-control": "no-store" },
      },
    );
  }

  let body = readAgentFile("skill.md")
    .replaceAll("https://api.aomi.dev", api)
    .replaceAll("https://aomi.dev", site);
  const mcp = mcpOrigins[api];
  body = mcp
    ? body.replaceAll("https://mcp.aomi.dev", mcp)
    : body.replace(/^MCP is available[^\n]*\n[^\n]*\n/m, "");

  return new Response(body, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control":
        "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
