// @vitest-environment node
import { readFileSync } from "node:fs";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import type { FetchLike } from "./proxy";
import {
  admitRun,
  clientNetwork,
  resetRunLimitLog,
  RUN_LIMITS,
} from "./run-limit";

const env: EdgeEnv = {
  API_SERVER_ORIGIN: "https://agent-staging-2.aomi.dev",
  CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev",
  EDGE_TOPOLOGY: "staging",
};

/** A Workers rate limiter that admits `allow` calls per key and records every key. */
function limiter(allow: number) {
  const keys: string[] = [];
  return {
    keys,
    limit: vi.fn(async ({ key }: { key: string }) => {
      keys.push(key);
      return { success: keys.filter((seen) => seen === key).length <= allow };
    }),
  };
}

let forwarded = 0;
const upstream: FetchLike = async () => {
  forwarded += 1;
  return Response.json({ builds: [] });
};

function run(
  headers: Record<string, string>,
  limits: Partial<EdgeEnv>,
  path = "/v1/run",
) {
  return handleRequest(
    new Request(`https://api-staging.aomi.dev${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://build.aomi.dev",
        ...headers,
      },
      body: JSON.stringify({ prompt: "never read" }),
    }),
    { ...env, ...limits },
    upstream,
  );
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  forwarded = 0;
  resetRunLimitLog();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  return () => warn.mockRestore();
});

describe("run admission on the HTTP mirror", () => {
  it("counts an anonymous POST /v1/run by CF-Connecting-IP and refuses with 429, Retry-After and the standard error", async () => {
    const anonymous = limiter(1);
    const limits = {
      RUN_LIMIT_ANONYMOUS: anonymous,
      RUN_LIMIT_SIGNED_IN: limiter(1),
    };
    expect(
      (await run({ "cf-connecting-ip": "198.51.100.1" }, limits)).status,
    ).toBe(200);
    const refused = await run(
      { "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "10.0.0.1" },
      limits,
    );
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    // The Build review page calls cross-origin and must read Retry-After.
    expect(refused.headers.get("access-control-expose-headers")).toContain(
      "Retry-After",
    );
    expect(await refused.json()).toEqual({
      code: "rate_limited",
      reason: "This caller started 10 runs in the last minute.",
      fix: "Wait for Retry-After, then retry the same call.",
      retryable: true,
      next: [
        { tool: "aomi_run", why: "retry the same call after Retry-After" },
        {
          action: "sign_in",
          why: "signed-in callers may start 20 runs a minute",
        },
      ],
    });
    expect(
      (await run({ "cf-connecting-ip": "198.51.100.2" }, limits)).status,
    ).toBe(200);
    expect(anonymous.keys).toEqual([
      "staging:ip:198.51.100.1",
      "staging:ip:198.51.100.1",
      "staging:ip:198.51.100.2",
    ]);
    expect(forwarded).toBe(2);
  });

  it("counts IPv6 by its /64, so one host cannot rotate addresses", async () => {
    const limits = { RUN_LIMIT_ANONYMOUS: limiter(1) };
    expect(
      (await run({ "cf-connecting-ip": "2001:db8:1:2::1" }, limits)).status,
    ).toBe(200);
    expect(
      (await run({ "cf-connecting-ip": "2001:DB8:1:2:ffff:0:0:9" }, limits))
        .status,
    ).toBe(429);
    expect(
      (await run({ "cf-connecting-ip": "2001:db8:1:3::1" }, limits)).status,
    ).toBe(200);
    expect(limits.RUN_LIMIT_ANONYMOUS.keys[0]).toBe(
      "staging:ip:2001:db8:1:2::/64",
    );
  });

  it("counts a bearer call by its digest and by IP at the signed-in limit, so rotating junk bearers cannot escape", async () => {
    const anonymous = limiter(1);
    const signedIn = limiter(2);
    const limits = {
      RUN_LIMIT_ANONYMOUS: anonymous,
      RUN_LIMIT_SIGNED_IN: signedIn,
    };
    const ip = { "cf-connecting-ip": "198.51.100.1" };
    expect(
      (await run({ ...ip, authorization: "Bearer token-a" }, limits)).status,
    ).toBe(200);
    expect(
      (await run({ ...ip, authorization: "Bearer token-b" }, limits)).status,
    ).toBe(200);
    const refused = await run(
      { ...ip, authorization: "Bearer token-c" },
      limits,
    );
    expect(refused.status).toBe(429);
    // Signed-in callers are not told to sign in.
    expect((await refused.json()).next).toEqual([
      { tool: "aomi_run", why: "retry the same call after Retry-After" },
    ]);
    // One token from many addresses is still one bucket; the token never appears in a key.
    expect(
      (
        await run(
          {
            "cf-connecting-ip": "198.51.100.2",
            authorization: "Bearer token-a",
          },
          limits,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await run(
          {
            "cf-connecting-ip": "198.51.100.3",
            authorization: "Bearer token-a",
          },
          limits,
        )
      ).status,
    ).toBe(429);
    expect(signedIn.keys[0]).toMatch(/^staging:token:[0-9a-f]{64}$/);
    expect(signedIn.keys[1]).toBe("staging:ip:198.51.100.1");
    expect(signedIn.keys.join()).not.toContain("token-a");
    expect(anonymous.keys).toEqual([]);
  });

  it("limits only POST /v1/run", async () => {
    const anonymous = limiter(0);
    expect(
      (
        await run(
          { "cf-connecting-ip": "198.51.100.1" },
          { RUN_LIMIT_ANONYMOUS: anonymous },
          "/v1/builds/bld_" + "0".repeat(32) + "/retrieve",
        )
      ).status,
    ).toBe(200);
    expect(anonymous.limit).not.toHaveBeenCalled();
  });

  it("admits without a binding or a client IP, and logs each once", async () => {
    for (let i = 0; i < 12; i += 1)
      expect(
        (await run({ "cf-connecting-ip": "198.51.100.1" }, {})).status,
      ).toBe(200);
    const anonymous = limiter(0);
    for (let i = 0; i < 3; i += 1)
      expect((await run({}, { RUN_LIMIT_ANONYMOUS: anonymous })).status).toBe(
        200,
      );
    expect(anonymous.limit).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([
      ["edge.run_limit.unbound", { binding: "RUN_LIMIT_ANONYMOUS" }],
      ["edge.run_limit.no_client_ip", { rule: "anonymous" }],
    ]);
  });
});

describe("admitRun", () => {
  it("admits when the limiter itself fails", async () => {
    const broken = { limit: async () => Promise.reject(new Error("down")) };
    expect(
      await admitRun({ RUN_LIMIT_ANONYMOUS: broken }, [
        { rule: "anonymous", key: "ip:198.51.100.1" },
      ]),
    ).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "edge.run_limit.failed",
      expect.objectContaining({ binding: "RUN_LIMIT_ANONYMOUS" }),
    );
  });

  it("keeps IPv4, including IPv4-mapped IPv6, whole", () => {
    const at = (ip: string) =>
      clientNetwork(
        new Request("https://x", { headers: { "cf-connecting-ip": ip } }),
      );
    expect(at("203.0.113.7")).toBe("203.0.113.7");
    expect(at("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(at("::1")).toBe("0:0:0:0::/64");
  });

  it("is what wrangler.jsonc binds", () => {
    const text = readFileSync(
      new URL("../../wrangler.jsonc", import.meta.url),
      "utf8",
    );
    const { ratelimits } = ts.parseConfigFileTextToJson(
      "wrangler.jsonc",
      text,
    ).config;
    expect(
      ratelimits.map(({ name, simple }: { name: string; simple: unknown }) => ({
        name,
        simple,
      })),
    ).toEqual(
      Object.values(RUN_LIMITS).map(({ binding, limit, period }) => ({
        name: binding,
        simple: { limit, period },
      })),
    );
  });
});
