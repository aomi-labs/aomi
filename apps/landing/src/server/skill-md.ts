import "@tanstack/react-start/server-only";
import { readAgentFile } from "./assets";

export async function GET() {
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
