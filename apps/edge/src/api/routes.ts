import type { EdgeEnv } from "../env";
import { config } from "../kernel/config";
import type { CorsPolicy } from "../kernel/cors";
import type { HeaderPolicy } from "../kernel/proxy";
import { target } from "../kernel/proxy";
import { isManagerPath } from "../kernel/manager";
import { rankOrigins } from "../kernel/pool";
import { rcOidcConfig } from "./rc-oidc";

/** The api surface (api.aomi.dev): which upstream a path goes to and under which CORS policy. */
export type RouteName =
  | "api"
  | "bot-mini-app"
  | "health"
  | "builds"
  | "x402-discovery"
  | "payment"
  | "agent";

export type Route = {
  name: RouteName;
  /** In failover order. */
  targets: URL[];
  headers?: HeaderPolicy;
  buildTool?: "aomi_run" | "aomi_read" | "aomi_retrieve" | "aomi_commit";
  /** Hosted-agent placement: probe the targets for this `publisher/name`. */
  agent?: string;
  /** Payment routes admit exact methods only. */
  methods?: readonly string[];
  /** The x402 discovery document, which the edge serves itself. */
  document?: "x402";
};

const API_HEADERS = [
  "Authorization",
  "Content-Type",
  "DNT",
  "User-Agent",
  "X-Requested-With",
  "If-Modified-Since",
  "Cache-Control",
  "Range",
  "X-Session-Id",
  "X-Thread-Id",
  "Aomi-Agent-Key",
];

export const CORS: Record<RouteName, CorsPolicy> = {
  api: {
    origin: "allowlist",
    methods: ["GET", "POST", "PUT", "DELETE"],
    headers: API_HEADERS,
    maxAge: 1728000,
  },
  health: {
    origin: "allowlist",
    methods: ["GET"],
    headers: [
      "Authorization",
      "Content-Type",
      "X-Session-Id",
      "X-Thread-Id",
      "Aomi-Agent-Key",
    ],
    maxAge: 1728000,
  },
  payment: {
    origin: "allowlist",
    methods: ["GET", "HEAD", "POST"],
    headers: [
      "Authorization",
      "Content-Type",
      "Idempotency-Key",
      "Payment-Signature",
      "X-Request-Id",
    ],
    expose: ["Payment-Required", "Payment-Response", "X-Request-Id"],
    maxAge: 1728000,
  },
  // The One Aomi HTTP mirror: credentials travel in Authorization (an account
  // token or a Build `cap_`), Aomi-Cap (a review cap beside an account token)
  // and x402 headers, never in cookies, so any origin may call it, including
  // the Build review page.
  builds: {
    origin: "any",
    methods: ["GET", "HEAD", "POST"],
    headers: ["Authorization", "Aomi-Cap", "Content-Type", "Idempotency-Key", "Payment-Signature", "X-Request-Id"],
    expose: ["Payment-Required", "Payment-Response", "Retry-After", "X-Request-Id"],
    maxAge: 1728000,
  },
  "x402-discovery": {
    origin: "any",
    methods: ["GET", "HEAD"],
    headers: ["Content-Type"],
    maxAge: 1728000,
  },
  // A bot's Mini App asks which wallet its Telegram user has, from its own page.
  // Telegram's signed initData in the body is the only proof; no credentials.
  "bot-mini-app": {
    origin: "echo",
    methods: ["POST"],
    headers: ["Content-Type"],
    maxAge: 1728000,
  },
  // RC test identity only: the token exchange and the Agent REST routes it authorizes.
  agent: {
    origin: "allowlist",
    methods: ["GET", "POST", "PATCH", "DELETE"],
    headers: [
      "Authorization",
      "Content-Type",
      "Accept",
      "Last-Event-ID",
      "Idempotency-Key",
      "X-Request-Id",
      "X-Aomi-Inference-Funding",
      "X-Aomi-Run-Budget-Microusd",
    ],
    expose: ["Retry-After", "X-Request-Id"],
    maxAge: 600,
  },
};

const BOT_MINI_APP_PATH = /^\/api\/bots\/telegram\/mini-app\/\d+\/wallet$/;

export const X402_DISCOVERY_PATH = "/.well-known/x402";

/**
 * The One Aomi HTTP mirror on the API Server, with the methods each path
 * admits: the public catalog and run, and the Build reads and writes. The
 * API server verifies capabilities and scoped Edge assertions.
 */
const BUILD_ID = "bld_[0-9a-f]{32}";
const MIRROR_ROUTES: readonly [RegExp, readonly string[]][] = [
  [/^\/v1\/catalog(?:\/[^/]+){0,3}$/, ["GET", "HEAD", "OPTIONS"]],
  [/^\/v1\/run$/, ["POST", "OPTIONS"]],
  [new RegExp(`^/v1/builds/${BUILD_ID}$`), ["GET", "HEAD", "OPTIONS"]],
  [new RegExp(`^/v1/builds/${BUILD_ID}/(?:retrieve|commit)$`), ["POST", "OPTIONS"]],
];

/**
 * The mirror forwards a scoped assertion for OAuth or an unchanged Build
 * capability, the caller's `Aomi-Cap` review cap and the x402
 * payment signature. Cookies and
 * router headers never reach the API Server; every response header comes
 * back, `Payment-Required` and `Payment-Response` included.
 */
const MIRROR_HEADERS: HeaderPolicy = {
  request: new Set([
    "authorization",
    "aomi-cap",
    "accept",
    "content-type",
    "content-length",
    "idempotency-key",
    "payment-signature",
    "traceparent",
    "user-agent",
    "x-request-id",
  ]),
};

/** Agent REST carries its own bearer; cookies and router headers never reach the API Server. */
const AGENT_HEADERS: HeaderPolicy = {
  request: new Set([
    "authorization",
    "accept",
    "content-type",
    "content-length",
    "last-event-id",
    "idempotency-key",
    "traceparent",
    "user-agent",
    "x-request-id",
    "x-aomi-inference-funding",
    "x-aomi-run-budget-microusd",
  ]),
};
export const AGENT_PATH = /^\/v1\/agent(?:\/(?!mcp$).*)?$/;

// The same Payment process serves public account routes and private
// accounting. Only these exact routes (and the signed Stripe webhook) are public.
const PAYMENT_ROUTES: readonly [RegExp, readonly string[]][] = [
  [/^\/v1\/payment\/webhooks\/stripe$/, ["POST"]],
  [/^\/v1\/account\/statement$/, ["GET", "HEAD", "OPTIONS"]],
  [
    /^\/v1\/(account|builder)\/credits(?:\/(methods|ledger))?$/,
    ["GET", "HEAD", "OPTIONS"],
  ],
  [/^\/v1\/(account|builder)\/credits\/funding-events$/, ["POST", "OPTIONS"]],
  [
    /^\/v1\/(account|builder)\/credits\/funding-events\/(current|[0-9a-f-]{36})$/,
    ["GET", "HEAD", "OPTIONS"],
  ],
  [
    /^\/v1\/(account|builder)\/credits\/funding-events\/[0-9a-f-]{36}\/cancel$/,
    ["POST", "OPTIONS"],
  ],
];

function one(
  name: RouteName,
  origin: string | null,
  path: string,
  search: string,
  extra: Partial<Route> = {},
): Route | null {
  return origin
    ? { name, targets: [target(origin, path, search)], ...extra }
    : null;
}

/**
 * The backend pool in rendezvous order for this request's thread. Only hosted-agent
 * API traffic is placement-constrained: /health and /metrics are per-host
 * signals, and /api/_internal/* is control-plane traffic about an agent that must
 * reach a backend even while the agent is loaded nowhere.
 */
function backend(
  name: RouteName,
  url: URL,
  env: EdgeEnv,
  routingKey: string | null,
): Route | null {
  const ranked = rankOrigins(routingKey, config(env).pool);
  if (ranked.length === 0) return null;
  const agent =
    name === "api" && !url.pathname.startsWith("/api/_internal/")
      ? url.searchParams.get("agent")
      : null;
  return {
    name,
    targets: ranked.map((origin) => target(origin, url.pathname, url.search)),
    ...(agent && /^[^/\s]+\/[^/\s]+$/.test(agent) ? { agent } : {}),
  };
}

export function resolveRoute(
  url: URL,
  env: EdgeEnv,
  routingKey: string | null = null,
): Route | null {
  const cfg = config(env);
  const { pathname, search } = url;
  const payment = PAYMENT_ROUTES.find(([path]) => path.test(pathname));
  if (payment)
    return one("payment", cfg.payment, pathname, search, {
      methods: payment[1],
    });
  // Agent REST is public only where the RC identity path exists to authorize it.
  if (cfg.apiServer && AGENT_PATH.test(pathname) && rcOidcConfig(env))
    return one("agent", cfg.apiServer, pathname, search, {
      headers: AGENT_HEADERS,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    });
  if (cfg.apiServer) {
    // Served by the edge itself (`./x402`); nothing goes upstream.
    if (pathname === X402_DISCOVERY_PATH)
      return {
        name: "x402-discovery",
        targets: [],
        document: "x402",
        methods: ["GET", "HEAD", "OPTIONS"],
      };
    const mirror = MIRROR_ROUTES.find(([path]) => path.test(pathname));
    if (mirror)
      return one("builds", cfg.apiServer, pathname, search, {
        headers: MIRROR_HEADERS,
        buildTool: pathname === "/v1/run" ? "aomi_run"
          : !pathname.startsWith("/v1/builds/") ? undefined
          : pathname.endsWith("/retrieve") ? "aomi_retrieve"
          : pathname.endsWith("/commit") ? "aomi_commit" : "aomi_read",
        methods: mirror[1],
      });
  }
  if (BOT_MINI_APP_PATH.test(pathname))
    return backend("bot-mini-app", url, env, routingKey);
  if (pathname.startsWith("/api/")) {
    // Manager cutover switch: MANAGER_ORIGIN moves the control-plane routes off
    // the backend pool. The manager is stateless, so one origin is enough.
    if (cfg.manager && isManagerPath(pathname))
      return one("api", cfg.manager, pathname, search);
    return backend("api", url, env, routingKey);
  }
  if (pathname === "/health" || pathname === "/metrics")
    return backend("health", url, env, routingKey);
  return null;
}
