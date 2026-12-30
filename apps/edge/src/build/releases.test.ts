// @vitest-environment node
import { GitHubSessionSigner } from "@aomi-labs/account/build-session";
import { importSPKI, jwtVerify } from "jose";
import { beforeEach, describe, expect, it } from "vitest";

import type { EdgeEnv } from "../env";
import { resetEdgeServices } from "../identity";
import { sha256Hex } from "../kernel/crypto";
import { isManagerPath } from "../kernel/manager";
import type { FetchLike } from "../kernel/proxy";
import type { ApiKeyStore } from "./api-keys";
import { buildContext } from "./context";
import { RELEASE_ROUTES } from "./releases";
import { handleBuildRequest } from "./routes";

const BUILD = "https://build.example";
const MANAGER = "https://manager.example";
const SECRET = "build-session-secret-for-tests";
const ALICE = "4242";
const PUBLISH_KEY = `aomi_key_${"p".repeat(43)}`;
const OBSERVE_KEY = `aomi_key_${"o".repeat(43)}`;

const DEV_PRIVATE_KEY = [
  "-----BEGIN PRIVATE KEY-----",
  "MC4CAQAwBQYDK2VwBCIEIAJez/5pUy9hG5xNVsHP+4GQ6ZgxHDdzFoZ2GwvkHgx/",
  "-----END PRIVATE KEY-----",
].join("\n");
const DEV_PUBLIC_KEY = [
  "-----BEGIN PUBLIC KEY-----",
  "MCowBQYDK2VwAyEAuqXC9aHQt49M938ZGYqDBCvqJn6PZP0GzPArcG9eCCw=",
  "-----END PUBLIC KEY-----",
].join("\n");

const env: EdgeEnv = {
  BUILD_HOSTS: "build.example",
  BUILD_UPSTREAM_ORIGIN: "https://build-vercel.example",
  BUILD_SESSION_SECRET: SECRET,
  BACKEND_ORIGINS: "https://backend.example",
  MANAGER_ORIGIN: MANAGER,
  EDGE_TOPOLOGY: "default",
  EDGE_SERVICE_PRIVATE_KEY: DEV_PRIVATE_KEY,
};

type Seen = { url: string; headers: Headers; body: Uint8Array };
let seen: Seen[];

const upstream: FetchLike = async (request) => {
  seen.push({ url: request.url, headers: request.headers, body: new Uint8Array(await request.arrayBuffer()) });
  return Response.json({ package: "alice/price", release: { number: 1 }, live: null, verified: false }, { status: 201 });
};

async function keyStore(): Promise<ApiKeyStore> {
  const grants = new Map([
    [await sha256Hex(PUBLISH_KEY), { id: 1, builderId: ALICE, capabilities: ["package:publish"], publisher: null }],
    [await sha256Hex(OBSERVE_KEY), { id: 2, builderId: ALICE, capabilities: ["publisher:observe"], publisher: "alice" }],
  ]);
  return {
    create: () => Promise.reject(new Error("unused")),
    list: async () => [],
    revoke: async () => false,
    find: async (hash) => grants.get(hash) ?? null,
    touch: async () => undefined,
  };
}

async function build(path: string, init: RequestInit): Promise<Response> {
  const request = new Request(`${BUILD}${path}`, init);
  return handleBuildRequest(request, { ...buildContext(request, env, upstream)!, keys: await keyStore() });
}

const claims = async (call: Seen) =>
  (
    await jwtVerify(call.headers.get("authorization")!.replace(/^Bearer /, ""), await importSPKI(DEV_PUBLIC_KEY, "EdDSA"), {
      issuer: "aomi-edge",
      audience: "aomi-backend",
    })
  ).payload;

beforeEach(() => {
  seen = [];
  resetEdgeServices();
});

describe("release routes", () => {
  // The manager's path list is a second one: a route it lacks answers 404.
  it.each(RELEASE_ROUTES.map((route) => [route.operation, route.path.source] as const))(
    "reaches the manager for %s",
    (_, source) => {
      const path = source
        .replace(/^\^|\$$|\\(?=\/)/g, "")
        .replaceAll("[^/]+", "x")
        .replaceAll("\\d+", "1")
        .replace("/api/build/", "/api/");
      expect(path).toMatch(/^[a-z0-9/]+$/);
      expect(isManagerPath(path)).toBe(true);
    },
  );

  it("forwards a key's tar to the manager unchanged, with the key's builder bearer", async () => {
    const tar = new Uint8Array(4096).map((_, index) => index % 251);
    const response = await build("/api/build/packages/price/releases", {
      method: "POST",
      headers: {
        authorization: `Bearer ${PUBLISH_KEY}`,
        "content-type": "application/x-tar",
        "x-aomi-source-commit": "abc1234",
        cookie: "aomi_github=ignored",
      },
      body: tar,
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ package: "alice/price", release: { number: 1 } });

    expect(seen).toHaveLength(1);
    const [call] = seen;
    expect(call.url).toBe(`${MANAGER}/api/packages/price/releases`);
    expect(call.body).toEqual(tar);
    expect(call.headers.get("content-type")).toBe("application/x-tar");
    expect(call.headers.get("x-aomi-source-commit")).toBe("abc1234");
    expect(call.headers.get("cookie")).toBeNull();
    expect(call.headers.get("authorization")).not.toContain(PUBLISH_KEY);
    expect(await claims(call)).toMatchObject({
      sub: ALICE,
      role: "user",
      scope: "package:publish",
      resource: `${BUILD}/api/build`,
      auth_source: "api_key",
      principal_class: "builder",
    });
  });

  it("requires package:publish for listing changes", async () => {
    const listing = (key: string) =>
      build("/api/build/packages/price/listing", {
        method: "PUT",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ listed: true }),
      });
    expect((await listing(OBSERVE_KEY)).status).toBe(403);
    expect(seen).toHaveLength(0);
    await listing(PUBLISH_KEY);
    expect(seen[0].url).toBe(`${MANAGER}/api/packages/price/listing`);
    expect(JSON.parse(new TextDecoder().decode(seen[0].body))).toEqual({
      listed: true,
    });
  });

  it("refuses a key without the route's capability before any upstream call", async () => {
    const promote = await build("/api/build/packages/price/promote", {
      method: "POST",
      headers: { authorization: `Bearer ${PUBLISH_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ release: 1, expected_live: null }),
    });
    expect(promote.status).toBe(403);
    expect(await promote.json()).toEqual({ error: "insufficient_scope" });
    const publish = await build("/api/build/agents/hoodit/releases", {
      method: "POST",
      headers: { authorization: `Bearer ${OBSERVE_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ root: "", files: {} }),
    });
    expect(publish.status).toBe(403);
    expect(seen).toEqual([]);
  });

  it("answers 413 for a body over 10 MB, declared or not", async () => {
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    const headers = { authorization: `Bearer ${PUBLISH_KEY}`, "content-type": "application/x-tar" };
    const declared = await build("/api/build/packages/price/releases", { method: "POST", headers, body: big });
    expect(declared.status).toBe(413);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(big.subarray(0, 6 * 1024 * 1024));
        controller.enqueue(big.subarray(6 * 1024 * 1024));
        controller.close();
      },
    });
    const streamed = await build("/api/build/packages/price/releases", {
      method: "POST",
      headers,
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(streamed.status).toBe(413);
    expect(await streamed.json()).toEqual({ error: "too_large" });
    expect(seen).toEqual([]);
  });

  it("sends a CLI session as a builder bearer holding the release capabilities", async () => {
    const cli = await new GitHubSessionSigner(SECRET).issueCliSession({ githubUserId: ALICE, githubLogin: "alice" });
    const response = await build("/api/build/agents/hoodit/releases", {
      method: "GET",
      headers: { authorization: `Bearer ${cli}` },
    });
    expect(response.status).toBe(201);
    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/agents/hoodit/releases`]);
    expect(await claims(seen[0])).toMatchObject({
      sub: ALICE,
      role: "user",
      scope: "package:publish package:promote agent:publish agent:promote package:secrets",
      auth_source: "cli_session",
      principal_class: "builder",
    });
  });

  it("forwards the builder reads with a builder bearer and no capability", async () => {
    for (const path of ["/api/build/publishers/me", "/api/build/agents/hoodit", "/api/build/packages/trade"]) {
      const response = await build(path, { method: "GET", headers: { authorization: `Bearer ${OBSERVE_KEY}` } });
      expect(response.status).toBe(201);
    }
    expect(seen.map((call) => call.url)).toEqual([
      `${MANAGER}/api/publishers/me`,
      `${MANAGER}/api/agents/hoodit`,
      `${MANAGER}/api/packages/trade`,
    ]);
    for (const call of seen) {
      expect(call.headers.get("authorization")).not.toContain(OBSERVE_KEY);
      expect(await claims(call)).toMatchObject({
        sub: ALICE,
        scope: "publisher:observe",
        resource: `${BUILD}/api/build/publishers/alice`,
        auth_source: "api_key",
      });
    }
  });

  it("holds a package's builder secret writes to package:secrets", async () => {
    const put = await build("/api/build/packages/trade/secrets/GMGN_API_KEY", {
      method: "PUT",
      headers: { authorization: `Bearer ${PUBLISH_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ value: "secret-value" }),
    });
    expect(put.status).toBe(403);
    expect(seen).toEqual([]);
    const session = await new GitHubSessionSigner(SECRET).issueSession({ githubUserId: ALICE, githubLogin: "alice" });
    const set = await build("/api/build/packages/trade/secrets/GMGN_API_KEY", {
      method: "PUT",
      headers: { cookie: `aomi_github=${session}`, origin: BUILD, "content-type": "application/json" },
      body: JSON.stringify({ value: "secret-value" }),
    });
    expect(set.status).toBe(201);
    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/packages/trade/secrets/GMGN_API_KEY`]);
    expect(new TextDecoder().decode(seen[0].body)).toBe(JSON.stringify({ value: "secret-value" }));
    expect(await claims(seen[0])).toMatchObject({ auth_source: "session" });
  });

  it("holds activation code writes to package:promote and lists codes with any key", async () => {
    const auth = { authorization: `Bearer ${PUBLISH_KEY}`, "content-type": "application/json" };
    for (const [method, path] of [
      ["POST", "/api/build/packages/trade/codes"],
      ["DELETE", "/api/build/packages/trade/codes/4"],
      ["DELETE", "/api/build/packages/trade/grants/9"],
    ]) {
      const refused = await build(path, { method, headers: auth, body: method === "POST" ? "{}" : undefined });
      expect(refused.status, `${method} ${path}`).toBe(403);
    }
    expect(seen).toEqual([]);
    await build("/api/build/packages/trade/codes", { headers: auth });
    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/packages/trade/codes`]);
  });

  it("forwards a partner token revoke to the manager under agent:promote", async () => {
    const path = "/api/build/agents/desk/tokens/t-1";
    const refused = await build(path, { method: "DELETE", headers: { authorization: `Bearer ${PUBLISH_KEY}` } });
    expect(refused.status).toBe(403);
    expect(seen).toEqual([]);
    const session = await new GitHubSessionSigner(SECRET).issueSession({ githubUserId: ALICE, githubLogin: "alice" });
    await build(path, { method: "DELETE", headers: { cookie: `aomi_github=${session}`, origin: BUILD } });
    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/agents/desk/tokens/t-1`]);
    expect(String((await claims(seen[0])).scope).split(" ")).toContain("agent:promote");
  });
});

describe("the token registry bundle on Build", () => {
  const TAR = new Uint8Array(2048).map((_, index) => (index * 7) % 256);
  const ETAG = '"sha256:0ca4acad30d60bbfb8768bd068a83ad3c2e3ad1977521652f93972e91a173d76"';
  // The manager's `GET /api/tokens`: the bundle as published, or 304 on a matching tag.
  const manager: FetchLike = async (request) => {
    seen.push({ url: request.url, headers: request.headers, body: new Uint8Array(await request.arrayBuffer()) });
    if (request.headers.get("if-none-match") === ETAG)
      return new Response(null, { status: 304, headers: { etag: ETAG } });
    return new Response(TAR, {
      headers: {
        "content-type": "application/x-tar",
        etag: ETAG,
        "cache-control": "private, max-age=300, must-revalidate",
        "x-aomi-release": "aomi/tokens 1.2.0",
        "set-cookie": "leak=1",
      },
    });
  };
  const tokens = async (init: RequestInit) => {
    const request = new Request(`${BUILD}/api/build/tokens`, init);
    return handleBuildRequest(request, { ...buildContext(request, env, manager)!, keys: await keyStore() });
  };

  it("forwards a key's read to the manager's /api/tokens and returns the tar unchanged", async () => {
    const response = await tokens({ headers: { authorization: `Bearer ${OBSERVE_KEY}`, cookie: "aomi_github=x" } });
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(TAR);
    expect(response.headers.get("content-type")).toBe("application/x-tar");
    expect(response.headers.get("etag")).toBe(ETAG);
    expect(response.headers.get("cache-control")).toBe("private, max-age=300, must-revalidate");
    expect(response.headers.get("x-aomi-release")).toBe("aomi/tokens 1.2.0");
    expect(response.headers.get("set-cookie")).toBeNull();

    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/tokens`]);
    expect(seen[0]!.headers.get("cookie")).toBeNull();
    expect(seen[0]!.headers.get("authorization")).not.toContain(OBSERVE_KEY);
    expect(await claims(seen[0]!)).toMatchObject({ sub: ALICE, auth_source: "api_key", principal_class: "builder" });
  });

  it("passes If-None-Match through, so a matching tag answers 304", async () => {
    const response = await tokens({ headers: { authorization: `Bearer ${PUBLISH_KEY}`, "if-none-match": ETAG } });
    expect(response.status).toBe(304);
    expect(seen[0]!.headers.get("if-none-match")).toBe(ETAG);
  });

  it("refuses a caller with no builder credential and writes to the route", async () => {
    expect((await tokens({})).status).toBe(401);
    const post = await tokens({ method: "POST", headers: { authorization: `Bearer ${PUBLISH_KEY}` }, body: "x" });
    expect(post.status).not.toBe(200);
    expect(seen).toEqual([]);
  });
});

describe("package icons on Build", () => {
  it("loads a private icon with the signed-in builder's bearer", async () => {
    const session = await new GitHubSessionSigner(SECRET).issueSession({ githubUserId: ALICE, githubLogin: "alice" });
    const path = "/api/build/publisher/packages/alice%2Fprice/icon";
    expect((await build(path, {})).status).toBe(401);
    await build(path, { headers: { cookie: `aomi_github=${session}` } });
    expect(seen.map((call) => call.url)).toEqual([`${MANAGER}/api/publisher/packages/alice%2Fprice/icon`]);
    expect(await claims(seen[0])).toMatchObject({ sub: ALICE });
  });

  it("serves a package icon from the backend without the session", async () => {
    const response = await build("/api/packages/alice%2Fprice/icon", {
      headers: { cookie: "aomi_build_session=s", authorization: `Bearer ${PUBLISH_KEY}` },
    });
    expect(response.status).toBe(201);
    expect(seen.map((call) => call.url)).toEqual(["https://backend.example/api/packages/alice%2Fprice/icon"]);
    expect(seen[0]!.headers.get("cookie")).toBeNull();
    expect(seen[0]!.headers.get("authorization")).toBeNull();
  });
});

describe("token icons on Build", () => {
  it("serves a token icon from the backend without the session", async () => {
    const response = await build("/api/tokens/jup/icon", {
      headers: { cookie: "aomi_build_session=s", authorization: `Bearer ${PUBLISH_KEY}` },
    });
    expect(response.status).toBe(201);
    expect(seen.map((call) => call.url)).toEqual(["https://backend.example/api/tokens/jup/icon"]);
    expect(seen[0]!.headers.get("cookie")).toBeNull();
    expect(seen[0]!.headers.get("authorization")).toBeNull();
  });
});

describe("the public catalog on Build", () => {
  it("serves the package catalog without the session", async () => {
    const response = await build("/api/public/catalog/packages", {
      headers: { cookie: "aomi_build_session=s" },
    });
    expect(response.status).toBe(200);
    expect(seen.map((call) => call.url)).toEqual([
      "https://backend.example/api/catalog/packages",
    ]);
    expect(seen[0]!.headers.get("cookie")).toBeNull();
  });
});
