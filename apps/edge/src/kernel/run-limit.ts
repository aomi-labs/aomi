/**
 * Run admission at the edge: the HTTP mirror's `POST /v1/run` and the MCP
 * `tools/call` of `aomi_run` are counted with two Workers Rate Limiting
 * bindings before api-server sees them. The count is per Cloudflare location
 * and approximate; the Worker's us-east-1 placement keeps most calls in one
 * place. api-server's per-process limiter (`builds/limits.rs`) stays as a
 * per-box load guard.
 *
 * - A tokenless or guest caller counts against `anonymous`, by client IP
 *   (`CF-Connecting-IP`; IPv6 by its /64, since one host holds a whole /64).
 * - A signed-in MCP caller counts against `signedIn`, by its verified account.
 * - A mirror call with Authorization (unverified at the edge) counts against
 *   `signedIn` twice: by the bearer's digest, so a forged token never spends a
 *   real account's budget, and by client IP, so rotating junk bearers cannot
 *   escape the limit.
 *
 * A refusal is 429 (HTTP) or a 200 JSON-RPC tool error (MCP, whose clients
 * read a non-2xx as a transport failure), each with `Retry-After` set to the
 * whole period. A missing binding or client IP admits and logs once.
 */
import type { EdgeEnv } from "../env";

/** The binding's period must be 10 or 60 seconds. wrangler.jsonc binds these; run-limit.test.ts checks it. */
export const RUN_LIMITS = {
  anonymous: { binding: "RUN_LIMIT_ANONYMOUS", limit: 10, period: 60 },
  signedIn: { binding: "RUN_LIMIT_SIGNED_IN", limit: 20, period: 60 },
} as const;

type Rule = keyof typeof RUN_LIMITS;
type Count = { rule: Rule; key: string } | null;
export type RunRefusal = { rule: Rule };

const logged = new Set<string>();
function logOnce(event: string, detail: Record<string, string>): void {
  if (logged.has(event)) return;
  logged.add(event);
  console.warn(event, detail);
}

/** The client address: IPv4 whole, IPv6 as its /64. Null when Cloudflare sent none. */
export function clientNetwork(request: Request): string | null {
  const ip = request.headers.get("cf-connecting-ip")?.trim().toLowerCase();
  if (!ip) return null;
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // IPv4-mapped
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [
    ...left,
    ...Array(8 - left.length - right.length).fill("0"),
    ...right,
  ];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

function byIp(rule: Rule, request: Request): Count {
  const network = clientNetwork(request);
  if (network) return { rule, key: `ip:${network}` };
  logOnce("edge.run_limit.no_client_ip", { rule });
  return null;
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

/** An MCP run: by account when signed in, by IP when tokenless or a guest. */
export function mcpRunCounts(
  request: Request,
  account?: { accountId: string; guest: boolean },
): Count[] {
  return account && !account.guest
    ? [{ rule: "signedIn", key: `account:${account.accountId}` }]
    : [byIp("anonymous", request)];
}

/** A mirror run: by IP, or by bearer digest and IP at the signed-in limit. */
export async function mirrorRunCounts(request: Request): Promise<Count[]> {
  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) return [byIp("anonymous", request)];
  return [
    { rule: "signedIn", key: `token:${await digest(authorization)}` },
    byIp("signedIn", request),
  ];
}

/** Spend every count; refused when any one is over. Missing or failing bindings admit. */
export async function admitRun(
  env: EdgeEnv,
  counts: Count[],
): Promise<RunRefusal | null> {
  let refusal: RunRefusal | null = null;
  for (const count of counts) {
    if (!count) continue;
    const { binding } = RUN_LIMITS[count.rule];
    const limiter = env[binding];
    if (!limiter) {
      logOnce("edge.run_limit.unbound", { binding });
      continue;
    }
    try {
      // The topology keeps environments that share a Cloudflare account apart.
      const { success } = await limiter.limit({
        key: `${env.EDGE_TOPOLOGY ?? "default"}:${count.key}`,
      });
      if (!success) refusal ??= { rule: count.rule };
    } catch (error) {
      console.warn("edge.run_limit.failed", { binding, error: String(error) });
    }
  }
  return refusal;
}

/**
 * The refusal in api-server's `rate_limited` envelope: the plain error on
 * HTTP, or the JSON-RPC tool error answering `rpc.id` on MCP.
 */
export function runRateLimited(
  refusal: RunRefusal,
  rpc?: { id: unknown },
): Response {
  const { limit, period } = RUN_LIMITS[refusal.rule];
  const error = {
    code: "rate_limited",
    reason: `This caller started ${limit} runs in the last minute.`,
    fix: "Wait for Retry-After, then retry the same call.",
    retryable: true,
    next: [
      { tool: "aomi_run", why: "retry the same call after Retry-After" },
      ...(refusal.rule === "anonymous"
        ? [
            {
              action: "sign_in",
              why: `signed-in callers may start ${RUN_LIMITS.signedIn.limit} runs a minute`,
            },
          ]
        : []),
    ],
  };
  const body = rpc
    ? {
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        result: {
          content: [{ type: "text", text: JSON.stringify(error, null, 2) }],
          structuredContent: error,
          isError: true,
        },
      }
    : error;
  return Response.json(body, {
    status: rpc ? 200 : 429,
    headers: { "retry-after": String(period), "cache-control": "no-store" },
  });
}

/** Test hook: forget which events were already logged. */
export function resetRunLimitLog(): void {
  logged.clear();
}
