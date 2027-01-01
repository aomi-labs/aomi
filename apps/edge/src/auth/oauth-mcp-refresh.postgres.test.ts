// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const fetchMetadata = vi.hoisted(() => vi.fn());
const fetchJwks = vi.hoisted(() => vi.fn());
const cimdClientId = "https://client.example/mcp-client.json";
// Declares a grant this server does not offer, and a hosted HTTPS callback.
const extraGrantClientId = "https://web-client.example/mcp-client.json";
const hostedRedirectUri = "https://web-client.example/mcp/callback";
const localRedirectUri = "http://127.0.0.1:43199/callback";
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const jwtClientId = "https://client.example/jwt-mcp-client.json";
const jwksUri = "https://client.example/jwks.json";
// The edge fetches client metadata and keys with plain `fetch` (auth.ts).
// Answer only for these test clients and leave every other URL alone.
const realFetch = globalThis.fetch;
vi.stubGlobal(
  "fetch",
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    if ([cimdClientId, jwtClientId, extraGrantClientId].includes(url))
      return fetchMetadata(url, init);
    if (url === jwksUri) return fetchJwks(url, init);
    if (url === "https://us.i.posthog.com/batch/") return capturePostHog(input);
    return realFetch(input, init);
  },
);
afterAll(() => vi.unstubAllGlobals());
// Account events the edge sends to PostHog, one entry per batched event.
const posthogEvents: Array<Record<string, unknown>> = [];
async function capturePostHog(input: RequestInfo | URL): Promise<Response> {
  const body = (await (input as Request).json()) as {
    api_key: string;
    batch: Array<Record<string, unknown>>;
  };
  expect(body.api_key).toBe("phc_test");
  posthogEvents.push(...body.batch);
  return Response.json({ status: 1 });
}

import { getOrCreateAomiUserForBetterAuthSession } from "@aomi-labs/account/account";
import {
  authRequests,
  createAuthSchema,
  edgeRoute,
  isLoopbackPostgres,
  origin,
  recordValue,
  requiredString,
  responseCookie,
  restoreEnv,
} from "./oauth-postgres-harness";

const baseDatabaseUrl = process.env.AOMI_AUTH_TEST_DATABASE_URL?.trim();
const schemaName = `aomi_oauth_mcp_refresh_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = baseDatabaseUrl
  ? withSearchPath(baseDatabaseUrl, schemaName)
  : undefined;
const describePostgres = isLoopbackPostgres(baseDatabaseUrl)
  ? describe
  : describe.skip;
const originalDatabaseUrl = process.env.DATABASE_URL;
const dedicatedOrigin = "https://mcp.example";
const originalMcpHost = process.env.AGENT_MCP_HOST;
const originalBetterAuthUrl = process.env.BETTER_AUTH_URL;

describePostgres("MCP grants keep a refresh token", () => {
  let pool: ReturnType<typeof import("@aomi-labs/account").getPool>;
  let route: ReturnType<typeof edgeRoute>;
  const { jsonRequest, formRequest, getRequest } = authRequests(() => route);
  let clientKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let clientJwk: Awaited<ReturnType<typeof exportJWK>>;

  beforeEach(() => {
    fetchJwks.mockImplementation(async () =>
      Response.json({ keys: [clientJwk] }),
    );
    fetchMetadata.mockImplementation(async (clientId: string) =>
      Response.json({
        client_id: clientId,
        client_name: "MCP interoperability test",
        client_uri: new URL("/", clientId).href,
        ...(clientId === extraGrantClientId
          ? { redirect_uris: [hostedRedirectUri] }
          : {
              application_type: "native",
              redirect_uris: [localRedirectUri],
            }),
        token_endpoint_auth_method:
          clientId === jwtClientId ? "private_key_jwt" : "none",
        ...(clientId === jwtClientId
          ? {
              token_endpoint_auth_methods_supported: [
                "none",
                "private_key_jwt",
              ],
              token_endpoint_auth_signing_alg: "RS256",
              jwks_uri: jwksUri,
            }
          : {}),
        // One document describes the client to every authorization server, so
        // it can list grants this one does not offer.
        grant_types: [
          "authorization_code",
          "refresh_token",
          ...(clientId === extraGrantClientId ? [JWT_BEARER_GRANT] : []),
        ],
        response_types: ["code"],
      }),
    );
  });

  beforeAll(async () => {
    const keys = await generateKeyPair("RS256");
    clientKey = keys.privateKey;
    clientJwk = {
      ...(await exportJWK(keys.publicKey)),
      kid: "chatgpt-test",
      alg: "RS256",
      use: "sig",
    };
    process.env.DATABASE_URL = databaseUrl;
    process.env.BETTER_AUTH_URL = origin;
    process.env.AGENT_MCP_HOST = new URL(dedicatedOrigin).host;
    const account = await import("@aomi-labs/account");
    pool = account.getPool();
    await pool.query(`create schema "${schemaName}"`);
    await createAuthSchema(pool);
    await pool.query(`create table account_connections (
      user_id text, key text, agent_id bigint, ask_only boolean default false
    )`);
    // An active agent, whose MCP resource the edge registers at first authorize.
    await pool.query(
      `create table agents (
         id bigint primary key, publisher text not null, name text not null,
         display_name text not null, status text not null
       )`,
    );
    await pool.query(
      `insert into agents (id, publisher, name, display_name, status)
       values (90, 'aomi', 'world', 'World', 'active')`,
    );
    route = edgeRoute();
  });

  afterAll(async () => {
    try {
      await pool?.query(`drop schema if exists "${schemaName}" cascade`);
    } finally {
      try {
        await pool?.end();
      } finally {
        restoreEnv("DATABASE_URL", originalDatabaseUrl);
        restoreEnv("AGENT_MCP_HOST", originalMcpHost);
        restoreEnv("BETTER_AUTH_URL", originalBetterAuthUrl);
      }
    }
  });

  // Regression: Codex and every other MCP client builds its authorization
  // request from what the protected resource advertises. `scopes_supported`
  // listed only the resource's API capabilities, so no client ever asked for
  // `offline_access`, no grant was issued a refresh token, and the session
  // died for good five minutes later — the access-token lifetime — with
  // nothing to refresh. This drives the exact loop a client runs: read the
  // advertised scopes, ask for precisely those, then refresh.
  // With AGENT_MCP_HOST set, the one Aomi MCP resource is the MCP host's root;
  // the portal's `/v1/mcp` is not a resource there and answers 404.
  it.each([
    ["DCR Aomi MCP", "/", "dcr"],
    ["extra-grant DCR Aomi MCP", "/", "dcr-extra-grant"],
    ["extra-grant CIMD Aomi MCP", "/", "cimd-extra-grant"],
    ["CIMD Aomi MCP", "/", "cimd"],
    ["CIMD private_key_jwt Aomi MCP", "/", "cimd-jwt"],
    // An agent's own MCP on the host, `/<publisher>/<name>`.
    ["DCR agent MCP", "/aomi/world", "dcr"],
    ["CIMD agent MCP", "/aomi/world", "cimd"],
  ])(
    "refreshes a grant for %s built from the advertised scopes",
    async (_name, path, strategy) => {
      const resource = new URL(path, !path.startsWith("/v1/") ? dedicatedOrigin : origin).href;
      const dcr = strategy.startsWith("dcr");
      const extraGrant = strategy.endsWith("extra-grant");
      const redirectUri =
        strategy === "cimd-extra-grant" ? hostedRedirectUri : localRedirectUri;
      const advertised = await protectedResourceMetadata(new URL(resource));
      expect(advertised.resource).toBe(resource);
      const scope = advertised.scopes.join(" ");
      expect(advertised.scopes).toContain("offline_access");

      let clientId =
        strategy === "cimd-extra-grant"
          ? extraGrantClientId
          : strategy === "cimd-jwt"
            ? jwtClientId
            : cimdClientId;
      if (dcr) {
        const registration = await jsonRequest("/oauth2/register", {
          client_name: `Aomi MCP client ${randomUUID()}`,
          token_endpoint_auth_method: "none",
          grant_types: [
            "authorization_code",
            "refresh_token",
            ...(extraGrant ? [JWT_BEARER_GRANT] : []),
          ],
          response_types: ["code"],
          redirect_uris: [redirectUri],
          application_type: "native",
          scope,
        });
        expect(registration.response.status).toBe(201);
        clientId = requiredString(registration.body, "client_id");
        // The response states what was registered, not what was asked for.
        expect(registration.body).toMatchObject({
          grant_types: ["authorization_code", "refresh_token"],
        });
      }

      if (extraGrant) {
        const unsupported = await formRequest("/oauth2/token", {
          client_id: clientId,
          grant_type: JWT_BEARER_GRANT,
          assertion: "not-a-valid-assertion",
          resource,
        });
        expect(unsupported.response.status).toBe(400);
        expect(unsupported.body.error).toBe("unsupported_grant_type");
      }

      const signedIn = await jsonRequest("/guest", {});
      expect(signedIn.response.status).toBe(200);
      const sessionCookie = responseCookie(signedIn.response);

      const verifier = "a".repeat(64);
      const withoutPkce = await getRequest(
        `/oauth2/authorize?${new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: "code",
          scope,
          resource,
        })}`,
        sessionCookie,
      );
      expect(withoutPkce.response.status).toBe(302);
      expect(
        new URL(
          withoutPkce.response.headers.get("location") ?? "",
          origin,
        ).searchParams.get("error"),
      ).toBe("invalid_request");

      {
        const stored = await pool.query(
          "select grant_types from ba_oauth_clients where client_id = $1",
          [clientId],
        );
        expect(stored.rows[0].grant_types).toEqual([
          "authorization_code",
          "refresh_token",
        ]);
      }

      if (strategy === "cimd-jwt") {
        // Also recover a client cached by an earlier failed ChatGPT connection.
        await pool.query(
          "delete from ba_oauth_client_resources where client_id = $1 and resource_id = $2",
          [clientId, resource],
        );
      }

      const askOnly = strategy === "dcr" && path === "/";
      const authorizeUrl = `/oauth2/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope,
        resource,
        state: "mcp-refresh-state",
        ...(askOnly ? { mode: "ask" } : {}),
        code_challenge: base64Url(
          createHash("sha256").update(verifier).digest(),
        ),
        code_challenge_method: "S256",
      })}`;
      const authorized = await getRequest(authorizeUrl, sessionCookie);
      expect(
        authorized.response.status,
        JSON.stringify({
          error: (authorized.body as Record<string, unknown>)?.error,
          description: (authorized.body as Record<string, unknown>)
            ?.error_description,
          fetches: fetchMetadata.mock.calls.length,
        }),
      ).toBe(302);
      let consentQuery = new URL(
        authorized.response.headers.get("location") ?? "",
        origin,
      );
      expect(consentQuery.pathname).toBe("/oauth/consent");

      const metadata = await jsonRequest(
        "/oauth2/public-client-prelogin",
        {
          client_id: clientId,
          oauth_query: consentQuery.searchParams.toString(),
        },
        sessionCookie,
      );
      expect(metadata.response.status).toBe(200);
      expect(metadata.body).toMatchObject({ client_id: clientId });

      // Allow clicked after the signed request expired is refused as
      // `invalid_signature`. The client can initiate another authorization.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60_000 });
      try {
        const late = await jsonRequest(
          "/oauth2/consent",
          { accept: true, oauth_query: consentQuery.search.slice(1), scope },
          sessionCookie,
        );
        expect(late.response.status).toBe(400);
        expect(late.body).toMatchObject({ error: "invalid_signature" });
        const restarted = await getRequest(authorizeUrl, sessionCookie);
        expect(restarted.response.status).toBe(302);
        consentQuery = new URL(
          restarted.response.headers.get("location") ?? "",
          origin,
        );
      } finally {
        vi.useRealTimers();
      }
      expect(consentQuery.pathname).toBe("/oauth/consent");

      const session = await getRequest("/get-session", sessionCookie);
      const owner = await getOrCreateAomiUserForBetterAuthSession({
        betterAuthUserId: requiredString(recordValue(session.body).user, "id"),
      });
      const switched = await jsonRequest("/oauth2/consent", {
        accept: true, oauth_query: consentQuery.search.slice(1), scope, expected_account_id: "another-account",
      }, sessionCookie);
      expect(switched.body).toEqual({ error: "account_changed" });
      if (askOnly) expect(consentQuery.searchParams.get("mode")).toBe("ask");
      if (path === "/aomi/world" || askOnly) {
        const blocked = await jsonRequest("/oauth2/consent", {
          accept: true, oauth_query: consentQuery.search.slice(1), scope,
        }, sessionCookie);
        expect(blocked.response.status).toBe(409);
        expect(blocked.body).toEqual({ error: "wallet_policy_required" });
        await pool.query(
          "insert into account_connections (user_id, key, agent_id, ask_only) values ($1, $2, $3, $4)",
          [owner.id, `oauth:${clientId}`, askOnly ? null : 90, askOnly],
        );
      }
      const consented = await jsonRequest(
        "/oauth2/consent",
        {
          accept: true,
          oauth_query: consentQuery.search.slice(1),
          expected_account_id: owner.id,
          scope: consentQuery.searchParams.get("scope") ?? "",
        },
        sessionCookie,
      );
      expect(consented.response.status).toBe(200);
      const code = new URL(
        requiredString(consented.body, "url"),
        origin,
      ).searchParams.get("code");
      expect(code).toEqual(expect.any(String));

      const exchange = {
        grant_type: "authorization_code",
        code: code!,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource,
      };
      posthogEvents.length = 0;
      // A client can write any cookie; it still speaks for no browser.
      const token = await tokenRequest(exchange, "aomi-analytics-consent=accepted");
      expect(token.response.status, JSON.stringify(token.body)).toBe(200);
      expect(posthogEvents).toEqual([]);
      // Without this the grant cannot outlive one access token.
      const refreshToken = requiredString(token.body, "refresh_token");
      expect(scopesOf(token.body)).toContain("offline_access");
      expect(accessTokenClaims(token.body)).toMatchObject({ aud: resource });
      if (path !== "/") {
        // The agent's resource was registered for the grant and binds it.
        const registered = await pool.query(
          "select allowed_scopes from ba_oauth_resources where identifier = $1",
          [resource],
        );
        expect(registered.rows).toHaveLength(1);
      }

      // Codex follows RFC 8707 and does not repeat `resource` on refresh; the
      // grant's stored binding is what has to carry the audience through.
      const refreshed = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      });
      expect(refreshed.response.status).toBe(200);
      expect(accessTokenClaims(refreshed.body)).toMatchObject({
        aud: resource,
      });
      expect(scopesOf(refreshed.body)).toEqual(scopesOf(token.body));
      // Rotation has to hand back a usable successor, or the next expiry ends
      // the session just as surely as no refresh token at all.
      const successor = requiredString(refreshed.body, "refresh_token");
      expect(successor).not.toBe(refreshToken);
      // Every Claude Code process on a box reads one credentials file, so a
      // second one refreshes with the token the first just rotated. Inside the
      // reuse window that replays the first answer; read as theft, it deleted
      // the client's whole refresh family and signed every process out.
      const replayed = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      });
      expect(replayed.response.status, JSON.stringify(replayed.body)).toBe(200);
      expect(requiredString(replayed.body, "refresh_token")).toBe(successor);
      const next = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: successor,
        client_id: clientId,
      });
      expect(next.response.status, JSON.stringify(next.body)).toBe(200);
      const latest = requiredString(next.body, "refresh_token");
      const wrongAudience = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: latest,
        client_id: clientId,
        // Another resource this server hosts: a grant never moves to it. For
        // an agent's grant that includes the one Aomi MCP at the host root.
        resource: path === "/" ? `${origin}/v1/agent` : `${dedicatedOrigin}/`,
      });
      expect(wrongAudience.response.status).toBe(400);
      // A DCR client is held to its one resource by the edge; a CIMD client may
      // hold several MCP resources, so Better Auth refuses the refresh token
      // its grant does not cover. Either way the audience never moves.
      expect(wrongAudience.body.error).toBe("invalid_target");

      if (strategy === "cimd-jwt") {
        const unauthenticated = await formRequest("/oauth2/token", {
          grant_type: "refresh_token",
          refresh_token: latest,
          client_id: clientId,
        });
        expect(unauthenticated.response.status).not.toBe(200);
        expect(unauthenticated.body).toMatchObject({ error: "invalid_client" });
      }

      // The grant refreshes past the old 30-day lifetime, and signing out of
      // the session that granted it ends it.
      const refresh = (refresh_token: string) =>
        tokenRequest({ grant_type: "refresh_token", refresh_token, client_id: clientId });
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 24 * 60 * 60_000 });
      const late = await refresh(latest).finally(() => vi.useRealTimers());
      expect(late.response.status, JSON.stringify(late.body)).toBe(200);
      await jsonRequest("/sign-out", {}, sessionCookie);
      const signedOut = await refresh(requiredString(late.body, "refresh_token"));
      expect(signedOut.body).toMatchObject({ error: "invalid_grant" });

      async function tokenRequest(body: Record<string, string>, cookie?: string) {
        const assertion =
          strategy === "cimd-jwt"
            ? {
                client_assertion_type:
                  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
                client_assertion: await new SignJWT({})
                  .setProtectedHeader({ alg: "RS256", kid: "chatgpt-test" })
                  .setIssuer(clientId)
                  .setSubject(clientId)
                  .setAudience(`${origin}/api/auth/oauth2/token`)
                  .setIssuedAt()
                  .setExpirationTime("2m")
                  .setJti(randomUUID())
                  .sign(clientKey),
              }
            : {};
        return formRequest("/oauth2/token", { ...body, ...assertion }, cookie ? { cookie } : {});
      }
    },
  );

  it("advertises no portal /v1/mcp resource once the MCP host is configured", async () => {
    const response = await route.GET(
      new Request(`${origin}/.well-known/oauth-protected-resource/v1/mcp`),
    );
    expect(response.status).toBe(404);
  });

  async function protectedResourceMetadata(resource: URL) {
    const response = await route.GET(
      new Request(`${resource.origin}/.well-known/oauth-protected-resource${resource.pathname === "/" ? "" : resource.pathname}`),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    return {
      resource: body.resource,
      scopes: (Array.isArray(body.scopes_supported)
        ? body.scopes_supported
        : []) as string[],
    };
  }
});

function scopesOf(body: unknown): string[] {
  return requiredString(body, "scope").split(" ").filter(Boolean);
}

function accessTokenClaims(body: unknown): Record<string, unknown> {
  const token = requiredString(body, "access_token");
  const [, payload] = token.split(".");
  if (!payload) throw new Error("access_token is not a JWT");
  return JSON.parse(
    Buffer.from(
      payload.replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8"),
  ) as Record<string, unknown>;
}

function base64Url(value: Buffer): string {
  return value
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function withSearchPath(databaseUrl: string, schema: string): string {
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-csearch_path=${schema}`);
  return url.toString();
}
