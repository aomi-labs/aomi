import { EdgeError } from "../kernel/errors";
import type { Route } from "@aomi-labs/account/policy";
import { portalContext } from "../portal/context";
import { handlePortalRequest, served } from "../portal/routes";
import type { BuildContext } from "./context";

const DRAFT = /^\/api\/account\/package-drafts(?:\/[^/]+(?:\/revisions\/[1-9]\d*\/bundle)?)?$/;
const DELETE_DRAFT = /^\/api\/account\/package-drafts\/[^/]+\/at\/[1-9]\d*$/;

/**
 * What a chat on a Build page (Create, and Try it on an agent's or package's
 * page) asks of the signed-in Aomi account: sign-in, turns, its packages, its
 * transactions and the reads beside the composer. Settings, keys, wallet rules
 * and money stay on the Chat host.
 */
const CHAT: readonly RegExp[] = [
  /^\/api\/auth\/(?:get-session|sign-out|guest|(?:siwe|siws)\/(?:nonce|verify))$/,
  /^\/v1\/agent\/(?:chat|sessions)(?:\/.+)?$/,
  /^\/(?:v1|api)\/commits(?:\/.+)?$/,
  /^\/(?:v1|api)\/account\/packages(?:\/.+)?$/,
  /^\/v1\/account\/transaction-safety(?:\/threads\/[^/]+)?$/,
  /^\/api\/thread\/(?:catalog|models?|wallet|sim\/world)$/,
  /^\/api\/exec\/simulate$/,
  /^\/api\/tokens\/search$/,
];
/** The account itself, read only here. */
const READS = /^\/(?:api\/account(?:\/scheduled-intents)?|v1\/(?:account(?:\/(?:wallets|agent-wallets|connections|credits(?:\/methods)?))?|portfolio(?:\/(?:position|tokens))?|prices\/history))$/;

/** The account surfaces a Build page's chat uses; the Build control plane remains separate. */
export function isBuildAccountPath(path: string): boolean {
  return READS.test(path) || DRAFT.test(path) || DELETE_DRAFT.test(path) || CHAT.some((row) => row.test(path));
}

const draftRead: Route = {
  path: DRAFT,
  operation: "package_drafts.read",
  to: "backend",
  methods: { GET: { capability: "settings" } },
};

export async function buildAccountRequest(request: Request, ctx: BuildContext): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (READS.test(path) && request.method !== "GET")
    return new Response(null, { status: 405, headers: { allow: "GET" } });
  const origin = request.headers.get("origin");
  if (origin && origin !== ctx.buildOrigin) throw new EdgeError(403, "origin_not_allowed");
  // Reuse account principal validation and backend assertions, including widget
  // origin binding. GitHub session cookies never identify an Aomi account, and
  // the backend holds every thread to its own account and agent.
  const account = portalContext(request, ctx.env, ctx.fetchImpl, undefined, false, ctx.now, "build")!;
  // The shared frame asks for account-wide history on mount. A Build page shows
  // only the chats started on it.
  if (path === "/v1/agent/sessions" && request.method === "GET")
    return Response.json({ sessions: [] }, { headers: { "cache-control": "no-store" } });
  if (DELETE_DRAFT.test(path)) {
    if (origin !== ctx.buildOrigin) throw new EdgeError(403, "origin_not_allowed");
    return served([{ path: DELETE_DRAFT, operation: "package_drafts.delete", to: "backend",
      methods: { DELETE: { capability: "settings" } } }], request, account);
  }
  return DRAFT.test(path)
    ? served([draftRead], request, account)
    : handlePortalRequest(request, account);
}
