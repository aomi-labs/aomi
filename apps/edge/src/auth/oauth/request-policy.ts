import {
  aomiOAuthResourcePolicy,
  bindAomiPublicClientResource,
  aomiOAuthResources,
  agentMcpName,
  narrowScopesForAomiResource,
  validateAomiResourceScopes,
} from "@aomi-labs/account/better-auth";
import { registerAgentMcpResource } from "./agent-mcp-resource";

type OAuthError =
  | "invalid_client_metadata"
  | "invalid_redirect_uri"
  | "invalid_request"
  | "invalid_scope"
  | "invalid_target"
  | "unauthorized_client";

type RequestValues = {
  get(name: string): string | null;
  getAll(name: string): string[];
};

export type AomiOAuthPolicyResult =
  | { kind: "reject"; response: Response }
  | { kind: "continue"; request: Request };

/**
 * Aomi's public API grants are deliberately stricter than generic RFC 8707:
 * every grant has one exact resource and never mixes OIDC identity scopes into
 * an API token. Better Auth remains the protocol implementation; this guard is
 * the code-owned Aomi policy applied before its endpoint parser.
 *
 * Scopes are NARROWED to the requested resource rather than rejected for being
 * broader than it. MCP clients build their scope request from the
 * authorization server's `scopes_supported`, which necessarily spans every
 * resource this server hosts, so a client asking for one resource still asks
 * for the whole list — verified by capturing what Codex sends. Rejecting that
 * made MCP login impossible for both resources, and there is no single
 * advertised set that satisfies two resources whose scopes do not overlap.
 * RFC 6749 §3.3 lets the authorization server issue a narrower scope than was
 * requested, which is exactly the right answer here: the grant that gets minted
 * still carries only scopes valid for its one resource, so the boundary is
 * unchanged while the flow completes.
 */
export async function enforceAomiOAuthRequestPolicy(
  request: Request,
): Promise<AomiOAuthPolicyResult> {
  const path = new URL(request.url).pathname;
  if (request.method === "POST" && path.endsWith("/oauth2/register")) {
    const registration = await enforceAomiRegistration(request);
    return registration instanceof Response
      ? reject(registration)
      : proceed(registration);
  }

  const isAuthorize =
    request.method === "GET" && path.endsWith("/oauth2/authorize");
  const isDevice = request.method === "POST" && path.endsWith("/device/code");
  const isToken = request.method === "POST" && path.endsWith("/oauth2/token");
  if (!isAuthorize && !isDevice && !isToken) return proceed(request);

  const values = isAuthorize
    ? new URL(request.url).searchParams
    : await formValues(request);
  if (!values) {
    return reject(oauthError("invalid_request", "Malformed OAuth request"));
  }

  const resources = values.getAll("resource").filter(Boolean);
  const scopes = splitScopes(values.get("scope"));
  // Device grants are the CLI's: its `/v1` REST scopes, at login or when a
  // command needs more. Anything else is refused, never narrowed.
  if (isDevice) {
    const cli = aomiOAuthResourcePolicy(
      aomiOAuthResources().apiRest,
    )?.grantableScopes;
    if (scopes.some((scope) => !cli?.includes(scope)))
      return reject(
        oauthError(
          "invalid_scope",
          "Device grants carry only the CLI's scopes",
        ),
      );
  }
  const oidcOnly =
    resources.length === 0 &&
    scopes.includes("openid") &&
    scopes.every((scope) =>
      ["openid", "profile", "email", "offline_access"].includes(scope),
    );

  // A refresh grant inherits the resource that was bound when it was issued.
  // Codex follows RFC 8707 and does not repeat `resource` on refresh, so let
  // Better Auth resolve that stored binding instead of rejecting the request.
  if (
    isToken &&
    values.get("grant_type") === "refresh_token" &&
    resources.length === 0
  ) {
    return proceed(request);
  }

  // OIDC-only authorization is a separate use case. Token callers make that
  // intent explicit with scope so an omitted Aomi resource cannot be confused
  // with an identity-only exchange.
  if (oidcOnly) return proceed(request);
  if (resources.length !== 1) {
    return reject(
      oauthError(
        "invalid_target",
        "Exactly one Aomi resource parameter is required",
      ),
    );
  }
  if (!aomiOAuthResourcePolicy(resources[0])) {
    return reject(oauthError("invalid_target", "Unknown Aomi resource"));
  }
  // An agent-locked MCP resource exists only while its agent is active.
  if (
    agentMcpName(resources[0]) &&
    !(await registerAgentMcpResource(resources[0]))
  ) {
    return reject(oauthError("invalid_target", "Unknown Aomi agent"));
  }
  const clientId = values.get("client_id")?.trim();
  if (clientId) {
    const binding = await bindAomiPublicClientResource({
      clientId,
      resource: resources[0],
    });
    if (binding === "resource_conflict") {
      return reject(
        oauthError(
          "invalid_target",
          "OAuth client is bound to another Aomi resource",
        ),
      );
    }
  }
  if ((isAuthorize || isDevice) && scopes.length === 0) {
    return reject(
      oauthError("invalid_scope", "Aomi resource scopes are required"),
    );
  }
  if (scopes.length === 0) return proceed(request);

  const narrowed = narrowScopesForAomiResource(resources[0], scopes);
  if (narrowed.length === 0) {
    return reject(
      oauthError("invalid_scope", "No scope is valid for this resource"),
    );
  }
  // Belt and braces: whatever survives narrowing must still satisfy the policy
  // outright, so a bug in the narrowing cannot widen a grant.
  const result = validateAomiResourceScopes(resources[0], narrowed);
  if (!result.ok) {
    return reject(
      oauthError(result.error, "Scopes are not valid for this resource"),
    );
  }
  // A prior grant for the same scopes may predate the Ask-only restriction.
  if (isAuthorize && values.getAll("mode").includes("ask")) {
    const url = new URL(request.url);
    const prompts = new Set(values.getAll("prompt").flatMap(splitScopes));
    if (prompts.has("none"))
      return reject(oauthError("invalid_request", "Ask-only requires interactive consent"));
    prompts.add("consent");
    url.searchParams.set("prompt", [...prompts].join(" "));
    request = new Request(url, { headers: request.headers });
  }
  if (narrowed.length === scopes.length) return proceed(request);
  return proceed(await withScope(request, isAuthorize, narrowed.join(" ")));
}

function reject(response: Response): AomiOAuthPolicyResult {
  return { kind: "reject", response };
}

function proceed(request: Request): AomiOAuthPolicyResult {
  return { kind: "continue", request };
}

/** Rebuild the request carrying the narrowed scope, query or form as needed. */
async function withScope(
  request: Request,
  isAuthorize: boolean,
  scope: string,
): Promise<Request> {
  // Build the replacement from explicit parts rather than cloning the original
  // init: carrying the source request's `signal` across constructors is
  // rejected outright by some runtimes.
  if (isAuthorize) {
    const url = new URL(request.url);
    url.searchParams.set("scope", scope);
    return new Request(url, {
      method: request.method,
      headers: request.headers,
    });
  }
  const form = new URLSearchParams(await request.clone().text());
  form.set("scope", scope);
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: form.toString(),
  });
}

/** The client_id in a token or revoke request body, form or JSON. */
export async function oauthClientId(
  request: Request,
): Promise<string | undefined> {
  return (await formValues(request))?.get("client_id") ?? undefined;
}

/** The grant type and client of a token request, read without consuming it. */
export async function oauthGrant(
  request: Request,
): Promise<{ grantType?: string; clientId?: string }> {
  const values = await formValues(request);
  return {
    grantType: values?.get("grant_type") ?? undefined,
    clientId: values?.get("client_id") ?? undefined,
  };
}

export const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
/** The grants unauthenticated registration can hand to a public client. */
const REGISTRATION_GRANTS = new Set([
  "authorization_code",
  "refresh_token",
  DEVICE_CODE_GRANT,
]);

async function enforceAomiRegistration(
  request: Request,
): Promise<Request | Response> {
  const metadata = (await request
    .clone()
    .json()
    .catch(() => null)) as Record<string, unknown> | null;
  if (!metadata) {
    return oauthError("invalid_client_metadata", "Malformed client metadata");
  }
  const redirectUris = normalizeRegistrationRedirectUris(
    metadata.redirect_uris,
  );
  if (redirectUris instanceof Response) return redirectUris;
  if (redirectUris) metadata.redirect_uris = redirectUris;
  // MCP clients omit application_type, so Better Auth would register them as
  // web clients and refuse their http://localhost callbacks.
  if (
    metadata.application_type === undefined &&
    redirectUris?.some((uri) => !uri.startsWith("https:"))
  ) {
    metadata.application_type = "native";
  }
  if (metadata.token_endpoint_auth_method !== "none") {
    return oauthError(
      "invalid_client_metadata",
      "Unauthenticated registration is limited to public clients",
    );
  }
  // Declared grants are a request, not a contract: a client lists every grant
  // it can use with any server. Register the ones this endpoint offers and
  // ignore the rest (RFC 7591 §2 lets the server replace requested metadata);
  // the token endpoint still refuses any grant that was not registered.
  const grants = [...new Set(stringArray(metadata.grant_types))].filter(
    (grant) => REGISTRATION_GRANTS.has(grant),
  );
  if (Array.isArray(metadata.grant_types)) metadata.grant_types = grants;
  const authorizationCodeClient = exactStringSet(grants, [
    "authorization_code",
    "refresh_token",
  ]);
  const deviceCodeClient = exactStringSet(grants, [
    DEVICE_CODE_GRANT,
    "refresh_token",
  ]);
  if (!authorizationCodeClient && !deviceCodeClient) {
    return oauthError(
      "unauthorized_client",
      "Registration is limited to public authorization-code or device clients",
    );
  }
  const requestedResources = stringArray(metadata.resources);
  const resources = aomiOAuthResources();
  if (authorizationCodeClient) {
    // RFC 7591 does not define a resource field and real MCP clients omit it;
    // their one exact resource is enforced on authorize/token. If a client
    // declares one, it must be the one Aomi MCP or an active agent's MCP.
    // Better Auth's registration allowlist is static, so an agent's resource is
    // dropped here and bound at first authorize, like a client that declared none.
    const declared = requestedResources[0];
    const agentMcp = declared !== undefined && Boolean(agentMcpName(declared));
    if (
      requestedResources.length > 1 ||
      (declared !== undefined && !agentMcp && declared !== resources.mcp) ||
      (agentMcp && !(await registerAgentMcpResource(declared!)))
    ) {
      return oauthError(
        "invalid_target",
        "Authorization-code registration is limited to one MCP resource",
      );
    }
    if (agentMcp) delete metadata.resources;
    const responseTypes = stringArray(metadata.response_types);
    if (responseTypes.length > 0 && !exactStringSet(responseTypes, ["code"])) {
      return oauthError(
        "invalid_client_metadata",
        "Authorization-code registration only supports the code response type",
      );
    }
  } else if (
    requestedResources.length !== 1 ||
    ![
      resources.apiRest,
      resources.agentRest,
      resources.pipelineRest,
      resources.accountRest,
    ].includes(requestedResources[0] as typeof resources.agentRest)
  ) {
    return oauthError(
      "invalid_target",
      "Device registration requires exactly one REST resource",
    );
  }
  const scopes = splitScopes(
    typeof metadata.scope === "string" ? metadata.scope : null,
  );
  if (requestedResources.length === 1 && scopes.length > 0) {
    const validated = validateAomiResourceScopes(requestedResources[0], scopes);
    if (!validated.ok) {
      return oauthError(
        validated.error,
        authorizationCodeClient
          ? "Invalid MCP registration scopes"
          : "Invalid REST registration scopes",
      );
    }
  }
  return withJsonBody(request, metadata);
}

function exactStringSet(actual: string[], expected: string[]): boolean {
  return (
    actual.length === expected.length &&
    new Set(actual).size === actual.length &&
    expected.every((value) => actual.includes(value))
  );
}

/**
 * Store one canonical absolute representation for every registered redirect.
 * Better Auth remains responsible for client-type and scheme policy; this
 * boundary only rejects shapes that must never reach storage and removes URL
 * spelling differences before the provider performs exact/RFC 8252 matching.
 */
function normalizeRegistrationRedirectUris(
  value: unknown,
): string[] | Response | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    return oauthError(
      "invalid_redirect_uri",
      "redirect_uris must be a non-empty array of absolute URIs",
    );
  }

  const normalized: string[] = [];
  for (const candidate of value) {
    if (typeof candidate !== "string" || candidate.trim().length === 0) {
      return oauthError(
        "invalid_redirect_uri",
        "redirect_uris must contain only absolute URIs",
      );
    }
    const raw = candidate.trim();
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return oauthError(
        "invalid_redirect_uri",
        "redirect_uris must contain only absolute URIs",
      );
    }
    const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(raw)?.[1];
    if (
      url.username ||
      url.password ||
      authority?.includes("@") ||
      raw.includes("#")
    ) {
      return oauthError(
        "invalid_redirect_uri",
        "redirect URIs must not contain credentials or fragments",
      );
    }
    const canonical = url.toString();
    normalized.push(
      canonical.endsWith("?") ? canonical.slice(0, -1) : canonical,
    );
  }
  return [...new Set(normalized)];
}

async function formValues(request: Request): Promise<RequestValues | null> {
  const type = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (type.includes("application/x-www-form-urlencoded")) {
    return new URLSearchParams(await request.clone().text());
  }
  if (type.includes("application/json")) {
    const body = (await request
      .clone()
      .json()
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body) return null;
    return {
      get(name) {
        const value = body[name];
        return typeof value === "string" ? value : null;
      },
      getAll(name) {
        const value = body[name];
        if (typeof value === "string") return [value];
        return stringArray(value);
      },
    };
  }
  return null;
}

function withJsonBody(
  request: Request,
  body: Record<string, unknown>,
): Request {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: JSON.stringify(body),
  });
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function splitScopes(value: string | null): string[] {
  return (value ?? "").split(/\s+/).filter(Boolean);
}

function oauthError(error: OAuthError, errorDescription: string): Response {
  return Response.json(
    { error, error_description: errorDescription },
    { status: error === "unauthorized_client" ? 401 : 400 },
  );
}
