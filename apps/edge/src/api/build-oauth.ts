import { MCP_TOOL_SCOPES } from "@aomi-labs/account/policy";
import { isOAuthCredential } from "@aomi-labs/account/principal";
import { proxy } from "../kernel/proxy";
import type { PortalContext } from "../portal/context";
import {
  authorize,
  PrincipalError,
  resolvePrincipal,
  scopesOn,
} from "../portal/principal";
import { checkoutBudget, scopedBearer } from "../portal/routes";
import type { Route } from "./routes";

/** Capability bearers are opaque, including any dots. They belong to api-server. */
export function presentsOAuth(request: Request) {
  return (
    isOAuthCredential(request) &&
    !/^bearer\s+r?cap_/i.test(
      request.headers.get("authorization")?.trim() ?? "",
    )
  );
}

export async function forwardBuildOAuth(
  request: Request,
  route: Route,
  tool: NonNullable<Route["buildTool"]>,
  ctx: PortalContext,
) {
  const resource = ctx.resources.pipelineRest;
  const spending = tool === "aomi_retrieve" || tool === "aomi_commit";
  const scopes: string[] = [MCP_TOOL_SCOPES[tool] ?? "aomi:read"];
  if (request.headers.has("payment-signature")) scopes.push("payments:submit");
  const need = { resource, scopes };
  const principal = await resolvePrincipal(request, need, ctx);
  if (principal.kind !== "oauth" || principal.guest || !principal.clientId)
    throw new PrincipalError(401, "invalid_token");
  const granted = authorize(principal, need, ctx);
  // A run needs only `aomi:read`. The backend runs a tool that writes only for `aomi:execute`, so forward it when held.
  if (tool === "run_code" && scopesOn(principal, resource, ctx).includes("aomi:execute"))
    granted.push("aomi:execute");
  const set = spending ? checkoutBudget(principal, scopes) : undefined;
  // api-server keys the budget by account and client when grant_id is absent.
  // An access-token jti changes on refresh and must not reset the daily limit.
  const bearer = await scopedBearer(
    ctx,
    request,
    principal,
    granted,
    resource,
    "agent",
  );
  return proxy(request, route.targets, {
    fetchImpl: ctx.fetchImpl,
    headers: route.headers,
    forwarded: true,
    bearer,
    set,
  });
}
