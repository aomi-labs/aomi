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
