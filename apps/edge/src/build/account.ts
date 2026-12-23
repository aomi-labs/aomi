import { EdgeError } from "../kernel/errors";
import type { Route } from "@aomi-labs/account/policy";
import { portalContext } from "../portal/context";
import { handlePortalRequest, served } from "../portal/routes";
import type { BuildContext } from "./context";

const DRAFT = /^\/api\/account\/package-drafts(?:\/[^/]+(?:\/revisions\/[1-9]\d*\/bundle)?)?$/;
const AUTH = /^\/api\/auth\/(?:get-session|sign-out|guest|(?:siwe|siws)\/(?:nonce|verify))$/;
const CHAT = /^\/v1\/agent\/(?:chat(?:\/[^/]+(?:\/(?:stream|interrupt|steer|actions\/[^/]+\/result))?)?|sessions(?:\/[^/]+)?)$/;

/** Only the account/chat surfaces used by Create; the Build control plane remains separate. */
export function isBuildAccountPath(path: string): boolean {
  return AUTH.test(path) || CHAT.test(path) || DRAFT.test(path) || path === "/v1/account" || path === "/api/thread/models";
}

const draftRead: Route = {
  path: DRAFT,
  operation: "package_drafts.read",
  to: "backend",
  methods: { GET: { capability: "settings" } },
};

export async function buildAccountRequest(request: Request, ctx: BuildContext): Promise<Response> {
  if (new URL(request.url).pathname === "/v1/account" && request.method !== "GET")
    return new Response(null, { status: 405, headers: { allow: "GET" } });
  const origin = request.headers.get("origin");
  if (origin && origin !== ctx.buildOrigin) throw new EdgeError(403, "origin_not_allowed");
  const account = portalContext(request, ctx.env, ctx.fetchImpl, undefined, false, ctx.now, "build")!;
  // Reuse account principal validation and backend assertions, including widget
  // origin binding. GitHub session cookies never identify an Aomi account.
  return DRAFT.test(new URL(request.url).pathname)
    ? served([draftRead], request, account)
    : handlePortalRequest(request, account);
}
