import { EdgeError } from "../kernel/errors";
import type { Route } from "@aomi-labs/account/policy";
import { portalContext } from "../portal/context";
import { handlePortalRequest, served } from "../portal/routes";
import { bounded } from "./bounded";
import type { BuildContext } from "./context";

const DRAFT = /^\/api\/account\/package-drafts(?:\/[^/]+(?:\/revisions\/[1-9]\d*\/bundle)?)?$/;
const DELETE_DRAFT = /^\/api\/account\/package-drafts\/[^/]+\/at\/[1-9]\d*$/;
const AUTH = /^\/api\/auth\/(?:get-session|sign-out|guest|(?:siwe|siws)\/(?:nonce|verify))$/;
const CHAT = /^\/v1\/agent\/(?:chat(?:\/[^/]+(?:\/(?:stream|interrupt|steer|actions\/[^/]+\/result))?)?|sessions(?:\/[^/]+)?)$/;

/** Only the account/chat surfaces used by Create; the Build control plane remains separate. */
export function isBuildAccountPath(path: string): boolean {
  return AUTH.test(path) || CHAT.test(path) || DELETE_DRAFT.test(path) || DRAFT.test(path) || path === "/v1/account" || path === "/api/thread/models";
}

const draftRead: Route = {
  path: DRAFT,
  operation: "package_drafts.read",
  to: "backend",
  methods: { GET: { capability: "settings" } },
};

export async function buildAccountRequest(request: Request, ctx: BuildContext): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/v1/account" && request.method !== "GET")
    return new Response(null, { status: 405, headers: { allow: "GET" } });
  const origin = request.headers.get("origin");
  if (origin && origin !== ctx.buildOrigin) throw new EdgeError(403, "origin_not_allowed");
  if (path === "/v1/agent/chat" && request.method === "POST") {
    const body = await bounded(request, 1024 * 1024);
    let input;
    try { input = JSON.parse(await body.text()); } catch { throw new EdgeError(400, "invalid_chat"); }
    // Build can start and continue only its own target. The backend checks the
    // stored agent, authenticated account and turn grant independently.
    if (input?.agent !== "aomi/builder") throw new EdgeError(403, "wrong_agent");
    request = new Request(request, { body });
  }
  const account = portalContext(request, ctx.env, ctx.fetchImpl, undefined, false, ctx.now, "build")!;
  // The shared frame asks for account-wide history on mount. It mixes
  // domains, so Create uses its verified conversation index instead.
  if (path === "/v1/agent/sessions" && request.method === "GET")
    return Response.json({ sessions: [] }, { headers: { "cache-control": "no-store" } });
  // Reads, streams and follow-up writes omit the agent. Check the stored
  // domain under this account before exposing any session data.
  const existing = /^\/v1\/agent\/(?:chat|sessions)\/([^/]+)/.exec(path);
  if (existing && request.method !== "OPTIONS") {
    const url = new URL("/api/account/package-drafts", request.url);
    try { url.searchParams.set("thread_id", decodeURIComponent(existing[1]!)); }
    catch { throw new EdgeError(400, "invalid_session"); }
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.delete("content-type");
    const verified = await served([draftRead], new Request(url, { headers }), account);
    if (!verified.ok) return verified;
    await verified.body?.cancel();
  }
  // Reuse account principal validation and backend assertions, including widget
  // origin binding. GitHub session cookies never identify an Aomi account.
  if (DELETE_DRAFT.test(path)) {
    if (origin !== ctx.buildOrigin) throw new EdgeError(403, "origin_not_allowed");
    return served([{ path: DELETE_DRAFT, operation: "package_drafts.delete", to: "backend",
      methods: { DELETE: { capability: "settings" } } }], request, account);
  }
  return DRAFT.test(path)
    ? served([draftRead], request, account)
    : handlePortalRequest(request, account);
}
