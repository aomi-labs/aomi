import type { EdgeEnv } from "../env";

// No isolate cache. A withdrawn origin must disappear on the next request.
// A failed read leaves independent Edge and service routes available.
export async function admission(env: EdgeEnv): Promise<string[]> {
  if (!env.FLEET) return env.admitted ?? [];
  try {
    const response = await env.FLEET.fetch(new Request("https://fleet/origins", {
      signal: AbortSignal.timeout(1500),
    }));
    if (!response.ok) return [];
    const { origins, generation } = await response.json() as { origins: unknown; generation: number };
    if (!Number.isSafeInteger(generation) || generation < 1 || !Array.isArray(origins) ||
        !origins.every(origin => typeof origin === "string" &&
          /^https:\/\/[a-z0-9-]+\.origins\.aomi\.dev$/.test(origin))) return [];
    const start = Math.floor(Math.random() * origins.length);
    return origins.slice(start).concat(origins.slice(0, start));
  } catch {
    return [];
  }
}
