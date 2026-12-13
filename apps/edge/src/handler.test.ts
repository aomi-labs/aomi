// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "./env";
import { handleRequest } from "./handler";
import { isAllowedCorsOrigin } from "./kernel/cors";
import { config, portalHostRedirects } from "./kernel/config";
import { rankOrigins, resolvePool, routingKeyFor } from "./kernel/pool";
import { resolveRoute } from "./api/routes";
import { PLACEMENT_TTL_MS, resetPlacementCache } from "./api/surface";
import type { FetchLike } from "./kernel/proxy";
import { wellKnownX402 } from "./api/x402";

const env: EdgeEnv = {
  BACKEND_ORIGINS: "https://backend-staging-tunnel.aomi.dev",
  API_SERVER_ORIGIN: "https://agent-staging-2.aomi.dev",
  PAYMENT_ORIGIN: "https://payment-staging.aomi.dev",
  CORS_ALLOWED_HOST_PATTERNS:
    "*.aomi.dev,*.staging.aomi.dev,api-staging.aomi.dev,staging.aomi.chat,*.vercel.app,dev.wcm.inc",
};

const productionEnv: EdgeEnv = {
  BACKEND_ORIGINS: "https://backend-tunnel.aomi.dev",
  API_SERVER_ORIGIN: "https://agent-2.aomi.dev",
  CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev,api.aomi.dev,*.vercel.app",
};

const unexpected: FetchLike = async () => new Response("unexpected");
const never: FetchLike = () => {
  throw new Error("must not forward");
};

describe("route resolution", () => {
  it("redirects an exact legacy portal host before pages, auth or API dispatch", async () => {
    const response = await handleRequest(
      new Request(
        "https://legacy-portal.aomi.dev/api/auth/oauth2/authorize?client_id=one&state=two",
        {
          method: "POST",
        },
      ),
      {
        ...env,
        PORTAL_HOSTS: "portal.aomi.chat",
        PORTAL_HOST_REDIRECTS:
          "legacy-portal.aomi.dev=https://portal.aomi.chat",
      },
      never,
    );
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://portal.aomi.chat/api/auth/oauth2/authorize?client_id=one&state=two",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("strict-transport-security")).not.toBeNull();
  });

  it("rejects unsafe or cross-host portal redirects", () => {
    const canonical = new Set(["portal.aomi.chat"]);
    expect([
      ...portalHostRedirects(
        "legacy-portal.aomi.dev=https://portal.aomi.chat",
        canonical,
      ),
    ]).toEqual([["legacy-portal.aomi.dev", "https://portal.aomi.chat"]]);
    for (const value of [
      "legacy-portal.aomi.dev=http://portal.aomi.chat",
      "legacy-portal.aomi.dev=https://evil.example",
      "legacy-portal.aomi.dev=https://portal.aomi.chat/path",
      "portal.aomi.chat=https://portal.aomi.chat",
      "legacy-portal.aomi.dev=https://portal.aomi.chat?query=1",
      "legacy-portal.aomi.dev=https://portal.aomi.chat,legacy-portal.aomi.dev=https://portal.aomi.chat",
    ])
      expect(() => portalHostRedirects(value, canonical)).toThrow();
  });

  it("does not redirect the canonical portal host", async () => {
    const response = await handleRequest(
      new Request("https://portal.aomi.chat/"),
      {
        ...env,
        PORTAL_HOSTS: "portal.aomi.chat",
        PORTAL_UPSTREAM_ORIGIN: "https://portal-pages.example",
        PORTAL_HOST_REDIRECTS:
          "legacy-portal.aomi.dev=https://portal.aomi.chat",
      },
      async () => new Response("canonical", { status: 200 }),
    );
    expect(response.status).toBe(200);
  });

  it("keeps /api paths intact for backend", () => {
    const route = resolveRoute(
      new URL("https://api-staging.aomi.dev/api/chat"),
      env,
    );
    expect(route?.targets[0].toString()).toBe(
      "https://backend-staging-tunnel.aomi.dev/api/chat",
    );
    expect(route?.name).toBe("api");
  });

  it("exposes only the admitted API Server routes", () => {
    const route = resolveRoute(
      new URL("https://api-staging.aomi.dev/v1/run?trace=one"),
      env,
    );
    expect(route?.targets[0].toString()).toBe(
      "https://agent-staging-2.aomi.dev/v1/run?trace=one",
    );
    expect(route?.name).toBe("builds");
    expect(route?.targets.slice(1)).toEqual([]);
    for (const path of ["/v1/task/build", "/v1/task/openapi.json", "/openapi.json", "/.well-known/agent.json", "/v1/runs"])
      expect(resolveRoute(new URL(`https://api-staging.aomi.dev${path}`), env), path).toBeNull();
    expect(
      resolveRoute(
        new URL("https://api.aomi.dev/v1/catalog?q=swap"),
        productionEnv,
      )?.targets[0].toString(),
    ).toBe("https://agent-2.aomi.dev/v1/catalog?q=swap");
    expect(
      resolveRoute(new URL("https://api.aomi.dev/v1/run"), {
        ...productionEnv,
        API_SERVER_ORIGIN: "",
      }),
    ).toBeNull();
    expect(
      resolveRoute(
        new URL("https://api.aomi.dev/.well-known/jwks.json"),
        productionEnv,
      ),
    ).toBeNull();
    expect(
      resolveRoute(
        new URL("https://api.aomi.dev/.well-known/other.json"),
        productionEnv,
      ),
    ).toBeNull();
  });

  it("forwards /metrics to backend", () => {
    const route = resolveRoute(
      new URL("https://api-staging.aomi.dev/metrics"),
      env,
    );
    expect(route?.targets[0].toString()).toBe(
      "https://backend-staging-tunnel.aomi.dev/metrics",
    );
    expect(route?.name).toBe("health");
  });

  it("forwards registered Telegram webhooks through the backend api route", () => {
    const route = resolveRoute(
      new URL("https://api.aomi.dev/api/bots/telegram/secret-123?update_id=1"),
      productionEnv,
    );
    expect(route?.targets[0].toString()).toBe(
      "https://backend-tunnel.aomi.dev/api/bots/telegram/secret-123?update_id=1",
    );
    expect(route?.name).toBe("api");
  });

  it("admits exactly the One Aomi HTTP mirror, with each path's methods", () => {
    const mirrorEnv = { API_SERVER_ORIGIN: "https://api-server.example" };
    const id = "bld_00000000000000000000000000000001";
    const methods = (path: string) =>
      resolveRoute(new URL(`https://api.example${path}`), mirrorEnv)?.methods;
    expect(methods("/v1/catalog")).toEqual(["GET", "HEAD", "OPTIONS"]);
    for (const path of [
      "/v1/catalog/dsl",
      "/v1/catalog/swap_prepare",
      "/v1/catalog/aomi/swap/swap_prepare",
    ]) {
      expect(methods(path)).toEqual(["GET", "HEAD", "OPTIONS"]);
    }
    expect(methods("/v1/catalog/aomi/jupiter")).toEqual(["GET", "HEAD", "OPTIONS"]);
    expect(methods("/v1/run")).toEqual(["POST", "OPTIONS"]);
    expect(methods(`/v1/builds/${id}`)).toEqual(["GET", "HEAD", "OPTIONS"]);
    expect(methods(`/v1/builds/${id}/retrieve`)).toEqual(["POST", "OPTIONS"]);
    expect(methods(`/v1/builds/${id}/commit`)).toEqual(["POST", "OPTIONS"]);
    for (const path of [
      "/v1/catalog/aomi/jupiter/swap/extra",
      "/v1/builds/not-a-build",
      "/v1/builds/bld_ABC",
      `/v1/builds/${id}/execute`,
      "/v1/builds",
    ])
      expect(methods(path), path).toBeUndefined();
  });
});

describe("CORS", () => {
  it("accepts exact and wildcard hosts", () => {
    const cases: Array<[string, boolean]> = [
      ["https://api-staging.aomi.dev", true],
      ["https://app.aomi.dev", true],
      ["https://app.staging.aomi.dev", true],
      ["https://staging.aomi.chat", true],
      ["https://preview-project.vercel.app", true],
      // Exact host, not a wildcard: `*.wcm.inc` would also admit their
      // MegaETH deployment, which runs the same ABI on a different chain.
      ["https://dev.wcm.inc", true],
      ["https://staging.wcm.inc", false],
      ["https://dev.wcm.inc.evil.com", false],
      ["https://evil.example.com", false],
    ];
    for (const [origin, allowed] of cases) {
      expect(isAllowedCorsOrigin(origin, config(env)), origin).toBe(allowed);
    }
  });

  it("answers OPTIONS preflight without hitting origin", async () => {
    let fetchCalls = 0;
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/api/chat", {
        method: "OPTIONS",
        headers: {
          Origin: "https://app.staging.aomi.dev",
          "Access-Control-Request-Method": "POST",
        },
      }),
      env,
      async () => {
        fetchCalls += 1;
        return new Response("unexpected");
      },
    );
    expect(fetchCalls).toBe(0);
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://app.staging.aomi.dev",
    );
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe(
      "true",
    );
  });

  it("lets any site preflight the HTTP mirror with Authorization and the payment signature, without credentials", async () => {
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/v1/builds/bld_00000000000000000000000000000001/retrieve", {
        method: "OPTIONS",
        headers: {
          Origin: "https://anyone.example",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,aomi-cap,content-type,payment-signature",
        },
      }),
      env,
      unexpected,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(response.headers.get("Access-Control-Allow-Headers")).toMatch(/Authorization/);
    expect(response.headers.get("Access-Control-Allow-Headers")).toMatch(/Payment-Signature/);
    expect(response.headers.get("Access-Control-Allow-Headers")).toMatch(/Aomi-Cap/);
  });

  it("a bot's Mini App can ask for its user's wallet from any site, without credentials", async () => {
    let forwarded: string | null = null;
    const response = await handleRequest(
      new Request(
        "https://api.aomi.dev/api/bots/telegram/mini-app/7202441045/wallet",
        {
          method: "POST",
          headers: {
            Origin: "https://mini.partner.example",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ init_data: "auth_date=1&hash=00" }),
        },
      ),
      productionEnv,
      async (request) => {
        forwarded = request.url;
        return new Response(JSON.stringify({ wallet: null }), { status: 200 });
      },
    );
    expect(new URL(forwarded ?? "").pathname).toBe(
      "/api/bots/telegram/mini-app/7202441045/wallet",
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://mini.partner.example",
    );
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    // Every other bot route keeps the allowlist.
    const webhook = await handleRequest(
      new Request("https://api.aomi.dev/api/bots/telegram/secret/wallet", {
        method: "POST",
        headers: {
          Origin: "https://mini.partner.example",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      productionEnv,
      async () => new Response("{}", { status: 200 }),
    );
    expect(webhook.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("proxying", () => {
  it("proxies matched routes and decorates the response", async () => {
    let upstream: Request | null = null;
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/health", {
        headers: {
          Origin: "https://app.staging.aomi.dev",
          "CF-Connecting-IP": "203.0.113.10",
        },
      }),
      env,
      async (request) => {
        upstream = request;
        return new Response("ok", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      },
    );
    const forwarded = upstream as Request | null;
    expect(forwarded?.url).toBe(
      "https://backend-staging-tunnel.aomi.dev/health",
    );
    expect(forwarded?.headers.get("X-Real-IP")).toBe("203.0.113.10");
    expect(forwarded?.headers.get("X-Forwarded-For")).toBe("203.0.113.10");
    expect(forwarded?.headers.get("X-Forwarded-Proto")).toBe("https");
    expect(response.status).toBe(200);
    expect(response.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000",
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://app.staging.aomi.dev",
    );
  });

  it("proxies /metrics with the caller's authorization header", async () => {
    let authorization: string | null = null;
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/metrics", {
        headers: {
          Authorization: "Bearer test-token",
          Origin: "https://app.staging.aomi.dev",
        },
      }),
      env,
      async (request) => {
        authorization = request.headers.get("Authorization");
        return new Response("metrics", { status: 200 });
      },
    );
    expect(authorization).toBe("Bearer test-token");
    expect(response.status).toBe(200);
  });

  it("returns 404 without hitting origin for removed, legacy and unmatched paths", async () => {
    for (const [url, routeEnv] of [
      ["https://api-staging.aomi.dev/mcp/sse/connect", env],
      ["https://api-staging.aomi.dev/anvil/", env],
      ["https://api.aomi.dev/bot", productionEnv],
      ["https://api.aomi.dev/bot?update_id=1", productionEnv],
      ["https://api-staging.aomi.dev/nope", env],
    ] as const) {
      let fetchCalls = 0;
      const response = await handleRequest(
        new Request(url),
        routeEnv,
        async () => {
          fetchCalls += 1;
          return new Response("unexpected");
        },
      );
      expect(response.status, url).toBe(404);
      expect(fetchCalls, url).toBe(0);
    }
  });
});

const ORIGINS = [
  "https://backend-1.aomi.dev",
  "https://backend-2.aomi.dev",
  "https://backend-3.aomi.dev",
];
const multiEnv: EdgeEnv = {
  BACKEND_ORIGINS: `${ORIGINS[0]}, ${ORIGINS[1]},${ORIGINS[2]}`,
  CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev",
};

describe("multi-origin load balancing", () => {
  beforeEach(() => {
    resetPlacementCache();
  });

  it("parses BACKEND_ORIGINS and has no single-origin fallback", () => {
    expect(resolvePool(multiEnv)).toEqual(ORIGINS);
    expect(resolvePool(env)).toEqual([
      "https://backend-staging-tunnel.aomi.dev",
    ]);
    expect(resolvePool({})).toEqual([]);
  });

  it("only routes a hosted agent to origins whose availability probe succeeds", async () => {
    const origins: string[] = [];
    const probes: string[] = [];
    const staticHome = rankOrigins("42", ORIGINS)[0];
    const onlyAvailableHere = ORIGINS.find((origin) => origin !== staticHome);
    const response = await handleRequest(
      new Request("https://api.aomi.dev/api/thread/state?agent=acme%2Ftrader", {
        headers: { "X-Thread-Id": "agent-thread" },
      }),
      multiEnv,
      async (request) => {
        const target = new URL(request.url);
        if (target.pathname === "/availability") {
          expect(target.searchParams.get("agent")).toBe("acme/trader");
          probes.push(target.origin);
          return new Response("OK", {
            status: target.origin === onlyAvailableHere ? 200 : 404,
          });
        }
        origins.push(target.origin);
        return new Response("ok");
      },
    );
    expect(response.status).toBe(200);
    expect(onlyAvailableHere).not.toBe(staticHome);
    expect([...probes].sort()).toEqual([...ORIGINS].sort());
    expect(origins).toEqual([onlyAvailableHere]);
  });

  it("caches hosted-agent availability within TTL and preserves cache on ordinary application-level 404s", async () => {
    vi.useFakeTimers();
    try {
      let probes = 0;
      let upstreamResponse: () => Response = () => new Response("ok", { status: 200 });
      const send = (path = "/api/thread/state?agent=acme%2Ftrader") =>
        handleRequest(
          new Request(`https://api.aomi.dev${path}`),
          multiEnv,
          async (request) => {
            const target = new URL(request.url);
            if (target.pathname === "/availability") {
              probes += 1;
              return new Response("OK", {
                status: target.origin === ORIGINS[1] ? 200 : 404,
              });
            }
            return upstreamResponse();
          },
        );
      expect((await send()).status).toBe(200);
      expect(probes).toBe(ORIGINS.length);

      // Second request within TTL reuses cached placement without probing.
      expect((await send()).status).toBe(200);
      expect(probes).toBe(ORIGINS.length);

      // Ordinary application-level 404s (JSON or plain text) must NOT invalidate placement.
      upstreamResponse = () =>
        Response.json({ error: { code: "session_not_found" } }, { status: 404 });
      expect((await send("/api/sessions/missing?agent=acme%2Ftrader")).status).toBe(404);
      upstreamResponse = () => new Response("Not found", { status: 404 });
      expect((await send("/api/sessions/missing?agent=acme%2Ftrader")).status).toBe(404);
      upstreamResponse = () => new Response("ok", { status: 200 });
      expect((await send()).status).toBe(200);
      expect(probes).toBe(ORIGINS.length);

      // Advancing past TTL forces a fresh probe.
      await vi.advanceTimersByTimeAsync(PLACEMENT_TTL_MS + 1);
      expect((await send()).status).toBe(200);
      expect(probes).toBe(ORIGINS.length * 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("recovers safe reads transparently when a hosted agent migrates while placement is cached", async () => {
    for (const staleFailure of [
      () => Response.json({ error: { code: "agent_loading" } }, { status: 503 }),
      () => Response.json({ error: { code: "agent_not_found" } }, { status: 404 }),
      () => {
        throw new Error("connection reset");
      },
    ]) {
      resetPlacementCache();
      let activeOrigin = ORIGINS[0];
      let probes = 0;
      const appHits: string[] = [];

      const fetchImpl = async (request: Request): Promise<Response> => {
        const target = new URL(request.url);
        if (target.pathname === "/availability") {
          probes += 1;
          return new Response("OK", {
            status: target.origin === activeOrigin ? 200 : 404,
          });
        }
        appHits.push(target.origin);
        if (target.origin !== activeOrigin) return staleFailure();
        return new Response(`served-by-${target.origin}`, { status: 200 });
      };

      // Initial GET caches placement on Backend A (ORIGINS[0]).
      const first = await handleRequest(
        new Request("https://api.aomi.dev/api/thread/state?agent=acme%2Ftrader"),
        multiEnv,
        fetchImpl,
      );
      expect(first.status).toBe(200);
      expect(await first.text()).toBe(`served-by-${ORIGINS[0]}`);
      expect(probes).toBe(ORIGINS.length);

      // Agent migrates from Backend A to Backend B (ORIGINS[1]) while cached.
      activeOrigin = ORIGINS[1];

      // Safe GET hits stale Backend A, invalidates cache, re-probes, and succeeds on Backend B.
      const second = await handleRequest(
        new Request("https://api.aomi.dev/api/thread/state?agent=acme%2Ftrader"),
        multiEnv,
        fetchImpl,
      );
      expect(second.status).toBe(200);
      expect(await second.text()).toBe(`served-by-${ORIGINS[1]}`);
      expect(probes).toBe(ORIGINS.length * 2);
      expect(appHits).toEqual([ORIGINS[0], ORIGINS[0], ORIGINS[1]]);
    }
  });

  it("never automatically replays a write on stale placement failure, but invalidates cache for the next request", async () => {
    for (const staleFailure of [
      () => ({ status: 503, response: () => new Response("unavailable", { status: 503 }) }),
      () => ({
        status: 502,
        response: () => {
          throw new Error("socket hang up");
        },
      }),
    ]) {
      resetPlacementCache();
      let activeOrigin = ORIGINS[0];
      let probes = 0;
      const postHits: string[] = [];

      const fetchImpl = async (request: Request): Promise<Response> => {
        const target = new URL(request.url);
        if (target.pathname === "/availability") {
          probes += 1;
          return new Response("OK", {
            status: target.origin === activeOrigin ? 200 : 404,
          });
        }
        if (request.method === "POST") postHits.push(target.origin);
        if (target.origin !== activeOrigin) return staleFailure().response();
        return new Response(`ok-${target.origin}`, { status: 200 });
      };

      // Warm cache with Backend A (ORIGINS[0]).
      const warm = await handleRequest(
        new Request("https://api.aomi.dev/api/thread/state?agent=acme%2Ftrader"),
        multiEnv,
        fetchImpl,
      );
      expect(warm.status).toBe(200);
      expect(probes).toBe(ORIGINS.length);

      // Agent migrates from Backend A to Backend B (ORIGINS[1]).
      activeOrigin = ORIGINS[1];

      // POST hits stale Backend A and fails; it must NOT replay to Backend B.
      const failedWrite = await handleRequest(
        new Request("https://api.aomi.dev/api/thread/chat?agent=acme%2Ftrader", {
          method: "POST",
          body: '{"msg":"hi"}',
        }),
        multiEnv,
        fetchImpl,
      );
      expect(failedWrite.status).toBe(staleFailure().status);
      expect(postHits).toEqual([ORIGINS[0]]);
      expect(probes).toBe(ORIGINS.length);

      // The next POST sees the invalidated cache, re-probes, and lands on Backend B.
      const nextWrite = await handleRequest(
        new Request("https://api.aomi.dev/api/thread/chat?agent=acme%2Ftrader", {
          method: "POST",
          body: '{"msg":"hi"}',
        }),
        multiEnv,
        fetchImpl,
      );
      expect(nextWrite.status).toBe(200);
      expect(await nextWrite.text()).toBe(`ok-${ORIGINS[1]}`);
      expect(probes).toBe(ORIGINS.length * 2);
      expect(postHits).toEqual([ORIGINS[0], ORIGINS[1]]);
    }
  });

  it("abandons a hung availability probe and serves from a healthy origin", async () => {
    vi.useFakeTimers();
    try {
      const forwarded: string[] = [];
      let aborted = false;
      const pending = handleRequest(
        new Request(
          "https://api.aomi.dev/api/thread/state?agent=acme%2Ftrader",
        ),
        multiEnv,
        async (request) => {
          const url = new URL(request.url);
          if (url.pathname === "/availability") {
            if (url.origin === ORIGINS[0])
              return new Promise<Response>((_resolve, reject) => {
                request.signal.addEventListener(
                  "abort",
                  () => {
                    aborted = true;
                    reject(new Error("probe aborted"));
                  },
                  { once: true },
                );
              });
            return new Response(null, {
              status: url.origin === ORIGINS[1] ? 200 : 404,
            });
          }
          forwarded.push(url.origin);
          return new Response("healthy");
        },
      );
      await vi.advanceTimersByTimeAsync(1_499);
      expect(forwarded).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect((await pending).status).toBe(200);
      expect(aborted).toBe(true);
      expect(forwarded).toEqual([ORIGINS[1]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits for a cold hosted agent to materialize", async () => {
    const waits: number[] = [];
    const origins: string[] = [];
    let probes = 0;
    const response = await handleRequest(
      new Request("https://api.aomi.dev/api/thread/chat?agent=acme%2Ftrader", {
        method: "POST",
        body: "{}",
      }),
      multiEnv,
      async (request) => {
        const target = new URL(request.url);
        if (target.pathname === "/availability") {
          probes += 1;
          return new Response("OK", {
            status: probes > ORIGINS.length ? 200 : 404,
          });
        }
        origins.push(target.origin);
        return new Response("ok");
      },
      async (delayMs) => {
        waits.push(delayMs);
      },
    );
    expect(response.status).toBe(200);
    expect(probes).toBe(ORIGINS.length * 2);
    expect(waits).toEqual([1_000]);
    expect(origins.length).toBe(1);
  });

  it("returns 503 instead of sending a hosted agent to an unavailable origin", async () => {
    const waits: number[] = [];
    let appRequests = 0;
    const response = await handleRequest(
      new Request("https://api.aomi.dev/api/thread/chat?agent=acme%2Ftrader", {
        method: "POST",
        body: "{}",
      }),
      multiEnv,
      async (request) => {
        if (new URL(request.url).pathname === "/availability") {
          return new Response("missing", { status: 404 });
        }
        appRequests += 1;
        return new Response("unexpected");
      },
      async (delayMs) => {
        waits.push(delayMs);
      },
    );
    expect(response.status).toBe(503);
    expect(appRequests).toBe(0);
    // Ten probes a second apart, then the edge gives up.
    expect(waits).toEqual(Array(9).fill(1_000));
  });

  it("keeps the availability probe origin-direct and unrouted at the edge", async () => {
    const response = await handleRequest(
      new Request("https://api.aomi.dev/availability?agent=acme%2Ftrader"),
      multiEnv,
      unexpected,
    );
    expect(response.status).toBe(404);
  });

  it("never availability-constrains /health or /api/_internal reads", async () => {
    for (const path of [
      "/health?agent=acme%2Ftrader",
      "/api/_internal/secrets?agent=acme%2Ftrader",
    ]) {
      const paths: string[] = [];
      const response = await handleRequest(
        new Request(`https://api.aomi.dev${path}`, {
          headers: { Authorization: "Bearer service-token" },
        }),
        multiEnv,
        async (request) => {
          const pathname = new URL(request.url).pathname;
          paths.push(pathname);
          if (pathname === "/availability")
            return new Response("missing", { status: 404 });
          return new Response("{}", { status: 200 });
        },
      );
      expect(response.status, path).toBe(200);
      expect(paths, path).toEqual([
        new URL(`https://api.aomi.dev${path}`).pathname,
      ]);
    }
  });

  it("rankOrigins is deterministic and uses every origin across keys", () => {
    const first = rankOrigins("session-abc", ORIGINS);
    expect(rankOrigins("session-abc", ORIGINS)).toEqual(first);
    expect([...first].sort()).toEqual([...ORIGINS].sort());
    const primaries = new Set<string>();
    for (let i = 0; i < 60; i += 1)
      primaries.add(rankOrigins(`session-${i}`, ORIGINS)[0]);
    expect(primaries.size).toBe(ORIGINS.length);
    expect(rankOrigins(null, ORIGINS)).toEqual(ORIGINS);
  });

  it("routingKeyFor prefers a thread path id, then headers, then client IP", () => {
    for (const path of [
      "/api/threads/target-thread",
      "/api/sessions/target-thread",
      "/v1/agent/chat/target-thread",
      "/v1/agent/chat/target-thread/interrupt",
    ]) {
      const url = new URL(`https://api.aomi.dev${path}`);
      const request = new Request(url, {
        method: "DELETE",
        headers: { "X-Session-Id": "caller-thread" },
      });
      expect(routingKeyFor(request, url)).toBe("target-thread");
    }
    const url = new URL("https://api.aomi.dev/api/chat");
    expect(
      routingKeyFor(
        new Request(url, {
          headers: { "X-Thread-Id": "t-1", "X-Session-Id": "s-1" },
        }),
        url,
      ),
    ).toBe("t-1");
    expect(
      routingKeyFor(
        new Request(url, {
          headers: {
            "X-Session-Id": "s-1",
            "CF-Connecting-IP": "203.0.113.10",
          },
        }),
        url,
      ),
    ).toBe("s-1");
    expect(
      routingKeyFor(
        new Request(url, { headers: { "CF-Connecting-IP": "203.0.113.10" } }),
        url,
      ),
    ).toBe("203.0.113.10");
    expect(routingKeyFor(new Request(url), url)).toBeNull();
    const webhook = new URL("https://api.aomi.dev/api/bots/telegram/a-secret");
    expect(
      routingKeyFor(
        new Request(webhook, {
          headers: { "CF-Connecting-IP": "203.0.113.10" },
        }),
        webhook,
      ),
    ).toBe("a-secret");
  });

  it("pins a session to its rendezvous owner and fails over only idempotent requests", async () => {
    const ranked = rankOrigins("session-abc", ORIGINS);
    const hosts: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const response = await handleRequest(
        new Request("https://api.aomi.dev/api/state", {
          headers: { "X-Session-Id": "session-abc" },
        }),
        multiEnv,
        async (request) => {
          hosts.push(new URL(request.url).origin);
          return new Response("ok");
        },
      );
      expect(response.status).toBe(200);
    }
    expect(hosts).toEqual([ranked[0], ranked[0]]);

    for (const ownerResponse of [
      () => {
        throw new Error("tunnel down");
      },
      () => new Response("bad gateway", { status: 502 }),
    ]) {
      const attempts: string[] = [];
      const response = await handleRequest(
        new Request("https://api.aomi.dev/api/state", {
          headers: { "X-Session-Id": "session-abc" },
        }),
        multiEnv,
        async (request) => {
          const origin = new URL(request.url).origin;
          attempts.push(origin);
          return origin === ranked[0] ? ownerResponse() : new Response("ok");
        },
      );
      expect(response.status).toBe(200);
      expect(attempts).toEqual([ranked[0], ranked[1]]);
    }

    const postAttempts: string[] = [];
    const ambiguous = await handleRequest(
      new Request("https://api.aomi.dev/api/chat", {
        method: "POST",
        headers: { "X-Session-Id": "session-abc" },
        body: JSON.stringify({ message: "hello" }),
      }),
      multiEnv,
      async (request) => {
        postAttempts.push(new URL(request.url).origin);
        throw new Error("ambiguous origin failure");
      },
    );
    expect(ambiguous.status).toBe(502);
    expect(await ambiguous.json()).toEqual({ error: "upstream_unavailable" });
    expect(postAttempts).toEqual([ranked[0]]);

    const tunnelDown = await handleRequest(
      new Request("https://api.aomi.dev/api/chat", {
        method: "POST",
        headers: { "X-Session-Id": "session-abc" },
        body: "{}",
      }),
      multiEnv,
      async () => new Response("bad gateway", { status: 502 }),
    );
    expect(tunnelDown.status).toBe(502);

    const serverError = await handleRequest(
      new Request("https://api.aomi.dev/api/state", {
        headers: { "X-Session-Id": "session-abc" },
      }),
      multiEnv,
      async () => new Response("boom", { status: 500 }),
    );
    expect(serverError.status).toBe(500);
  });
});

describe("manager cutover routing", () => {
  const managerEnv: EdgeEnv = {
    ...env,
    MANAGER_ORIGIN: "https://manager-staging-tunnel.aomi.dev",
  };

  it("is inert while MANAGER_ORIGIN is unset", () => {
    const route = resolveRoute(
      new URL("https://api-staging.aomi.dev/api/platforms/community/deploy"),
      env,
    );
    expect(route?.targets[0].toString()).toBe(
      "https://backend-staging-tunnel.aomi.dev/api/platforms/community/deploy",
    );
  });

  it("moves manager-owned routes to MANAGER_ORIGIN when set", () => {
    for (const path of [
      "/api/platforms",
      "/api/platforms/community/activate",
      "/api/packages/demo/releases",
      "/api/agents/demo/releases",
      "/api/integrations/github-app/webhook",
      "/api/integrations/github-app/oauth/claim",
      "/api/integrations/github-app/builder/agents/77/tools/swap_quote/trace",
      "/api/integrations/github-app/user/channels/channel-42/command-secret",
      "/api/integrations/github-app/user/model-keys/42/grants",
      "/api/manager/openapi.json",
      "/api/account/channels/channel-42",
      "/api/integrations/github-app/builder/agents/42/agent-key",
    ]) {
      const route = resolveRoute(
        new URL(`https://api-staging.aomi.dev${path}`),
        managerEnv,
      );
      expect(route?.targets[0].toString(), path).toBe(
        `https://manager-staging-tunnel.aomi.dev${path}`,
      );
      expect(route?.name).toBe("api");
      expect(route?.targets.slice(1)).toEqual([]);
    }
  });

  it("keeps non-manager routes on the backend", () => {
    for (const path of [
      "/api/not-manager/42/detail",
      "/api/platforms/community/deploy",
      "/api/platforms/community/unknown",
      "/api/account",
      "/api/account/grants",
      "/api/account/packages",
      "/api/account/channels/channel_1/extra",
      "/api/account/providers/para/agent-wallet",
    ]) {
      const route = resolveRoute(
        new URL(`https://api-staging.aomi.dev${path}`),
        managerEnv,
      );
      expect(route?.targets[0].toString(), path).toBe(
        `https://backend-staging-tunnel.aomi.dev${path}`,
      );
    }
  });
});

describe("x402 discovery", () => {
  it("lists the Build retrieve route as the one paid resource, with read-only public CORS", async () => {
    for (const method of ["GET", "HEAD"]) {
      const response = await handleRequest(
        new Request("https://api-staging.aomi.dev/.well-known/x402", {
          method,
          headers: { Origin: "https://x402scan.example" },
        }),
        env,
        never,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      if (method === "HEAD") {
        expect(await response.text()).toBe("");
        continue;
      }
      const body = await response.json();
      expect(body).toEqual(wellKnownX402("https://api-staging.aomi.dev"));
      expect(Object.keys(body.paths)).toEqual(["/v1/builds/{id}/retrieve"]);
      expect(body).toMatchObject({
        x402Version: 2,
        paths: {
          "/v1/builds/{id}/retrieve": {
            methods: ["POST"],
            resource: "https://api-staging.aomi.dev/v1/builds/{id}/retrieve",
            payment: { paymentProtocol: "x402 v2", asset: "USDC", pricing: "outcome" },
          },
        },
        docs: "https://aomi.dev/skill.md",
      });
    }
    const post = await handleRequest(
      new Request("https://api-staging.aomi.dev/.well-known/x402", { method: "POST" }),
      env,
      never,
    );
    expect(post.status).toBe(405);
  });
});

describe("One Aomi HTTP mirror", () => {
  const build = "https://api-staging.aomi.dev/v1/builds/bld_00000000000000000000000000000001";

  it("passes a cap bearer and the payment signature through untouched, and never cookies or router headers", async () => {
    const log: Request[] = [];
    const response = await handleRequest(
      new Request(`${build}/retrieve`, {
        method: "POST",
        headers: {
          Authorization: "Bearer cap_not-a-jwt.at-all",
          Cookie: "session=abc",
          "X-Venue-Trace": "t",
          "Content-Type": "application/json",
          "Payment-Signature": "proof",
          "CF-Connecting-IP": "203.0.113.10",
        },
        body: JSON.stringify({ digest: "d".repeat(64) }),
      }),
      env,
      async (request) => {
        log.push(request);
        return Response.json({ txs: [], receipt: {} }, { headers: { "Payment-Response": "receipt" } });
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Payment-Response")).toBe("receipt");
    const [upstream] = log;
    expect(upstream.url).toBe("https://agent-staging-2.aomi.dev/v1/builds/bld_00000000000000000000000000000001/retrieve");
    expect(upstream.headers.get("authorization")).toBe("Bearer cap_not-a-jwt.at-all");
    expect(upstream.headers.get("payment-signature")).toBe("proof");
    expect(upstream.headers.get("cookie")).toBeNull();
    expect(upstream.headers.get("x-venue-trace")).toBeNull();
    expect(upstream.headers.get("x-real-ip")).toBe("203.0.113.10");
  });

  it("forwards a review cap only with the Build it names, beside the account token", async () => {
    const log: Request[] = [];
    for (const path of ["", "/commit"])
      await handleRequest(
        new Request(`${build}${path}`, {
          method: path ? "POST" : "GET",
          headers: { Authorization: "Bearer account-token", "Aomi-Cap": "rcap_one" },
          ...(path ? { body: "{}" } : {}),
        }),
        env,
        async (request) => {
          log.push(request);
          return Response.json({});
        },
      );
    expect(log.map((request) => new URL(request.url).pathname)).toEqual([
      "/v1/builds/bld_00000000000000000000000000000001",
      "/v1/builds/bld_00000000000000000000000000000001/commit",
    ]);
    for (const upstream of log) {
      expect(upstream.headers.get("aomi-cap")).toBe("rcap_one");
      expect(upstream.headers.get("authorization")).toBe("Bearer account-token");
    }
    // Another path never carries it: it is no Build route.
    expect(
      (
        await handleRequest(
          new Request("https://api-staging.aomi.dev/v1/builds", {
            headers: { "Aomi-Cap": "rcap_one" },
          }),
          env,
          never,
        )
      ).status,
    ).toBe(404);
  });

  it("hands back the 402 challenge and the receipt to any browser origin", async () => {
    for (const status of [402, 200]) {
      const response = await handleRequest(
        new Request(`${build}/retrieve`, {
          method: "POST",
          headers: { Origin: "https://aomi.dev", "Content-Type": "application/json" },
          body: "{}",
        }),
        env,
        async () =>
          new Response("{}", {
            status,
            headers: { "Payment-Required": "challenge", "Payment-Response": "receipt" },
          }),
      );
      expect(response.status).toBe(status);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(response.headers.get("Access-Control-Expose-Headers")).toMatch(/Payment-Required/);
      expect(response.headers.get("Access-Control-Expose-Headers")).toMatch(/Payment-Response/);
      expect(response.headers.get("Payment-Required")).toBe("challenge");
      expect(response.headers.get("Payment-Response")).toBe("receipt");
    }
  });

  it("rejects a method a path does not admit before forwarding", async () => {
    for (const [url, method] of [
      [build, "POST"],
      [`${build}/commit`, "GET"],
      ["https://api-staging.aomi.dev/v1/run", "GET"],
      ["https://api-staging.aomi.dev/v1/catalog", "POST"],
    ] as const) {
      const response = await handleRequest(new Request(url, { method }), env, never);
      expect(response.status, `${method} ${url}`).toBe(405);
    }
  });
});

describe("payment edge", () => {
  const paymentEnv: EdgeEnv = {
    ...env,
    PAYMENT_ORIGIN: "https://payment.example",
  };

  it("preserves challenge, signature, idempotency and body", async () => {
    let calls = 0;
    const body = JSON.stringify({ amount_microusd: 1000000 });
    const response = await handleRequest(
      new Request("https://api.aomi.dev/v1/account/credits/funding-events", {
        method: "POST",
        body,
        headers: {
          Origin: "https://aomi.chat",
          Authorization: "Bearer delegated",
          "Idempotency-Key": "one",
          "Payment-Signature": "proof",
        },
      }),
      paymentEnv,
      async (request) => {
        calls += 1;
        expect(request.url).toBe(
          "https://payment.example/v1/account/credits/funding-events",
        );
        expect(request.headers.get("authorization")).toBe("Bearer delegated");
        expect(request.headers.get("idempotency-key")).toBe("one");
        expect(request.headers.get("payment-signature")).toBe("proof");
        expect(await request.text()).toBe(body);
        return new Response('{"code":"payment_required"}', {
          status: 402,
          headers: {
            "Payment-Required": "challenge",
            "Payment-Response": "receipt",
          },
        });
      },
    );
    expect(calls).toBe(1);
    expect(response.status).toBe(402);
    expect(response.headers.get("payment-required")).toBe("challenge");
    expect(await response.text()).toBe('{"code":"payment_required"}');
  });

  it("rejects wrong methods before forwarding and keeps funding routes exact", async () => {
    for (const method of ["DELETE", "GET"]) {
      const response = await handleRequest(
        new Request("https://api.aomi.dev/v1/account/credits/funding-events", {
          method,
        }),
        paymentEnv,
        never,
      );
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    }
    const id = "00000000-0000-0000-0000-000000000001";
    for (const [path, method] of [
      ["/v1/account/credits/methods", "GET"],
      ["/v1/account/credits/funding-events", "POST"],
      [`/v1/account/credits/funding-events/${id}`, "GET"],
      ["/v1/account/credits/funding-events/current", "GET"],
      [`/v1/account/credits/funding-events/${id}/cancel`, "POST"],
    ] as const) {
      const response = await handleRequest(
        new Request(`https://api.aomi.dev${path}`, { method }),
        paymentEnv,
        async (request) => {
          expect(request.url).toBe(`https://payment.example${path}`);
          return new Response("{}");
        },
      );
      expect(response.status).toBe(200);
    }
    const raw = '{ "data": {"object": "test"}, "unicode": "£" }\n';
    const webhook = await handleRequest(
      new Request("https://api.aomi.dev/v1/payment/webhooks/stripe", {
        method: "POST",
        body: raw,
        headers: { "Stripe-Signature": "t=1,v1=test" },
      }),
      paymentEnv,
      async (request) => {
        expect(request.headers.get("stripe-signature")).toBe("t=1,v1=test");
        expect(await request.text()).toBe(raw);
        return new Response(null, { status: 204 });
      },
    );
    expect(webhook.status).toBe(204);
    for (const path of [
      "/v1/payment/admit",
      "/v1/payment/webhooks/other",
      `/v1/account/credits/funding-events/${id}/fulfill`,
    ]) {
      expect(
        resolveRoute(new URL(`https://api.aomi.dev${path}`), paymentEnv),
      ).toBeNull();
    }
  });
});
