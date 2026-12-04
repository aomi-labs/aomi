/**
 * Fleet-wide admission for Aomi runs: the HTTP mirror's `POST /v1/run` and
 * the MCP `tools/call` of `aomi_run`. Two Workers Rate Limiting bindings
 * count runs per caller across every api-server box, so the per-process
 * limiter in api-server (`builds/limits.rs`) stays only as a per-box load
 * guard.
 *
 * An anonymous caller is counted by CF-Connecting-IP. A signed-in caller is
 * counted by its verified account subject where the edge verified it (the
 * portal MCP), else by the credential it sent: a Build `cap_…` by the cap and
 * an unverified account token by its digest, so a forged token can never
 * spend a real account's budget.
 *
 * A missing binding (local dev, tests, an environment deployed without one)
 * admits every run and logs once per isolate.
 */
import type { EdgeEnv, RateLimiter } from "../env";

/** Calls per period; the binding's period must be 10 or 60 seconds. Kept in step with wrangler.jsonc and wrangler.rc.jsonc. */
export const RUN_LIMITS = {
  anonymous: { binding: "RUN_LIMIT_ANONYMOUS", limit: 10, period: 60 },
  signedIn: { binding: "RUN_LIMIT_SIGNED_IN", limit: 20, period: 60 },
} as const;

/** Whom a run is counted against. */
export type RunCaller =
  | { kind: "ip"; ip: string }
  | { kind: "account"; subject: string }
  | { kind: "cap"; cap: string }
  | { kind: "token"; token: string };

export type RunRefusal = { retryAfter: number };

export const RUN_RATE_LIMITED = {
  code: "rate_limited",
  reason: "This caller started too many runs in the last minute.",
  fix: "Wait a minute, then retry the same call.",
  retryable: true,
  next: [],
} as const;

const warned = new Set<string>();

/** The anonymous caller: Cloudflare's client address, which a client cannot set. */
export function anonymousCaller(request: Request): RunCaller {
  return {
    kind: "ip",
    ip: request.headers.get("cf-connecting-ip")?.trim() || "unknown",
  };
}

/** The caller a mirror request names in Authorization, unverified: a cap, a token, or nobody. */
export function mirrorCaller(request: Request): RunCaller {
  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) return anonymousCaller(request);
  const token = authorization.replace(/^bearer\s+/i, "");
  return token.startsWith("cap_")
    ? { kind: "cap", cap: token }
    : { kind: "token", token };
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The counter key. Credentials are hashed; the topology keeps staging and production apart in a shared namespace. */
async function keyOf(caller: RunCaller, env: EdgeEnv): Promise<string> {
  const id =
    caller.kind === "ip"
      ? caller.ip
      : caller.kind === "account"
        ? caller.subject
        : await digest(caller.kind === "cap" ? caller.cap : caller.token);
  return `${env.EDGE_TOPOLOGY ?? "default"}:${caller.kind}:${id}`;
}

/** Count one run; a refusal says how long to wait. Missing or failing bindings admit. */
export async function admitRun(
  env: EdgeEnv,
  caller: RunCaller,
): Promise<RunRefusal | null> {
  const rule =
    caller.kind === "ip" ? RUN_LIMITS.anonymous : RUN_LIMITS.signedIn;
  const limiter = env[rule.binding];
  if (!limiter) {
    if (!warned.has(rule.binding)) {
      warned.add(rule.binding);
      console.warn("edge.run_limit.unbound", { binding: rule.binding });
    }
    return null;
  }
  try {
    const { success } = await limiter.limit({ key: await keyOf(caller, env) });
    return success ? null : { retryAfter: rule.period };
  } catch (error) {
    // The api-server limiter still guards each box; never fail a run on the counter.
    console.warn("edge.run_limit.failed", {
      binding: rule.binding,
      error: String(error),
    });
    return null;
  }
}

/** The HTTP mirror's refusal, in api-server's error shape. */
export function runRateLimited(refusal: RunRefusal): Response {
  return Response.json(RUN_RATE_LIMITED, {
    status: 429,
    headers: {
      "retry-after": String(refusal.retryAfter),
      "cache-control": "no-store",
    },
  });
}

/** The MCP refusal: the JSON-RPC tool error api-server returns for `rate_limited`. */
export function mcpRunRateLimited(id: unknown, refusal: RunRefusal): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      result: {
        content: [
          { type: "text", text: JSON.stringify(RUN_RATE_LIMITED, null, 2) },
        ],
        structuredContent: RUN_RATE_LIMITED,
        isError: true,
      },
    },
    {
      status: 429,
      headers: {
        "retry-after": String(refusal.retryAfter),
        "cache-control": "no-store",
      },
    },
  );
}

/** Test hook: forget which unbound limiters were already logged. */
export function resetRunLimitWarnings(): void {
  warned.clear();
}
