// @vitest-environment node
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EdgeEnv } from "../env";
import { portalContext } from "../portal/context";
import { resetJwksCache } from "../portal/jwks";
import { handlePortalRequest } from "../portal/routes";

const host = "mcp.example";
const api = "https://api.internal.example";
const now = 1_800_000_000;
const deadline = now + 30 * 86_400;
const bytes = Uint8Array.of(0, 255, 1, 0, 128);
const digest = createHash("sha256").update(bytes).digest("hex");

async function server() {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const jwk = { ...await exportJWK(publicKey), kid: "ingress" };
  const fetchKeys = vi.fn(async (request: Request) => {
    expect(request.url).toBe(api + "/.well-known/jwks.json");
    return Response.json({ keys: [jwk] });
  });
  const objects = new Map<string, Uint8Array<ArrayBuffer>>();
  const bucket: NonNullable<EdgeEnv["AOMI_MCP_BUILDS"]> = {
    async put(key, value, options) {
      expect(options?.onlyIf?.etagDoesNotMatch).toBe("*");
      if (objects.has(key)) return null;
      if (typeof value === "string") throw new Error("expected binary package");
      objects.set(key, value.slice());
      return {};
    },
    async get(key) {
      const payload = objects.get(key);
      if (!payload) return null;
      const response = new Response(payload);
      return { body: response.body!, text: () => response.text() };
    },
  };
  const env: EdgeEnv = { AGENT_MCP_HOST: host, API_SERVER_ORIGIN: api, AOMI_MCP_BUILDS: bucket };
  async function sign(method: string, extra: JWTPayload = {}) {
    return new SignJWT({
      iss: "aomi-api-server", aud: "aomi-mcp-task-artifacts", sub: digest,
      iat: now, exp: now + 60, method,
      ...(method === "PUT" ? { retain_until: deadline } : {}),
      ...extra,
    }).setProtectedHeader({ alg: "EdDSA", kid: "ingress" }).sign(privateKey);
  }
  function call(method: string, token?: string, body?: Uint8Array<ArrayBuffer>) {
    const headers = new Headers();
    if (token) headers.set("authorization", "Bearer " + token);
    if (method === "PUT") headers.set("x-aomi-retain-until", String(deadline));
    const request = new Request("https://" + host + "/_internal/mcp/task-artifacts/" + digest, {
      method, headers, body,
    });
    const ctx = portalContext(request, env, fetchKeys, undefined, () => now * 1000);
    if (!ctx) throw new Error("dedicated MCP host expected");
    return handlePortalRequest(request, ctx);
  }
  return { sign, call, objects };
}

describe("frozen operation packages", () => {
  beforeEach(resetJwksCache);

  it("stores binary bytes once and returns them unchanged on repeat delivery", async () => {
    const { sign, call, objects } = await server();
    const put = await sign("PUT");
    const get = await sign("GET");
    expect((await call("GET", get)).status).toBe(404);
    for (let i = 0; i < 2; i++) {
      expect((await call("PUT", put, bytes)).status).toBe(204);
      const response = await call("GET", get);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    }
    expect([...objects.keys()]).toEqual(["frozen/" + digest]);
  });

  it("requires a service credential bound to this method, artifact and retention", async () => {
    const { sign, call, objects } = await server();
    expect((await call("GET")).status).toBe(401);
    expect((await call("PUT", await sign("GET"), bytes)).status).toBe(403);
    expect((await call("GET", await sign("GET", { sub: "other-package" }))).status).toBe(401);
    expect((await call("GET", await sign("GET", { aud: "other-service" }))).status).toBe(401);
    expect((await call("GET", await sign("GET", { iat: now - 60, exp: now }))).status).toBe(401);
    expect((await call("GET", await sign("GET", { exp: now + 61 }))).status).toBe(403);
    expect((await call("PUT", await sign("PUT", { retain_until: deadline + 1 }), bytes)).status).toBe(403);
    expect(objects.size).toBe(0);
  });

  it("rejects changed and oversized packages before they reach storage", async () => {
    const { sign, call, objects } = await server();
    const put = await sign("PUT");
    expect((await call("PUT", put, Uint8Array.of(0))).status).toBe(422);
    expect((await call("PUT", put, new Uint8Array(4 * 1024 * 1024 + 1))).status).toBe(413);
    expect(objects.size).toBe(0);
  });
});
