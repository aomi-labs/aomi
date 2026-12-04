// @vitest-environment node
import { readFileSync } from "node:fs";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import { admitRun, clientNetwork, RUN_LIMITS } from "./run-limit";

const env: EdgeEnv = {
  API_SERVER_ORIGIN: "https://agent-staging-2.aomi.dev",
  CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev",
  EDGE_TOPOLOGY: "staging",
  BETTER_AUTH_URL: "https://staging.aomi.chat",
};
const RETRY = { method: "POST /v1/run", why: "Retry the same call after Retry-After." };

/** A Workers rate limiter that admits `allow` calls per key and records every key. */
function limiter(allow: number) {
  const keys: string[] = [];
  const limit = vi.fn(async ({ key }: { key: string }) => {
    keys.push(key);
    return { success: keys.filter((seen) => seen === key).length <= allow };
  });
  return { keys, limit };
}

let forwarded = 0;
beforeEach(() => {
  forwarded = 0;
});

function run(headers: Record<string, string>, limits: Partial<EdgeEnv>, path = "/v1/run") {
  return handleRequest(
    new Request(`https://api-staging.aomi.dev${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://build.aomi.dev", ...headers },
      body: "{}",
    }),
    { ...env, ...limits },
    async () => (forwarded++, Response.json({ builds: [] })),
  );
}
const status = async (...args: Parameters<typeof run>) => (await run(...args)).status;

describe("run admission on the HTTP mirror", () => {
  it("counts an anonymous run by CF-Connecting-IP and refuses with 429, Retry-After and the standard error", async () => {
    const anonymous = limiter(1);
    const limits = { RUN_LIMIT_ANONYMOUS: anonymous };
    expect(await status({ "cf-connecting-ip": "198.51.100.1" }, limits)).toBe(200);
    const refused = await run({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "10.0.0.1" }, limits);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(refused.headers.get("access-control-expose-headers")).toContain("Retry-After");
    expect(await refused.json()).toEqual({
      code: "rate_limited",
      reason: "This caller started 10 runs in the last minute.",
      fix: "Wait for Retry-After, then retry the same call.",
      retryable: true,
      next: [
        RETRY,
        {
          method: "GET https://staging.aomi.chat/.well-known/oauth-authorization-server",
          why: "Sign in with OAuth; signed-in callers may start 20 runs a minute.",
        },
      ],
    });
    expect(await status({ "cf-connecting-ip": "198.51.100.2" }, limits)).toBe(200);
    expect(anonymous.keys).toEqual(["staging:ip:198.51.100.1", "staging:ip:198.51.100.1", "staging:ip:198.51.100.2"]);
    expect(forwarded).toBe(2);
  });

  it("counts IPv6 by its /64", async () => {
    const limits = { RUN_LIMIT_ANONYMOUS: limiter(1) };
    expect(await status({ "cf-connecting-ip": "2001:db8:1:2::1" }, limits)).toBe(200);
    expect(await status({ "cf-connecting-ip": "2001:DB8:1:2:ffff:0:0:9" }, limits)).toBe(429);
    expect(await status({ "cf-connecting-ip": "2001:db8:1:3::1" }, limits)).toBe(200);
    expect(limits.RUN_LIMIT_ANONYMOUS.keys[0]).toBe("staging:ip:2001:db8:1:2::/64");
  });

  it("counts a bearer by its digest alone, whatever the IP, never by the token itself", async () => {
    const signedIn = limiter(1);
    const limits = { RUN_LIMIT_ANONYMOUS: limiter(0), RUN_LIMIT_SIGNED_IN: signedIn };
    const bearer = (ip: string, token: string) => run({ "cf-connecting-ip": ip, authorization: `Bearer ${token}` }, limits);
    expect((await bearer("198.51.100.1", "token-a")).status).toBe(200);
    const refused = await bearer("198.51.100.2", "token-a");
    expect(refused.status).toBe(429);
    expect((await refused.json()).next).toEqual([RETRY]);
    // Users behind one NAT keep their own buckets.
    expect((await bearer("198.51.100.1", "token-b")).status).toBe(200);
    expect(signedIn.keys[0]).toMatch(/^staging:token:[0-9a-f]{64}$/);
    expect(limits.RUN_LIMIT_ANONYMOUS.limit).not.toHaveBeenCalled();
  });

  it("counts Bearer cap_ and rcap_ on POST /v1/run as anonymous by IP, not signedIn", async () => {
    const anonymous = limiter(1);
    const signedIn = limiter(10);
    const limits = { RUN_LIMIT_ANONYMOUS: anonymous, RUN_LIMIT_SIGNED_IN: signedIn };
    expect(await status({ "cf-connecting-ip": "198.51.100.9", authorization: "Bearer cap_random1" }, limits)).toBe(200);
    expect(await status({ "cf-connecting-ip": "198.51.100.9", authorization: "Bearer rcap_random2" }, limits)).toBe(429);
    expect(anonymous.keys).toEqual(["staging:ip:198.51.100.9", "staging:ip:198.51.100.9"]);
    expect(signedIn.limit).not.toHaveBeenCalled();
  });

  it("limits only POST /v1/run, admits without a binding or a client IP, and warns once when unbound in a topology", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const anonymous = limiter(0);
    expect(await status({ "cf-connecting-ip": "198.51.100.1" }, { RUN_LIMIT_ANONYMOUS: anonymous }, `/v1/builds/bld_${"0".repeat(32)}/retrieve`)).toBe(200);
    expect(await status({}, { RUN_LIMIT_ANONYMOUS: anonymous })).toBe(200);
    expect(anonymous.limit).not.toHaveBeenCalled();
    expect(await status({ "cf-connecting-ip": "198.51.100.1" }, {})).toBe(200);
    expect(await status({ "cf-connecting-ip": "198.51.100.2" }, {})).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("edge.run_limit.unbound", { binding: "RUN_LIMIT_ANONYMOUS", topology: "staging" });
    warn.mockRestore();
  });
});

describe("run-limit", () => {
  it("admits when the limiter itself fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = { limit: async () => Promise.reject(new Error("down")) };
    expect(await admitRun({ RUN_LIMIT_ANONYMOUS: broken }, new Request("https://x", { headers: { "cf-connecting-ip": "198.51.100.1" } }))).toBeNull();
    expect(warn).toHaveBeenCalledWith("edge.run_limit.failed", { error: "Error: down" });
    warn.mockRestore();
  });

  it("keeps IPv4 whole and never throws on a malformed IPv6", () => {
    expect(clientNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("::1")).toBe("0:0:0:0::/64");
    expect(clientNetwork("1:2:3:4::5:6:7:8:9")).toBe("1:2:3:4::/64");
  });

  it.each(["wrangler.jsonc", "wrangler.rc.jsonc"])("is what %s binds", (file) => {
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const { ratelimits } = ts.parseConfigFileTextToJson(file, text).config;
    expect(ratelimits.map(({ name, simple }: { name: string; simple: unknown }) => ({ name, simple }))).toEqual(
      Object.values(RUN_LIMITS).map(({ binding, limit, period }) => ({ name: binding, simple: { limit, period } })),
    );
  });
});
