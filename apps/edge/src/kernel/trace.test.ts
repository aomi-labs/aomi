// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { localAdmission, type EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import { rootTraceparent, TRACE_SAMPLE_RATIO } from "./trace";

const env: EdgeEnv = {
  [localAdmission]: () => ["https://backend-staging-tunnel.aomi.dev"],
  API_SERVER_ORIGIN: "https://agent-staging-2.aomi.dev",
  CORS_ALLOWED_HOST_PATTERNS: "*.aomi.dev",
};
const W3C = /^00-([0-9a-f]{32})-([0-9a-f]{16})-0[01]$/;
const CALLER = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

async function forwarded(url: string, init: RequestInit): Promise<Request> {
  const log: Request[] = [];
  await handleRequest(new Request(url, init), env, async (request) => {
    log.push(request);
    return Response.json({});
  });
  expect(log).toHaveLength(1);
  return log[0];
}

describe("trace boundary", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([[0, "01"], [TRACE_SAMPLE_RATIO, "00"]] as const)("starts a fresh trace at draw %s", async (draw, flags) => {
    vi.spyOn(Math, "random").mockReturnValue(draw);
    const upstream = await forwarded("https://api-staging.aomi.dev/health", {
      headers: { traceparent: CALLER, tracestate: "vendor=x", baggage: "user=alice" },
    });
    const traceparent = upstream.headers.get("traceparent") ?? "";
    expect(traceparent).toMatch(W3C);
    expect(traceparent.endsWith(`-${flags}`)).toBe(true);
    expect(traceparent).not.toContain("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(upstream.headers.get("tracestate")).toBeNull();
    expect(upstream.headers.get("baggage")).toBeNull();
  });

  it("passes its trace through the API Server allowlist", async () => {
    const upstream = await forwarded(
      "https://api-staging.aomi.dev/v1/builds/bld_00000000000000000000000000000001/retrieve",
      { method: "POST", headers: { traceparent: CALLER, "content-type": "application/json" }, body: "{}" },
    );
    expect(upstream.url).toContain("agent-staging-2.aomi.dev");
    const traceparent = upstream.headers.get("traceparent") ?? "";
    expect(traceparent).toMatch(W3C);
    expect(traceparent).not.toBe(CALLER);
  });

  it("gives every request its own trace and respects the sampling ratio", () => {
    const ids = new Set(Array.from({ length: 50 }, () => rootTraceparent().split("-")[1]));
    expect(ids.size).toBe(50);
    expect(rootTraceparent(1).endsWith("-01")).toBe(true);
    expect(rootTraceparent(0).endsWith("-00")).toBe(true);
  });
});
