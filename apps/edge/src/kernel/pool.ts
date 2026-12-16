import type { FetchLike } from "./proxy";
import { localAdmission, type EdgeEnv } from "../env";

const ORIGIN =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.origins\.aomi\.dev$/;

// Never cache admission across requests. A withdrawn origin must disappear
// on reconnect, even when the caller resumes the same thread.
export async function admission(env: EdgeEnv): Promise<string[]> {
  if (!env.FLEET) return env[localAdmission]?.() ?? [];
  try {
    const response = await env.FLEET.fetch(
      new Request("https://fleet/origins", {
        redirect: "manual",
        signal: AbortSignal.timeout(1500),
      }),
    );
    if (!response.ok) return [];
    const { origins, generation } = (await response.json()) as {
      origins: unknown;
      generation: number;
    };
    if (
      !Number.isSafeInteger(generation) ||
      generation < 1 ||
      !Array.isArray(origins) ||
      origins.length === 0 ||
      !origins.every(
        (origin) => typeof origin === "string" && ORIGIN.test(origin),
      )
    )
      return [];
    const pool = [...new Set<string>(origins)];
    const start = Math.floor(Math.random() * pool.length);
    return pool.slice(start).concat(pool.slice(0, start));
  } catch {
    return [];
  }
}

// Normalize encoded separators and dot segments before attaching Access credentials.
function controlPath(pathname: string): boolean {
  try {
    const path = decodeURIComponent(pathname).replaceAll("\\", "/");
    // A second decoding pass downstream must not change the path.
    if (/%[0-9a-f]{2}/i.test(path)) return true;
    const normalized = new URL("https://origin.invalid" + path).pathname;
    return /^\/+_fleet(?:\/|$)/i.test(normalized);
  } catch {
    return true;
  }
}

// Use a data-only Access identity. Never follow a redirect with those credentials.
export function originFetch(env: EdgeEnv, send: FetchLike): FetchLike {
  if (!env.FLEET) return send;
  return (request, init) => {
    const url = new URL(request.url);
    if (!ORIGIN.test(url.origin)) return send(request, init);
    if (!env.FLEET_ACCESS_ID || !env.FLEET_ACCESS_SECRET || controlPath(url.pathname))
      return Promise.resolve(new Response(null, { status: 503, headers: { "cache-control": "no-store" } }));
    const headers = new Headers(init?.headers ?? request.headers);
    headers.set("CF-Access-Client-Id", env.FLEET_ACCESS_ID);
    headers.set("CF-Access-Client-Secret", env.FLEET_ACCESS_SECRET);
    const options: RequestInit & { duplex?: "half" } = { headers, redirect: "manual" };
    if (request.body) options.duplex = "half";
    return send(new Request(request, options), { ...init, ...options });
  };
}
