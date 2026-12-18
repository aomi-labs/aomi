/**
 * Run admission at the edge for `POST /v1/run` and MCP `aomi_run`, per
 * Cloudflare location and approximate. Tokenless and guest callers count by
 * client IP (IPv6 by its /64); a signed-in caller by its account on MCP, or by
 * its bearer's digest on the mirror. Unbound limiters (`wrangler dev`) admit.
 */
import type { EdgeEnv } from "../env";
import { sha256Hex } from "./crypto";

/** The binding's period must be 10 or 60 seconds; run-limit.test.ts checks wrangler binds these. */
export const RUN_LIMITS = {
  opening: { binding: "OPENING_LIMIT", limit: 2, period: 60 },
  anonymous: { binding: "RUN_LIMIT_ANONYMOUS", limit: 10, period: 60 },
  signedIn: { binding: "RUN_LIMIT_SIGNED_IN", limit: 20, period: 60 },
} as const;

type Rule = Exclude<keyof typeof RUN_LIMITS, "opening">;

/** IPv4 whole (IPv4-mapped included), IPv6 as its /64. */
export function clientNetwork(ip: string): string {
  ip = ip.trim().toLowerCase();
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1);
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = Array(Math.max(0, 8 - left.length - right.length)).fill("0");
  const groups = [...left, ...fill, ...right].slice(0, 4);
  return `${groups.map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

const warnedUnbound = new Set<string>();

/**
 * Count one run; the rule it is over, or null. A signed-in account counts by
 * account, a non-cap mirror bearer by its digest, anyone else (including
 * `Bearer cap_`/`rcap_` callers) by client IP. A missing client IP or a missing
 * or failing limiter admits (warning once per binding when a topology is set).
 */
export async function admitRun(
  env: EdgeEnv,
  request: Request,
  account?: { accountId: string; guest: boolean },
): Promise<Rule | null> {
  const rawAuth = account ? null : request.headers.get("authorization")?.trim();
  const authorization = rawAuth && !/^bearer\s+r?cap_/i.test(rawAuth) ? rawAuth : null;
  const ip = request.headers.get("cf-connecting-ip");
  const [rule, key]: [Rule, string | null] =
    account && !account.guest ? ["signedIn", `account:${account.accountId}`]
    : authorization ? ["signedIn", `token:${await sha256Hex(authorization)}`]
    : ["anonymous", ip && `ip:${clientNetwork(ip)}`];
  const { binding } = RUN_LIMITS[rule];
  const limiter = env[binding];
  if (!limiter) {
    if (env.EDGE_TOPOLOGY && !warnedUnbound.has(binding)) {
      warnedUnbound.add(binding);
      console.warn("edge.run_limit.unbound", { binding, topology: env.EDGE_TOPOLOGY });
    }
    return null;
  }
  if (!key) return null;
  try {
    const { success } = await limiter.limit({ key: `${env.EDGE_TOPOLOGY ?? "default"}:${key}` });
    return success ? null : rule;
  } catch (error) {
    console.warn("edge.run_limit.failed", { error: String(error) });
    return null;
  }
}

/** api-server's `rate_limited` envelope: 429 on HTTP, a 200 JSON-RPC tool error on MCP. `signIn` is OAuth metadata. */
export function runRateLimited(rule: Rule, { rpc, signIn }: { rpc?: { id: unknown }; signIn?: string }): Response {
  const { limit, period } = RUN_LIMITS[rule];
  const why = "Retry the same call after Retry-After.";
  const next: object[] = [rpc ? { tool: "aomi_run", why } : { method: "POST /v1/run", why }];
  if (rule === "anonymous" && signIn)
    next.push({ method: `GET ${signIn}`, why: `Sign in with OAuth; signed-in callers may start ${RUN_LIMITS.signedIn.limit} runs a minute.` });
  const error = { code: "rate_limited", reason: `This caller started ${limit} runs in the last minute.`, fix: "Wait for Retry-After, then retry the same call.", retryable: true, next };
  const body = rpc
    ? { jsonrpc: "2.0", id: rpc.id ?? null, result: { content: [{ type: "text", text: JSON.stringify(error, null, 2) }], structuredContent: error, isError: true } }
    : error;
  return Response.json(body, { status: rpc ? 200 : 429, headers: { "retry-after": String(period), "cache-control": "no-store" } });
}
