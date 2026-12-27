// @vitest-environment node
import { SignJWT, jwtVerify, importSPKI, type KeyLike } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import { resetEdgeServices } from "../identity";
import type { FetchLike } from "../kernel/proxy";

const BUILD = "https://build.example";
const UPSTREAM = "https://build-vercel.example";
const MANAGER = "https://manager.example";
const SECRET = "build-session-secret-for-tests";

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
  BUILD_UPSTREAM_ORIGIN: UPSTREAM,
  BUILD_SESSION_SECRET: SECRET,
  BACKEND_ORIGINS: "https://backend.example",
  MANAGER_ORIGIN: MANAGER,
  API_SERVER_ORIGIN: "https://agent.example",
  EDGE_TOPOLOGY: "default",
  EDGE_SERVICE_PRIVATE_KEY: DEV_PRIVATE_KEY,
};

const PROJECT = {
  id: 7,
  repository_link: "octo/package",
  installation_id: 99,
  agents: [{ id: 11, name: "api", is_active: true }],
};

type Seen = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
};
let seen: Seen[];
let edgePublicKey: KeyLike;

/** The manager, faked: owned projects, channels and the server tags. */
const world: FetchLike = async (request) => {
  const url = new URL(request.url);
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? ""
      : await request.text();
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => (headers[name] = value));
  seen.push({ url: request.url, method: request.method, headers, body });
  if (url.origin === MANAGER) {
    if (!headers.authorization)
      return Response.json({ error: "unauthorized" }, { status: 401 });
    if (url.pathname === "/api/integrations/github-app/user/projects") {
      return Response.json({
        projects:
          url.searchParams.get("github_user_id") === "4242" ? [PROJECT] : [],
      });
    }
    if (url.pathname === "/api/integrations/github-app/user/channels") {
      if (request.method === "POST")
        return Response.json({
          channel: { id: "channel-1", ...JSON.parse(body) },
        });
      return Response.json({ channels: [], agents: [] });
    }
    if (url.pathname === "/api/platforms/server-tags")
      return Response.json({ server_tags: ["v1", "v2"], sdk_version: "1.2.3" });
    if (
      url.pathname === "/api/integrations/github-app/user/projects/7/attempts"
    )
      return Response.json({
        attempts: [{ run_id: 5, status: "queued" }],
        next_page: null,
      });
    return Response.json(
      { error: `unexpected manager path ${url.pathname}` },
      { status: 599 },
    );
  }
  if (url.origin === UPSTREAM)
    return Response.json({ tag: "vercel", url: request.url });
  return new Response("unexpected origin", { status: 599 });
};

async function sessionCookie(sub = "4242"): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ login: "octocat", installationId: "99" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt(now)
    .setExpirationTime(now + 600)
    .sign(new TextEncoder().encode(SECRET));
  return `aomi_github=${token}`;
}

async function cliBearer(scopes: string[]): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    login: "octocat",
    installationId: null,
    kind: "cli_session",
    scopes,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("4242")
    .setAudience("aomi-build-cli")
    .setIssuedAt(now)
    .setExpirationTime(now + 600)
    .sign(new TextEncoder().encode(SECRET));
}

function build(path: string, init: RequestInit & { origin?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set("origin", init.origin);
  return handleRequest(
    new Request(`${BUILD}${path}`, { ...init, headers }),
    env,
    world,
  );
}

async function managerBearer(entry: Seen) {
  const token = entry.headers.authorization?.replace(/^Bearer /, "") ?? "";
  return (await jwtVerify(token, edgePublicKey, { issuer: "aomi-edge" }))
    .payload;
}

beforeAll(async () => {
  edgePublicKey = await importSPKI(DEV_PUBLIC_KEY, "EdDSA");
});

beforeEach(() => {
  seen = [];
  resetEdgeServices();
});

describe("build control plane: launch and deployments", () => {
  it("lists the signed-in user's projects through the manager as the aomi-edge service", async () => {
    expect((await build("/api/build/deployments/projects")).status).toBe(401);
    const response = await build("/api/build/deployments/projects", {
      headers: { cookie: await sessionCookie() },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.githubLogin).toBe("octocat");
    expect(body.projects).toHaveLength(1);
    expect(body.projects[0]).toMatchObject({
      id: 7,
      repositoryLink: "octo/package",
    });
    const [call] = seen;
    const url = new URL(call.url);
    expect(url.origin + url.pathname).toBe(
      `${MANAGER}/api/integrations/github-app/user/projects`,
    );
    expect(url.searchParams.get("github_user_id")).toBe("4242");
    expect(call.headers.cookie).toBeUndefined();
    const bearer = await managerBearer(call);
    expect(bearer).toMatchObject({
      role: "service",
      sub: "aomi-edge",
      aud: "aomi-backend",
    });
    expect(bearer.exp! - bearer.iat!).toBe(5 * 60);
  });

  it("answers 405 for a method the route does not take", async () => {
    const response = await build("/api/build/deployments/projects", {
      method: "DELETE",
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });
});

describe("build control plane: operate", () => {
  it("lists channels with the publisher's agents and leaves ownership to the manager", async () => {
    const cookie = await sessionCookie();
    const list = await build("/api/build/operate/channels", {
      headers: { cookie },
    });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ channels: [], agents: [] });

    seen = [];
    const created = await build("/api/build/operate/channels", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ agentId: 12, credential: "tg-token" }),
      origin: BUILD,
    });
    expect(created.status).toBe(201);
    expect(seen.map((call) => new URL(call.url).pathname)).toEqual([
      "/api/integrations/github-app/user/channels",
    ]);
  });

  it("rejects a malformed project id before reaching the manager", async () => {
    const cookie = await sessionCookie();
    seen = [];
    const badProject = await build("/api/build/operate/logs?projectId=abc", {
      headers: { cookie },
    });
    expect(badProject.status).toBe(400);
    expect(seen).toEqual([]);
  });

  it("authenticates service compilation separately and scopes its owner", async () => {
    const compile = (body: string, token?: string, configured = true) => handleRequest(new Request(
      BUILD + "/api/_internal/build/compile", { method: "POST", headers: token ? { authorization: "Bearer " + token } : {}, body },
    ), { ...env, BUILD_COMPILE_SECRET: configured ? "service-only-key" : undefined, BUILD_RUNNER: { fetch: world } }, world);
    const body = JSON.stringify({ owner_id: "account-123", draft: { name: "example" } });
    const endpoint = BUILD + "/api/_internal/build/compile";
    const serviceEnv = { ...env, BUILD_COMPILE_SECRET: "service-only-key", BUILD_RUNNER: { fetch: world } };
    const sessionOnly = await handleRequest(new Request(endpoint, {
      method: "POST", headers: { cookie: await sessionCookie(), origin: BUILD }, body,
    }), serviceEnv, world);
    expect(sessionOnly.status).toBe(401);
    expect((await handleRequest(new Request(endpoint), serviceEnv, world)).status).toBe(405);
    expect((await compile(body)).status).toBe(401);
    expect((await compile(body, SECRET)).status).toBe(401);
    expect((await compile(body, "service-only-key", false)).status).toBe(503);
    expect((await compile("x".repeat(32769), "service-only-key")).status).toBe(413);
    expect((await compile("{", "service-only-key")).status).toBe(400);
    expect((await compile('{"owner_id":"bad owner","draft":{}}', "service-only-key")).status).toBe(400);
    expect(seen).toHaveLength(0);
    await compile(body, "service-only-key");
    expect(seen).toHaveLength(1);
    expect(seen[0].headers["x-aomi-build-owner"]).toBe("account:account-123");
    expect(seen[0].body).toBe('{"name":"example"}');
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it("limits compilation to bounded session requests and forwards no credentials", async () => {
    const cookie = await sessionCookie();
    const compile = (body: string, signedIn = true) => handleRequest(new Request(
      BUILD + "/api/build/runs/compile", {method:"POST", headers:{origin:BUILD, ...(signedIn ? {cookie} : {})}, body},
    ), {...env, BUILD_RUNNER: { fetch: world }}, world);
    expect((await compile("{}",false)).status).toBe(401);
    expect((await compile("x".repeat(32769))).status).toBe(413);
    expect(seen).toHaveLength(0);
    await compile("{}");
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://build-runner.internal/compile");
    expect(seen[0].headers["x-aomi-build-owner"]).toBe("4242");
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it("still passes the build sandbox routes through to Vercel", async () => {
    const response = await build("/api/build/supervise", {
      method: "POST",
      headers: { cookie: "aomi_github=x" },
    });
    expect((await response.json()).tag).toBe("vercel");
  });
});
