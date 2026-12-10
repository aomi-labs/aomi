import "@tanstack/react-start/server-only";
import { readAgentFile } from "./assets";

const expectedBackends: Readonly<Record<string, string>> = {
  "https://aomi.dev": "https://api.aomi.dev",
  "https://staging.aomi.dev": "https://api-staging.aomi.dev",
};

export async function GET(request: Request) {
  const site = new URL(request.url).origin;
  const configured = process.env.BACKEND_URL;
  const api =
    expectedBackends[site] ?? (configured && URL.parse(configured)?.origin);
  if (!api) {
    return new Response(
      "Landing BACKEND_URL is missing or invalid for this site.",
      {
        status: 503,
        headers: { "cache-control": "no-store" },
      },
    );
  }

  return new Response(
    readAgentFile("skill.md").replaceAll("https://api.aomi.dev", api),
    {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "cache-control":
          "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}
