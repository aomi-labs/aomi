import { getPool } from "@aomi-labs/account";
import {
  BETTER_AUTH_OAUTH_PROVIDER_VERSION,
  handleWalletAuthRequest,
  aomiOAuthResources,
  agentMcpName,
  guestScopesForAomiResource,
  hashOAuthClientId,
  listManagedWidgetOrigins,
  oauthRedirectFailureDiagnostics,
} from "@aomi-labs/account/better-auth";

import { config } from "../kernel/config";
import { observedOrigin, openWidget, preflight, publicRead, withCors } from "../kernel/cors";
import type { PortalContext } from "../portal/context";
import { isManagedWidgetClientOrigin } from "../portal/principal";
import { recordTokenGrant } from "./oauth/grant-analytics";
import {
  enforceAomiOAuthRequestPolicy,
  oauthClientId,
  oauthGrant,
} from "./oauth/request-policy";

const MANAGED_CLIENT_HEADERS = new Set([
  "authorization",
  "content-type",
  "dpop",
  "idempotency-key",
  "last-event-id",
  "payment-signature",
  "x-session-id",
  "x-thread-id",
]);

const isGrantEndpoint = (path: string) =>
  ["/oauth2/token", "/oauth2/revoke"].some((suffix) => path.endsWith(suffix));

/**
 * Better Auth under /api/auth, behind Aomi's OAuth request policy. A
 * registered partner widget may call the token endpoints from the origins it
 * registered, and only those.
 */
export async function handleBetterAuth(request: Request, ctx: PortalContext): Promise<Response> {
  if (request.method === "OPTIONS") return authPreflight(request, ctx);
  const started = Date.now();
  const auth = ctx.auth();
  const path = new URL(request.url).pathname;
  const isBrowserGrantEndpoint = isGrantEndpoint(path);
  if (isBrowserGrantEndpoint) {
    // DPoP binds to the configured public endpoint, never the transport host.
    const publicUrl = new URL(aomiOAuthResources().portalOrigin);
    publicUrl.pathname = path;
    publicUrl.search = new URL(request.url).search;
    request = new Request(publicUrl, request);
  }
  const origin = request.headers.get("origin");
  const crossOrigin =
    origin !== null && origin !== ctx.portalOrigin;
  const browserClientId =
    isBrowserGrantEndpoint && crossOrigin
      ? await oauthClientId(request)
      : undefined;
  if (
    isBrowserGrantEndpoint &&
    crossOrigin &&
    !(await isManagedWidgetClientOrigin(origin, browserClientId))
  ) {
    return Response.json({ error: "origin_not_allowed" }, { status: 403 });
  }
  const grant =
    request.method === "POST" && path.endsWith("/oauth2/token")
      ? await oauthGrant(request)
      : undefined;
  const policy = await enforceAomiOAuthRequestPolicy(request);
  if (policy.kind === "reject") return observed(policy.response);
  request = policy.request;
  if (request.method === "POST" && path.endsWith("/oauth2/consent")) {
    const session = await auth.api.getSession({ headers: request.headers });
    const body = await request.clone().json().catch(() => null) as Record<string, unknown> | null;
    const oauthQuery = typeof body?.oauth_query === "string" ? new URLSearchParams(body.oauth_query) : null;
    if (!oauthQuery || typeof body?.accept !== "boolean")
      return observed(Response.json({ error: "invalid_request" }, { status: 400 }));
    if (body.expected_account_id !== undefined) {
      const match = session && typeof body.expected_account_id === "string" &&
        await getPool().query(
          `select 1 from auth_providers where provider = 'betterauth'
             and issuer_environment = 'aomi' and tenant_id = 'portal'
             and subject = $1 and user_id = $2`,
          [session.user.id, body.expected_account_id],
        );
      if (!match || !match.rows.length)
        return observed(Response.json({ error: "account_changed" }, { status: 409 }));
    }
    const consentResources = oauthQuery.getAll("resource");
    // Only the persisted restrictions for this account and client count.
    // Better Auth still verifies the signed request before issuing a code.
    if (session && body.accept) {
      const agent = consentResources.map((resource) => agentMcpName(resource)).find(Boolean);
      const ask = oauthQuery.getAll("mode").includes("ask");
      if (agent || ask) {
        const clientId = oauthQuery.get("client_id");
        const check = await auth.handler(new Request(new URL("/api/auth/oauth2/public-client-prelogin", request.url), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ client_id: clientId, oauth_query: body.oauth_query }),
        }));
        if (!check.ok) return observed(check);
        if (oauthQuery.getAll("client_id").length !== 1 || consentResources.length > 1)
          return observed(Response.json({ error: "invalid_request" }, { status: 400 }));
        const { rows } = await getPool().query(
          `select 1 from account_connections c
             join auth_providers p on p.user_id = c.user_id
             left join agents a on a.id = c.agent_id
            where p.provider = 'betterauth' and p.issuer_environment = 'aomi'
              and p.tenant_id = 'portal' and p.subject = $1 and c.key = $2
              and ($3::text is null or a.publisher || '/' || a.name = $3)
              and (not $4::boolean or c.ask_only)`,
          [session.user.id, `oauth:${clientId}`, agent ?? null, ask],
        );
        if (!rows.length)
          return observed(Response.json({ error: "wallet_policy_required" }, { status: 409 }));
      }
    }
    if (session?.user.isAnonymous === true) {
      const requested = String(body.scope ?? "")
        .split(/\s+/)
        .filter(Boolean);
      if (requested.length === 0) {
        return Response.json(
          {
            error: "invalid_request",
            error_description:
              "Guest consent must explicitly select its bounded scopes",
          },
          { status: 400 },
        );
      }
      const oidcOnly =
        consentResources.length === 0 &&
        requested.includes("openid") &&
        requested.every((scope) =>
          ["openid", "profile", "email", "offline_access"].includes(scope),
        );
      if (oidcOnly) {
        // Identity-only consent is intentionally separate from Aomi resource
        // grants and remains governed by Better Auth's signed OAuth query.
      } else {
        if (consentResources.length !== 1) {
          return Response.json(
            {
              error: "invalid_target",
              error_description: "Guest consent requires one signed resource",
            },
            { status: 400 },
          );
        }
        const resource = consentResources[0];
        const bounded = guestScopesForAomiResource(resource, requested);
        if (bounded.length === 0) {
          return Response.json(
            {
              error: "invalid_scope",
              error_description: "No guest-safe scope selected",
            },
            { status: 400 },
          );
        }
        request = new Request(request, {
          body: JSON.stringify({ ...body, scope: bounded.join(" ") }),
        });
      }
    }
  }
  let response =
    request.method === "POST" && /\/siw(?:e|s)\/(?:nonce|verify)$/.test(path)
      ? await handleWalletAuthRequest(auth, request)
      : await auth.handler(request);
  if (request.method === "GET" && path.endsWith("/jwks"))
    response = withCors(publicRead(), request, response, config(ctx.env));
  // Cross-origin token responses go only to the origin bound to that client
  // (checked above), so the grant can be read there.
  if (isBrowserGrantEndpoint && crossOrigin)
    response = withCors(openWidget(["POST"]), request, response, config(ctx.env));
  if (
    request.method === "GET" &&
    path.endsWith("/oauth2/authorize") &&
    ["invalid_redirect", "invalid_request"].includes(
      (await oauthResponseError(response)) ?? "",
    ) &&
    new URL(request.url).searchParams.has("client_id") &&
    new URL(request.url).searchParams.has("redirect_uri")
  ) {
    await observeOAuthRedirectFailure(request, ctx.env.CF_VERSION_METADATA?.id ?? "local");
  }
  // Better Auth answers an unexpected throw with an empty 500. Clients get
  // RFC 6749's `server_error` instead; the cause is in the Worker log.
  if (
    response.status >= 500 &&
    (response.body === null || (await response.clone().text()).trim() === "")
  ) {
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-type");
    response = Response.json(
      {
        error: "server_error",
        error_description: "The authorization server failed. Try again later.",
      },
      { status: response.status, headers },
    );
  }
  if (grant) await recordTokenGrant(grant, response, ctx.resources);
  return observed(response);

  async function observed(response: Response) {
    if (isObservedOAuthPath(path)) {
      console.info("better_auth_oauth_endpoint", {
        ...(grant && response.status >= 400 && response.status < 500 && {
          oauthError: await tokenErrorCode(response),
        }),
        durationMs: Date.now() - started,
        ...(grant && {
          grant: grant.grantType === "refresh_token" ? "refresh"
            : grant.grantType === "authorization_code" ? "exchange" : "other",
        }),
        endpoint: path.slice(path.lastIndexOf("/api/auth") + "/api/auth".length),
        method: request.method,
        resultClass:
          response.status < 400
            ? "success"
            : response.status < 500
              ? "client_error"
              : "server_error",
        status: response.status,
      });
    }
    return response;
  }
}

// Descriptions and arbitrary error strings can echo credentials.
async function tokenErrorCode(response: Response): Promise<string> {
  const body = await response.clone().json().catch(() => null) as { error?: unknown } | null;
  const code = body?.error;
  return typeof code === "string" && [
    "invalid_grant", "invalid_client", "invalid_scope", "invalid_target",
    "invalid_request", "unsupported_grant_type",
  ].includes(code) ? code : "other";
}

async function observeOAuthRedirectFailure(request: Request, deploymentSha: string): Promise<void> {
  const query = new URL(request.url).searchParams;
  const clientId = query.get("client_id") ?? "";
  const redirectUri = query.get("redirect_uri") ?? "";
  try {
    console.warn("better_auth_oauth_redirect_rejected", {
      ...(await oauthRedirectFailureDiagnostics(clientId, redirectUri)),
      betterAuthVersion: BETTER_AUTH_OAUTH_PROVIDER_VERSION,
      deploymentSha,
      diagnosticsAvailable: true,
    });
  } catch {
    console.warn("better_auth_oauth_redirect_rejected", {
      clientIdHash: hashOAuthClientId(clientId),
      betterAuthVersion: BETTER_AUTH_OAUTH_PROVIDER_VERSION,
      deploymentSha,
      diagnosticsAvailable: false,
    });
  }
}

async function oauthResponseError(response: Response): Promise<string | null> {
  const location = response.headers.get("location");
  if (location) {
    try {
      return new URL(location, "https://oauth.invalid").searchParams.get(
        "error",
      );
    } catch {
      return null;
    }
  }
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { url?: unknown } | null;
  if (typeof body?.url !== "string") return null;
  try {
    return new URL(body.url, "https://oauth.invalid").searchParams.get("error");
  } catch {
    return null;
  }
}

function isObservedOAuthPath(path: string): boolean {
  return ["/oauth2/", "/device/", "/jwks"].some((part) => path.includes(part));
}

async function authPreflight(request: Request, ctx: PortalContext): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path.endsWith("/jwks")) return preflight(publicRead(), request, config(ctx.env));
  if (!isGrantEndpoint(path)) return new Response(null, { status: 204 });
  const origin = observedOrigin(request);
  if (!origin || !(await listManagedWidgetOrigins()).includes(origin))
    return Response.json({ error: "origin_not_allowed" }, { status: 403 });
  const requested = (request.headers.get("access-control-request-headers") ?? "")
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);
  if (requested.some((header) => !MANAGED_CLIENT_HEADERS.has(header)))
    return Response.json({ error: "headers_not_allowed" }, { status: 403 });
  return preflight(openWidget(["POST"]), request, config(ctx.env));
}
