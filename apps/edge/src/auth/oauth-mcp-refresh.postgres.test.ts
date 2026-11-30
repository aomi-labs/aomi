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
    return realFetch(input, init);
  },
);
afterAll(() => vi.unstubAllGlobals());

import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";

const baseDatabaseUrl = process.env.AOMI_AUTH_TEST_DATABASE_URL?.trim();
const schemaName = `aomi_oauth_mcp_refresh_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = baseDatabaseUrl
  ? withSearchPath(baseDatabaseUrl, schemaName)
  : undefined;
const describePostgres = isLoopbackPostgres(baseDatabaseUrl)
  ? describe
  : describe.skip;
const origin = "http://localhost:3001";
const originalDatabaseUrl = process.env.DATABASE_URL;
const dedicatedOrigin = "https://mcp.example";
const originalMcpHost = process.env.AGENT_MCP_HOST;
const originalBetterAuthUrl = process.env.BETTER_AUTH_URL;

describePostgres("MCP grants keep a refresh token", () => {
  let pool: ReturnType<typeof import("@aomi-labs/account").getPool>;
  let route: ReturnType<typeof edgeRoute>;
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
    route = edgeRoute(origin);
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
  it.each([
    ["dedicated DCR Pipeline MCP", "/pipeline", "dcr"],
    ["dedicated CIMD Pipeline MCP", "/pipeline", "cimd-jwt"],
    ["dedicated DCR Agent MCP", "/", "dcr"],
    ["dedicated DCR root with Pipeline scopes", "/", "dcr-root-pipeline"],
    ["dedicated DCR root with Agent read scope", "/", "dcr-root-narrow"],
    ["dedicated CIMD Agent MCP", "/", "cimd-jwt"],
    ["DCR Agent MCP", "/v1/agent/mcp", "dcr"],
    ["DCR Pipeline MCP", "/v1/pipeline/mcp", "dcr"],
    ["extra-grant DCR Agent MCP", "/v1/agent/mcp", "dcr-extra-grant"],
    ["extra-grant DCR Pipeline MCP", "/v1/pipeline/mcp", "dcr-extra-grant"],
    ["extra-grant CIMD Agent MCP", "/v1/agent/mcp", "cimd-extra-grant"],
    ["extra-grant CIMD Pipeline MCP", "/v1/pipeline/mcp", "cimd-extra-grant"],
    ["CIMD Agent MCP", "/v1/agent/mcp", "cimd"],
    ["CIMD Pipeline MCP", "/v1/pipeline/mcp", "cimd"],
    ["CIMD private_key_jwt Agent MCP", "/v1/agent/mcp", "cimd-jwt"],
    ["CIMD private_key_jwt Pipeline MCP", "/v1/pipeline/mcp", "cimd-jwt"],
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
      const rootProfile = strategy.startsWith("dcr-root-");
      if (rootProfile) {
        expect(advertised.scopes).toEqual(
          expect.arrayContaining(["pipeline:catalog", "pipeline:execute"]),
        );
      }
      const scope =
        strategy === "dcr-root-pipeline"
          ? "mcp:agent pipeline:catalog pipeline:execute offline_access"
          : strategy === "dcr-root-narrow"
            ? "mcp:agent agent:read offline_access"
            : advertised.scopes.join(" ");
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
      if (rootProfile) {
        const userId = requiredString(recordValue(signedIn.body, "user"), "id");
        const updated = await pool.query(
          "update ba_users set is_anonymous=false where id=$1",
          [userId],
        );
        expect(updated.rowCount).toBe(1);
      }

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

      const authorized = await getRequest(
        `/oauth2/authorize?${new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: "code",
          scope,
          resource,
          state: "mcp-refresh-state",
          code_challenge: base64Url(
            createHash("sha256").update(verifier).digest(),
          ),
          code_challenge_method: "S256",
        })}`,
        sessionCookie,
      );
      expect(
        authorized.response.status,
        JSON.stringify({
          error: (authorized.body as Record<string, unknown>)?.error,
          description: (authorized.body as Record<string, unknown>)
            ?.error_description,
          fetches: fetchMetadata.mock.calls.length,
        }),
      ).toBe(302);
      const consentQuery = new URL(
        authorized.response.headers.get("location") ?? "",
        origin,
      );
      expect(consentQuery.pathname).toBe("/oauth/consent");

      const consented = await jsonRequest(
        "/oauth2/consent",
        {
          accept: true,
          oauth_query: consentQuery.search.slice(1),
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
      const token = await tokenRequest(exchange);
      expect(token.response.status).toBe(200);
      // Without this the grant cannot outlive one access token.
      const refreshToken = requiredString(token.body, "refresh_token");
      expect(scopesOf(token.body)).toContain("offline_access");
      const expectedClaims = {
        aud: resource,
        ...(rootProfile ? { "https://aomi.dev/principal_class": "user" } : {}),
      };
      const claims = accessTokenClaims(token.body);
      expect(claims).toMatchObject(expectedClaims);
      if (rootProfile) {
        const requestedScopes = scope.split(" ").sort();
        expect(scopesOf(token.body).sort()).toEqual(requestedScopes);
        expect(scopesOf(claims).sort()).toEqual(requestedScopes);
      }

      // Codex follows RFC 8707 and does not repeat `resource` on refresh; the
      // grant's stored binding is what has to carry the audience through.
      const refreshed = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      });
      expect(refreshed.response.status).toBe(200);
      expect(accessTokenClaims(refreshed.body)).toMatchObject(expectedClaims);
      expect(scopesOf(refreshed.body)).toEqual(scopesOf(token.body));
      // Rotation has to hand back a usable successor, or the next expiry ends
      // the session just as surely as no refresh token at all.
      expect(
        requiredString(refreshed.body, "refresh_token") === refreshToken,
      ).toBe(false);
      const wrongAudience = await tokenRequest({
        grant_type: "refresh_token",
        refresh_token: requiredString(refreshed.body, "refresh_token"),
        client_id: clientId,
        resource: `${origin}${path === "/v1/agent/mcp" ? "/v1/pipeline/mcp" : "/v1/agent/mcp"}`,
      });
      expect(wrongAudience.response.status).toBe(400);

      if (strategy === "cimd-jwt") {
        const unauthenticated = await formRequest("/oauth2/token", {
          grant_type: "refresh_token",
          refresh_token: requiredString(refreshed.body, "refresh_token"),
          client_id: clientId,
        });
        expect(unauthenticated.response.status).not.toBe(200);
        expect(unauthenticated.body).toMatchObject({ error: "invalid_client" });
      }

      async function tokenRequest(body: Record<string, string>) {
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
        return formRequest("/oauth2/token", { ...body, ...assertion });
      }
    },
  );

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

  async function jsonRequest(
    path: string,
    body: Record<string, unknown>,
    cookie?: string,
  ) {
    return dispatch(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
  }

  async function formRequest(path: string, body: Record<string, string>) {
    return dispatch(
      new Request(`${origin}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(body),
      }),
    );
  }

  async function getRequest(path: string, cookie: string) {
    return dispatch(
      new Request(`${origin}/api/auth${path}`, {
        headers: { cookie },
      }),
    );
  }

  async function dispatch(request: Request) {
    const response =
      request.method === "GET"
        ? await route.GET(request)
        : await route.POST(request);
    const body = (await response.json().catch(() => null)) as unknown;
    return { response, body };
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

function requiredString(value: unknown, key: string): string {
  const record = recordValue(value);
  const result = record[key];
  if (typeof result !== "string" || !result) {
    throw new Error(`missing_${key}`);
  }
  return result;
}

function recordValue(value: unknown, key?: string): Record<string, unknown> {
  const candidate =
    key && value && typeof value === "object"
      ? (value as Record<string, unknown>)[key]
      : value;
  if (!candidate || typeof candidate !== "object") {
    throw new Error(`missing_${key ?? "record"}`);
  }
  return candidate as Record<string, unknown>;
}

function responseCookie(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("missing_session_cookie");
  return setCookie.split(";", 1)[0] ?? "";
}

async function createAuthSchema(
  pool: ReturnType<typeof import("@aomi-labs/account").getPool>,
) {
  await pool.query(`
    create table if not exists users (
      id text primary key,
      username text unique,
      status text not null default 'active',
      created_at bigint not null,
      updated_at bigint not null
    );
    create table if not exists auth_providers (
      id bigserial primary key,
      user_id text not null references users (id) on delete cascade,
      provider text not null,
      issuer_environment text not null,
      tenant_id text not null,
      subject text,
      method text not null,
      value text not null,
      verified_at bigint,
      is_primary boolean not null default false,
      provider_metadata jsonb not null default '{}'::jsonb,
      created_at bigint not null,
      updated_at bigint not null
    );
    create unique index if not exists auth_provider_device_test_subject
      on auth_providers (provider, issuer_environment, tenant_id, subject)
      where subject is not null;
    create table if not exists ba_users (
      id text primary key,
      name text not null,
      email text not null unique,
      email_verified boolean not null,
      image text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      is_anonymous boolean
    );
    create table if not exists ba_sessions (
      id text primary key,
      expires_at timestamptz not null,
      token text not null unique,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null,
      ip_address text,
      user_agent text,
      user_id text not null references ba_users (id) on delete cascade
    );
    create table if not exists ba_accounts (
      id text primary key,
      account_id text not null,
      provider_id text not null,
      issuer text not null,
      user_id text not null references ba_users (id) on delete cascade,
      access_token text,
      refresh_token text,
      id_token text,
      access_token_expires_at timestamptz,
      refresh_token_expires_at timestamptz,
      scope text,
      password text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null
    );
    create table if not exists ba_verifications (
      id text primary key,
      identifier text not null,
      value text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists ba_wallet_addresses (
      id text primary key,
      user_id text not null references ba_users (id) on delete cascade,
      address text not null,
      chain_id integer not null,
      is_primary boolean not null,
      created_at timestamptz not null
    );
    create table if not exists ba_jwks (
      id text primary key,
      public_key text not null,
      private_key text not null,
      created_at timestamptz not null,
      expires_at timestamptz,
      alg text,
      crv text
    );
    create table if not exists ba_oauth_clients (
      id text primary key,
      client_id text not null unique,
      client_secret text,
      client_discovery_id text,
      disabled boolean,
      skip_consent boolean,
      enable_end_session boolean,
      subject_type text,
      scopes jsonb,
      client_credentials_scopes jsonb,
      user_id text references ba_users (id) on delete cascade,
      created_at timestamptz,
      updated_at timestamptz,
      name text,
      uri text,
      icon text,
      contacts jsonb,
      tos text,
      policy text,
      software_id text,
      software_version text,
      software_statement text,
      redirect_uris jsonb not null,
      post_logout_redirect_uris jsonb,
      backchannel_logout_uri text,
      backchannel_logout_session_required boolean,
      token_endpoint_auth_method text,
      application_type text,
      jwks text,
      jwks_uri text,
      grant_types jsonb,
      response_types jsonb,
      require_p_k_c_e boolean,
      dpop_bound_access_tokens boolean,
      reference_id text,
      metadata jsonb
    );
    create table if not exists ba_oauth_resources (
      id text primary key,
      identifier text not null unique,
      name text not null,
      access_token_ttl integer,
      refresh_token_ttl integer,
      signing_algorithm text,
      signing_key_id text,
      allowed_scopes jsonb,
      custom_claims jsonb,
      dpop_bound_access_tokens_required boolean,
      disabled boolean,
      created_at timestamptz,
      updated_at timestamptz,
      policy_version integer,
      metadata jsonb
    );
    create table if not exists ba_oauth_client_resources (
      id text primary key,
      client_id text not null references ba_oauth_clients (client_id) on delete cascade,
      resource_id text not null references ba_oauth_resources (identifier) on delete cascade,
      metadata jsonb,
      created_at timestamptz,
      unique (client_id, resource_id)
    );
    create table if not exists ba_oauth_refresh_tokens (
      id text primary key,
      token text not null unique,
      client_id text not null references ba_oauth_clients (client_id) on delete cascade,
      session_id text references ba_sessions (id) on delete set null,
      user_id text not null references ba_users (id) on delete cascade,
      reference_id text,
      authorization_code_id text,
      resources jsonb,
      requested_user_info_claims jsonb,
      expires_at timestamptz not null,
      created_at timestamptz not null,
      revoked timestamptz,
      rotated_at timestamptz,
      rotation_replay_response text,
      rotation_replay_expires_at timestamptz,
      auth_time timestamptz,
      confirmation jsonb,
      scopes jsonb not null
    );
    create table if not exists ba_oauth_access_tokens (
      id text primary key,
      token text not null unique,
      client_id text not null references ba_oauth_clients (client_id) on delete cascade,
      session_id text references ba_sessions (id) on delete set null,
      user_id text references ba_users (id) on delete cascade,
      reference_id text,
      authorization_code_id text,
      resources jsonb,
      requested_user_info_claims jsonb,
      refresh_id text references ba_oauth_refresh_tokens (id) on delete cascade,
      expires_at timestamptz not null,
      created_at timestamptz not null,
      revoked timestamptz,
      confirmation jsonb,
      scopes jsonb not null
    );
    create table if not exists ba_oauth_consents (
      id text primary key,
      client_id text not null references ba_oauth_clients (client_id) on delete cascade,
      user_id text references ba_users (id) on delete cascade,
      reference_id text,
      resources jsonb,
      requested_user_info_claims jsonb,
      scopes jsonb not null,
      created_at timestamptz not null,
      updated_at timestamptz not null
    );
    create table if not exists ba_oauth_client_assertions (
      id text primary key,
      expires_at timestamptz not null
    );
    create table if not exists ba_oauth_device_codes (
      id text primary key,
      device_code text not null unique,
      user_code text not null unique,
      user_id text,
      expires_at timestamptz not null,
      status text not null,
      last_polled_at timestamptz,
      polling_interval integer,
      client_id text,
      scope text,
      resources jsonb,
      oauth_client_id text
    );
  `);
}

function isLoopbackPostgres(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

function withSearchPath(databaseUrl: string, schema: string): string {
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-csearch_path=${schema}`);
  return url.toString();
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** The edge Worker as a portal host serves it, against this suite's database. */
function edgeRoute(origin: string, nodeEnv = "development") {
  const env = {
    ...process.env,
    NODE_ENV: nodeEnv,
    PORTAL_HOSTS: new URL(origin).host,
    PORTAL_UPSTREAM_ORIGIN: "http://pages.invalid",
  } as unknown as EdgeEnv;
  const route = (request: Request) => handleRequest(request, env, fetch);
  return { GET: route, POST: route };
}
