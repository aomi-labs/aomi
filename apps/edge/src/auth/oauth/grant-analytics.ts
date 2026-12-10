import { getPool } from "@aomi-labs/account";
import {
  analyticsClientName,
  recordAccountAnalytics,
  type AccountAnalyticsEventName,
} from "@aomi-labs/account/analytics";
import {
  AOMI_CANONICAL_USER_CLAIM,
  AOMI_PRINCIPAL_CLASS_CLAIM,
  hashOAuthClientId,
} from "@aomi-labs/account/better-auth";
import { resourcePolicy, type Resources } from "@aomi-labs/account/policy";

import { DEVICE_CODE_GRANT } from "./request-policy";

type Grant = { grantType?: string; clientId?: string };

/**
 * The funnel start for MCP and CLI users, who may never see a page we own: a
 * successful authorization-code grant to an MCP resource is `mcp_connected`,
 * a successful device grant is `cli_connected`. The account comes from the
 * access token Better Auth just issued; the client is the CIMD host or the
 * registered name as a bounded token. Refresh grants record nothing.
 */
export async function recordTokenGrant(
  grant: Grant,
  response: Response,
  resources: Resources,
): Promise<void> {
  try {
    if (!response.ok) return;
    const event = grantEvent(grant.grantType);
    if (!event) return;
    const body = (await response.clone().json().catch(() => null)) as {
      access_token?: unknown;
    } | null;
    const claims = jwtClaims(body?.access_token);
    const accountId = claims?.[AOMI_CANONICAL_USER_CLAIM];
    if (typeof accountId !== "string") return;
    // A client authenticating with Basic or private_key_jwt may leave
    // client_id out of the body; the token it was issued still names it.
    const clientId =
      grant.clientId ?? stringClaim(claims!.client_id) ?? stringClaim(claims!.azp);
    if (!clientId) return;
    const audience = Array.isArray(claims!.aud) ? claims!.aud[0] : claims!.aud;
    const kind =
      typeof audience === "string"
        ? (resourcePolicy(resources, false, audience)?.kind ?? "unknown")
        : "unknown";
    if (event === "mcp_connected" && kind !== "mcp" && kind !== "agentMcp") return;
    const issuedAt = typeof claims!.iat === "number" ? claims!.iat * 1000 : Date.now();
    const tokenId =
      typeof claims!.jti === "string" ? claims!.jti : String(issuedAt);
    recordAccountAnalytics({
      event,
      distinctId: accountId,
      dedupKey: `${event}:${hashOAuthClientId(clientId)}:${tokenId}`,
      timestamp: new Date(issuedAt),
      properties: {
        client: analyticsClientName(clientId, await registeredClientName(clientId)),
        client_id_hash: hashOAuthClientId(clientId),
        resource_kind: kind,
        principal_class:
          claims![AOMI_PRINCIPAL_CLASS_CLAIM] === "guest" ? "guest" : "user",
      },
    });
  } catch {
    // Analytics is best-effort and never changes a token response.
  }
}

function grantEvent(grantType: string | undefined): AccountAnalyticsEventName | null {
  if (grantType === "authorization_code") return "mcp_connected";
  if (grantType === DEVICE_CODE_GRANT) return "cli_connected";
  return null;
}

function stringClaim(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function jwtClaims(token: unknown): Record<string, unknown> | null {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const json = atob(parts[1]!.replaceAll("-", "+").replaceAll("_", "/"));
    const claims = JSON.parse(json) as unknown;
    return claims && typeof claims === "object"
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function registeredClientName(clientId: string): Promise<string | null> {
  if (clientId.startsWith("https://")) return null;
  const { rows } = await getPool().query<{ name: string | null }>(
    "select name from ba_oauth_clients where client_id = $1",
    [clientId],
  );
  return rows[0]?.name ?? null;
}
