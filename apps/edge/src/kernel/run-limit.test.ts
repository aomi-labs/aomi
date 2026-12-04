// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import type { FetchLike } from "./proxy";
import { admitRun, resetRunLimitWarnings, RUN_LIMITS } from "./run-limit";

const API = "https://api-staging.aomi.dev";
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

let forwarded: Request[];
const upstream: FetchLike = async (input) => {
  forwarded.push(input as Request);
  return Response.json({ builds: [] });
};

function run(headers: Record<string, string>, limits: Partial<EdgeEnv>) {
  return handleRequest(
    new Request(`${API}/v1/run`, {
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

beforeEach(() => {
  forwarded = [];
  resetRunLimitWarnings();
});

describe("the fleet-wide run limit on the HTTP mirror", () => {
  it("counts an anonymous POST /v1/run by CF-Connecting-IP and refuses with 429, Retry-After and the standard error", async () => {
    const anonymous = limiter(1);
    const signedIn = limiter(1);
    const limits = {
      RUN_LIMIT_ANONYMOUS: anonymous,
      RUN_LIMIT_SIGNED_IN: signedIn,
    };
    expect(
      (await run({ "cf-connecting-ip": "198.51.100.1" }, limits)).status,
    ).toBe(200);
    const refused = await run({ "cf-connecting-ip": "198.51.100.1" }, limits);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    // The Build review page calls cross-origin and must read Retry-After.
    expect(refused.headers.get("access-control-expose-headers")).toContain(
      "Retry-After",
    );
    expect(await refused.json()).toEqual({
      code: "rate_limited",
      reason: expect.any(String),
      fix: "Wait a minute, then retry the same call.",
      retryable: true,
      next: [],
    });
    // A spoofed X-Forwarded-For does not move the caller.
    expect(
      (
        await run(
          { "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "10.0.0.1" },
          limits,
        )
      ).status,
    ).toBe(429);
    expect(
      (await run({ "cf-connecting-ip": "198.51.100.2" }, limits)).status,
    ).toBe(200);
    expect(anonymous.keys).toEqual([
      "staging:ip:198.51.100.1",
      "staging:ip:198.51.100.1",
      "staging:ip:198.51.100.1",
      "staging:ip:198.51.100.2",
    ]);
    expect(signedIn.keys).toEqual([]);
    expect(forwarded).toHaveLength(2);
  });

  it("counts a cap bearer by the cap, whatever the IP, and never puts the cap in the key", async () => {
    const anonymous = limiter(1);
    const signedIn = limiter(1);
    const limits = {
      RUN_LIMIT_ANONYMOUS: anonymous,
      RUN_LIMIT_SIGNED_IN: signedIn,
    };
    const cap = "cap_0123456789abcdef";
    expect(
      (
        await run(
          {
            authorization: `Bearer ${cap}`,
            "cf-connecting-ip": "198.51.100.1",
          },
          limits,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await run(
          {
            authorization: `Bearer ${cap}`,
            "cf-connecting-ip": "198.51.100.2",
          },
          limits,
        )
      ).status,
    ).toBe(429);
    expect(
      (
        await run(
          {
            authorization: "Bearer cap_other",
            "cf-connecting-ip": "198.51.100.1",
          },
          limits,
        )
      ).status,
    ).toBe(200);
    expect(signedIn.keys[0]).toMatch(/^staging:cap:[0-9a-f]{64}$/);
    expect(signedIn.keys[0]).toBe(signedIn.keys[1]);
    expect(signedIn.keys.join()).not.toContain(cap);
    expect(anonymous.keys).toEqual([]);
  });

  it("counts an account token by its digest, so a forged token cannot spend another account's budget", async () => {
    const signedIn = limiter(1);
    const limits = { RUN_LIMIT_SIGNED_IN: signedIn };
    expect(
      (await run({ authorization: "Bearer token-a" }, limits)).status,
    ).toBe(200);
    expect(
      (await run({ authorization: "Bearer token-a" }, limits)).status,
    ).toBe(429);
    expect(
      (await run({ authorization: "Bearer token-b" }, limits)).status,
    ).toBe(200);
    expect(signedIn.keys[0]).toMatch(/^staging:token:[0-9a-f]{64}$/);
  });

  it("limits only POST /v1/run", async () => {
    const anonymous = limiter(0);
    const limits = { RUN_LIMIT_ANONYMOUS: anonymous };
    const read = await handleRequest(
      new Request(`${API}/v1/catalog`, {
        headers: { "cf-connecting-ip": "198.51.100.1" },
      }),
      { ...env, ...limits },
      upstream,
    );
    expect(read.status).toBe(200);
    const preflight = await handleRequest(
      new Request(`${API}/v1/run`, {
        method: "OPTIONS",
        headers: {
          origin: "https://build.aomi.dev",
          "access-control-request-method": "POST",
        },
      }),
      { ...env, ...limits },
      upstream,
    );
    expect(preflight.status).toBeLessThan(300);
    expect(anonymous.limit).not.toHaveBeenCalled();
  });

  it("admits every run without a binding, and logs that once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 12; i += 1)
      expect(
        (await run({ "cf-connecting-ip": "198.51.100.1" }, {})).status,
      ).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("edge.run_limit.unbound", {
      binding: "RUN_LIMIT_ANONYMOUS",
    });
    warn.mockRestore();
  });
});

describe("admitRun", () => {
  it("admits when the limiter itself fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = { limit: async () => Promise.reject(new Error("down")) };
    expect(
      await admitRun(
        { RUN_LIMIT_ANONYMOUS: broken },
        { kind: "ip", ip: "198.51.100.1" },
      ),
    ).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "edge.run_limit.failed",
      expect.objectContaining({ binding: "RUN_LIMIT_ANONYMOUS" }),
    );
    warn.mockRestore();
  });

  it("keeps the committed wrangler limits in step with the code", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["wrangler.jsonc", "wrangler.rc.jsonc"]) {
      const text = readFileSync(
        new URL(`../../${file}`, import.meta.url),
        "utf8",
      );
      for (const rule of Object.values(RUN_LIMITS))
        expect(text).toMatch(
          new RegExp(
            `"name": "${rule.binding}".*"simple": \\{ "limit": ${rule.limit}, "period": ${rule.period} \\}`,
          ),
        );
    }
  });
});
