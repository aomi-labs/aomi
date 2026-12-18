// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bindClientResource: vi.fn().mockResolvedValue("already_bound"),
  registerAgentMcpResource: vi.fn(),
}));

vi.mock("@aomi-labs/account/better-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/better-auth")>()),
  bindAomiPublicClientResource: mocks.bindClientResource,
}));
vi.mock("./agent-mcp-resource", () => ({
  registerAgentMcpResource: mocks.registerAgentMcpResource,
}));

import {
  enforceAomiOAuthRequestPolicy,
  type AomiOAuthPolicyResult,
} from "./request-policy";

async function expectContinue(
  result: Promise<AomiOAuthPolicyResult>,
): Promise<Request> {
  const settled = await result;
  expect(settled.kind).toBe("continue");
  if (settled.kind !== "continue") throw new Error("unreachable");
  return settled.request;
}

async function expectReject(
  result: Promise<AomiOAuthPolicyResult>,
  status = 400,
): Promise<void> {
  const settled = await result;
  expect(settled.kind).toBe("reject");
  if (settled.kind !== "reject") throw new Error("unreachable");
  expect(settled.response.status).toBe(status);
}

function scopeOf(request: Request): string[] {
  return (new URL(request.url).searchParams.get("scope") ?? "")
    .split(" ")
    .filter(Boolean);
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgres://test.invalid/aomi");
  vi.stubEnv("BETTER_AUTH_URL", "https://portal.example");
  mocks.bindClientResource.mockReset().mockResolvedValue("already_bound");
});

afterEach(() => vi.unstubAllEnvs());

describe("OAuth request policy", () => {
  it("registers a separate account device grant without sharing agent scopes", async () => {
    const request = (scope: string) =>
      new Request("https://portal.example/api/auth/oauth2/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token_endpoint_auth_method: "none",
          grant_types: [
            "urn:ietf:params:oauth:grant-type:device_code",
            "refresh_token",
          ],
          resources: ["https://portal.example/v1/account"],
          scope,
        }),
      });
    await expectContinue(
      enforceAomiOAuthRequestPolicy(
        request(
          "account:packages:read account:credentials:write offline_access",
        ),
      ),
    );
    await expectReject(
      enforceAomiOAuthRequestPolicy(
        request("aomi:act account:packages:read"),
      ),
    );
  });

  it("caps device grants to the CLI's scopes, refusing rather than narrowing", async () => {
    const device = (scope: string, resource = "https://portal.example/v1") =>
      new Request("https://portal.example/api/auth/device/code", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: "cli", scope, resource }),
      });
    // `aomi account login`, and a later command asking for more.
    await expectContinue(
      enforceAomiOAuthRequestPolicy(
        device(
          "aomi:read aomi:act aomi:read account:packages:read account:packages:write account:credentials:read account:credentials:write offline_access",
        ),
      ),
    );
    await expectContinue(
      enforceAomiOAuthRequestPolicy(
        device("aomi:read aomi:act payments:submit offline_access"),
      ),
    );
    for (const scope of [
      "aomi:read mcp",
      "openid profile email",
      "aomi:read openid",
    ])
      await expectReject(enforceAomiOAuthRequestPolicy(device(scope)));
    await expectReject(
      enforceAomiOAuthRequestPolicy(
        device("mcp", "https://portal.example/v1/mcp"),
      ),
    );
  });

  it("requires fresh consent for Ask-only without changing ordinary grants", async () => {
    const authorize = (extra: string) => enforceAomiOAuthRequestPolicy(new Request(
      "https://portal.example/api/auth/oauth2/authorize?resource=https://portal.example/v1/mcp&scope=aomi:act" + extra,
    ));
    const ask = await expectContinue(authorize("&mode=ask&prompt=login"));
    expect(new URL(ask.url).searchParams.get("prompt")).toBe("login consent");
    await expectReject(authorize("&mode=ask&prompt=none"));
    expect(new URL((await expectContinue(authorize(""))).url).searchParams.has("prompt")).toBe(false);
  });

  it("requires exactly one exact resource and matching scopes", async () => {
    const authorize = (query: string) =>
      enforceAomiOAuthRequestPolicy(
        new Request(
          `https://portal.example/api/auth/oauth2/authorize?${query}`,
        ),
      );
    await expectContinue(
      authorize(
        new URLSearchParams({
          resource: "https://portal.example/v1/agent",
          scope: "aomi:read",
        }).toString(),
      ),
    );
    await expectReject(authorize("scope=aomi%3Aread"));
    const multiple = new URLSearchParams({ scope: "aomi:read" });
    multiple.append("resource", "https://portal.example/v1/agent");
    multiple.append("resource", "https://portal.example/v1/mcp");
    await expectReject(authorize(multiple.toString()));
    await expectReject(
      authorize(
        new URLSearchParams({
          resource: "https://portal.example/v1/agent",
          scope: "account:usage:read",
        }).toString(),
      ),
    );
  });

  it("registers an agent-locked MCP resource before binding, and refuses an unknown agent", async () => {
    const authorize = (resource: string) =>
      enforceAomiOAuthRequestPolicy(
        new Request(
          `https://portal.example/api/auth/oauth2/authorize?${new URLSearchParams(
            { resource, scope: "aomi:act", client_id: "codex" },
          )}`,
        ),
      );
    const world = "https://portal.example/v1/mcp/aomi/world";
    mocks.registerAgentMcpResource.mockResolvedValueOnce(true);
    await expectContinue(authorize(world));
    expect(mocks.registerAgentMcpResource).toHaveBeenCalledWith(world);
    expect(
      mocks.registerAgentMcpResource.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.bindClientResource.mock.invocationCallOrder.at(-1)!);

    expect(mocks.bindClientResource).toHaveBeenLastCalledWith({
      clientId: "codex",
      resource: world,
    });
    mocks.registerAgentMcpResource.mockResolvedValueOnce(true);
    mocks.bindClientResource.mockResolvedValueOnce("resource_conflict");
    await expectReject(authorize("https://portal.example/v1/mcp/aomi/other"));
    mocks.registerAgentMcpResource.mockResolvedValueOnce(false);
    await expectReject(authorize("https://portal.example/v1/mcp/aomi/gone"));
    mocks.registerAgentMcpResource.mockClear();
    await expectReject(authorize("https://portal.example/v1/mcp/aomi/World"));
    await expectContinue(authorize("https://portal.example/v1/mcp"));
    expect(mocks.registerAgentMcpResource).not.toHaveBeenCalled();
  });

  it("allows a resource-bound refresh without repeating resource", async () => {
    await expectContinue(
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/token", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: "grant_type=refresh_token&refresh_token=opaque-refresh-token",
        }),
      ),
    );
  });

  it("limits unauthenticated DCR to the MCP resource", async () => {
    const register = (resource: string) =>
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            resources: [resource],
            scope: "aomi:read",
          }),
        }),
      );
    await expectContinue(register("https://portal.example/v1/mcp"));
    await expectReject(
      register(`https://portal.example/${["agent", "mcp"].join("/")}`),
    );
    await expectReject(register("https://portal.example/v1/agent"));
    await expectReject(
      register("https://portal.example/v1/agents/aomi%2Fworld/mcp"),
    );

    // An active agent's MCP is registered, then accepted; an unknown one is not.
    const world = "https://portal.example/v1/mcp/aomi/world";
    mocks.registerAgentMcpResource.mockResolvedValueOnce(true);
    const registered = await expectContinue(register(world));
    expect(mocks.registerAgentMcpResource).toHaveBeenLastCalledWith(world);
    await expect(registered.json()).resolves.not.toHaveProperty("resources");
    mocks.registerAgentMcpResource.mockResolvedValueOnce(false);
    await expectReject(register("https://portal.example/v1/mcp/aomi/gone"));
  });

  it("accepts RFC 7591 registration that declares no resource", async () => {
    // The payload Codex, Claude Code, and Cursor actually send. RFC 7591 has
    // no resource field; the resource arrives later on authorize and token.
    const request = await expectContinue(
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            client_name: "codex",
            redirect_uris: ["http://localhost:1455/auth/callback"],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
          }),
        }),
      ),
    );
    await expect(request.json()).resolves.toMatchObject({
      redirect_uris: ["http://localhost:1455/auth/callback"],
    });
  });

  it("normalizes redirect URIs before Better Auth persists them", async () => {
    const request = await expectContinue(
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            redirect_uris: [
              " HTTP://127.0.0.1:49152/a/../callback?x=1 ",
              "http://127.0.0.1:49152/callback?x=1",
            ],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
          }),
        }),
      ),
    );

    await expect(request.json()).resolves.toMatchObject({
      redirect_uris: ["http://127.0.0.1:49152/callback?x=1"],
    });
  });

  it("registers only the offered grants a client declares", async () => {
    const register = (grant_types: string[]) =>
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token_endpoint_auth_method: "none",
            grant_types,
            response_types: ["code"],
            redirect_uris: ["http://127.0.0.1:49152/callback"],
          }),
        }),
      );
    // A client lists every grant it can use anywhere; the extras are dropped.
    const registered = await expectContinue(
      register([
        "authorization_code",
        "refresh_token",
        "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "client_credentials",
      ]),
    );
    await expect(registered.json()).resolves.toMatchObject({
      grant_types: ["authorization_code", "refresh_token"],
    });
    // Nothing offered is left, so there is no flow to register.
    await expectReject(
      register(["urn:ietf:params:oauth:grant-type:jwt-bearer"]),
      401,
    );
  });

  it("requires an explicit public token endpoint authentication method", async () => {
    await expectReject(
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
          }),
        }),
      ),
    );
  });

  it.each([
    ["agent", "https://portal.example/v1/agent", "aomi:read offline_access"],
    [
      "pipeline",
      "https://portal.example/v1/pipeline",
      "aomi:read offline_access",
    ],
  ])(
    "accepts a public %s REST device client",
    async (_name, resource, scope) => {
      await expectContinue(
        enforceAomiOAuthRequestPolicy(
          new Request("https://portal.example/api/auth/oauth2/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              client_name: "Aomi CLI",
              token_endpoint_auth_method: "none",
              grant_types: [
                "urn:ietf:params:oauth:grant-type:device_code",
                "refresh_token",
              ],
              resources: [resource],
              scope,
            }),
          }),
        ),
      );
    },
  );

  it("rejects mixed grants, mixed resources, and confidential device clients", async () => {
    const register = (body: Record<string, unknown>) =>
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token_endpoint_auth_method: "none",
            grant_types: [
              "urn:ietf:params:oauth:grant-type:device_code",
              "refresh_token",
            ],
            resources: ["https://portal.example/v1/agent"],
            scope: "aomi:read",
            ...body,
          }),
        }),
      );

    await expectReject(
      register({
        grant_types: [
          "authorization_code",
          "urn:ietf:params:oauth:grant-type:device_code",
          "refresh_token",
        ],
      }),
      401,
    );
    await expectReject(
      register({
        resources: [
          "https://portal.example/v1/agent",
          "https://portal.example/v1/pipeline",
        ],
      }),
    );
    await expectReject(
      register({ token_endpoint_auth_method: "client_secret_basic" }),
    );
    await expectReject(
      register({ resources: ["https://portal.example/v1/mcp"] }),
    );
  });

  it.each([
    ["non-array", "http://127.0.0.1:49152/callback"],
    ["relative", ["/callback"]],
    ["credentials", ["http://user@127.0.0.1:49152/callback"]],
    ["empty credentials", ["http://@127.0.0.1:49152/callback"]],
    ["fragment", ["http://127.0.0.1:49152/callback#done"]],
    ["empty fragment", ["http://127.0.0.1:49152/callback#"]],
  ])(
    "rejects %s redirect metadata before persistence",
    async (_name, value) => {
      await expectReject(
        enforceAomiOAuthRequestPolicy(
          new Request("https://portal.example/api/auth/oauth2/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              redirect_uris: value,
              grant_types: ["authorization_code", "refresh_token"],
              response_types: ["code"],
              token_endpoint_auth_method: "none",
            }),
          }),
        ),
      );
    },
  );

  it("removes an empty query delimiter while normalizing registration", async () => {
    const request = await expectContinue(
      enforceAomiOAuthRequestPolicy(
        new Request("https://portal.example/api/auth/oauth2/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            redirect_uris: ["http://127.0.0.1:49152/callback?"],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
          }),
        }),
      ),
    );

    await expect(request.json()).resolves.toMatchObject({
      redirect_uris: ["http://127.0.0.1:49152/callback"],
    });
  });

  // The scope list Codex actually sends, captured from a real `codex mcp login`.
  // It is the authorization server's whole `scopes_supported` — clients build
  // the request from AS metadata, not from the resource metadata and not from
  // the registration response, so it necessarily spans every resource plus the
  // OIDC scopes. Rejecting it made MCP login impossible; it must be narrowed to
  // the one resource the request names. It was captured while
  // custody:delegate was still advertised; a client that still asks for it
  // gets it narrowed away.
  const CODEX_SCOPES =
    "aomi:read aomi:act mcp:agent payments:submit " +
    "custody:delegate aomi:read aomi:act mcp:pipeline openid " +
    "profile email offline_access aomi:read aomi:act aomi:execute";

  const authorizeWith = (resource: string, scope: string) =>
    enforceAomiOAuthRequestPolicy(
      new Request(
        `https://portal.example/api/auth/oauth2/authorize?${new URLSearchParams(
          { resource, scope },
        ).toString()}`,
      ),
    );

  it("narrows the scope an MCP client sends to the resource it named", async () => {
    const agent = await expectContinue(
      authorizeWith("https://portal.example/v1/mcp", CODEX_SCOPES),
    );
    expect(scopeOf(agent).sort()).toEqual(
      [
        "aomi:read", "aomi:act", "aomi:execute", "offline_access",
      ].sort(),
    );
  });

  it("binds a resource-less public client on first authorize and rejects widening", async () => {
    const request = new Request(
      `https://portal.example/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: "public-client",
        resource: "https://portal.example/v1/mcp",
        scope: "aomi:read",
      })}`,
    );
    await expectContinue(enforceAomiOAuthRequestPolicy(request));
    expect(mocks.bindClientResource).toHaveBeenCalledWith({
      clientId: "public-client",
      resource: "https://portal.example/v1/mcp",
    });

    mocks.bindClientResource.mockResolvedValueOnce("resource_conflict");
    await expectReject(enforceAomiOAuthRequestPolicy(request));
  });

  it("never lets a narrowed grant cross resources or carry identity scopes", async () => {
    const request = await expectContinue(authorizeWith("https://portal.example/v1/mcp", CODEX_SCOPES));
    expect(scopeOf(request).sort()).toEqual(["aomi:act", "aomi:execute", "aomi:read", "offline_access"]);
  });

  it("rejects when nothing requested is usable for the resource", async () => {
    await expectReject(
      authorizeWith("https://portal.example/v1/mcp", "account:usage:read"),
    );
  });

  it("leaves an already-valid request untouched", async () => {
    const request = await expectContinue(
      authorizeWith(
        "https://portal.example/v1/mcp",
        "aomi:read aomi:act",
      ),
    );
    expect(scopeOf(request)).toEqual(["aomi:read", "aomi:act"]);
  });
});
