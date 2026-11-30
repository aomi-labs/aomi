import { clientIp } from "@aomi-labs/account/rate-limit";
import { edgeService } from "../identity";
import { config } from "../kernel/config";
import { EdgeError } from "../kernel/errors";
import { openWidget, preflight, withCors } from "../kernel/cors";
import { proxy } from "../kernel/proxy";
import type { PortalContext } from "../portal/context";
import { AGENT_API_HEADERS } from "../portal/headers";
import { PrincipalError, resolvePrincipal } from "../portal/principal";
import { portalError } from "../portal/errors";
import { boundedBytes, PRIVATE_HEADERS } from "./artifacts";
import { buildContext, isRecord, keyedId, lookupBuild, storeBuild } from "./builds";

const READ = ["mcp", "aomi:read"];
const WRITE = ["mcp", "aomi:write"];
const PUBLIC = new Set(["aomi_search", "aomi_describe", "aomi_run", "aomi_task"]);
const PUBLIC_METHODS = new Set(["initialize", "server/discover", "tools/list", "ping", "notifications/initialized"]);
const EMPTY = Object.freeze({}) as Record<string, unknown>;

function required(name: unknown, args: Record<string, unknown>, privateTask: boolean): string[] {
  if (typeof name !== "string") throw new EdgeError(400, "invalid_mcp_tool");
  if (PUBLIC.has(name)) return [];
  if (privateTask && ["aomi_read", "aomi_wait", "aomi_stop"].includes(name)) return [];
  if (privateTask && name === "aomi_list" && args.kind === "tasks") return [];
  if (["aomi_read", "aomi_wait", "aomi_list", "aomi_policy"].includes(name)) return READ;
  if (["aomi_chat", "aomi_stop", "aomi_commit", "aomi_approve", "aomi_policy_change"].includes(name)) return WRITE;
  throw new EdgeError(400, "unknown_mcp_tool");
}

function signIn(request: Request, id: unknown, scopes: string[]): Response {
  const origin = new URL(request.url).origin;
  const challenge = 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource", scope="' + scopes.join(" ") + '"';
  const help = origin + "/connect";
  // The CLI transports expose a 401 as a re-authentication action. Other
  // clients receive the actionable tool result directly, including the link.
  const nativeChallenge = /(?:codex|claude-code|claude-cli)/i.test(request.headers.get("user-agent") ?? "");
  return Response.json({ jsonrpc: "2.0", id, result: {
    isError: true, content: [{ type: "text", text: "Sign in to Aomi in your MCP client, then retry this call. " + help }],
    _meta: { "mcp/www_authenticate": [challenge] },
  } }, { status: nativeChallenge ? 401 : 200, headers: { ...PRIVATE_HEADERS, "www-authenticate": challenge } });
}

/** Anonymous preparation may return chain bytes in arbitrary DSL values, step
 * logs and provider messages. Only project typed, independently bounded facts. */
const SIMULATION_STATUS = new Set(["passed", "failed", "unavailable"]);
const BUILD_BLOCKERS = new Set(["plan_failed", "no_build", "simulation_required", "simulation_did_not_pass"]);

function safeBuildFacts(output: Record<string, unknown>): Record<string, unknown> {
  const preview: Record<string, unknown> = {};
  if (output.family === "evm" || output.family === "svm") preview.family = output.family;
  if (typeof output.commit_ready === "boolean") preview.commit_ready = output.commit_ready;
  if (Array.isArray(output.steps)) preview.step_count = output.steps.length;
  if (Array.isArray(output.blockers)) {
    preview.blockers = [...new Set(output.blockers.filter((item) => typeof item === "string" && BUILD_BLOCKERS.has(item)))];
  }
  if (isRecord(output.simulation)) {
    const simulation: Record<string, unknown> = {};
    const status = output.simulation.status;
    if (typeof status === "string" && SIMULATION_STATUS.has(status)) simulation.status = status;
    for (const field of ["gas", "gas_used", "compute_units", "cu", "failing_ix"]) {
      const number = output.simulation[field];
      if ((typeof number === "number" && Number.isSafeInteger(number) && number >= 0) ||
          (typeof number === "string" && /^[0-9]{1,32}$/.test(number))) simulation[field] = number;
    }
    if (typeof output.simulation.success === "boolean") simulation.success = output.simulation.success;
    preview.simulation = simulation;
  }
  return preview;
}

function decodePayment(encoded: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    if (isRecord(value)) return value;
  } catch { /* Upstream returned an unrecognizable payment envelope. */ }
  throw new EdgeError(502, "invalid_payment_envelope");
}

export function connectionHelp(request: Request): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  return new Response(request.method === "HEAD" ? null : "Sign in to Aomi with the client that made the request. In Claude Code run claude mcp login <server-name>. In Codex run codex mcp login <server-name>. In Claude, open Settings → Connectors and connect the Aomi server. Return to the same conversation and retry the original call.\n", {
    headers: { ...PRIVATE_HEADERS, "content-type": "text/plain; charset=utf-8" },
  });
}

async function dispatch(request: Request, ctx: PortalContext): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST, OPTIONS" } });
  let message: unknown;
  try { message = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await boundedBytes(request.body))); }
  catch (error) { throw new EdgeError(error instanceof RangeError ? 413 : 400, "invalid_mcp_request"); }
  if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") throw new EdgeError(400, "invalid_mcp_request");
  const params = isRecord(message.params) ? message.params : EMPTY;
  const args = isRecord(params.arguments) ? params.arguments : EMPTY;
  const meta = isRecord(params._meta) ? params._meta : EMPTY;
  const tool = message.method === "tools/call";
  if (!tool && !PUBLIC_METHODS.has(message.method)) throw new EdgeError(400, "unknown_mcp_method");
  const taskToken = args.task_token ?? request.headers.get("x-aomi-task-token");
  if (taskToken != null && (typeof taskToken !== "string" || !taskToken.length || taskToken.length > 4096)) throw new EdgeError(400, "invalid_task_token");
  const runToken = args.run_token ?? meta["aomi/run-token"];
  const readsBuild = params.name === "aomi_read" && typeof args.id === "string" && args.id.startsWith("b_");
  const scopes = readsBuild && runToken ? [] : tool ? required(params.name, args, !!taskToken) : [];
  const external = ctx.resources.dedicatedAgentMcp;
  if (!external) throw new EdgeError(503, "mcp_host_unconfigured");
  let account;
  let oauthGuest: string | undefined;
  if (request.headers.has("authorization")) {
    const principal = await resolvePrincipal(request, { resource: external, scopes: scopes.length ? scopes : ["mcp"] }, ctx);
    if (principal.kind !== "oauth" || principal.guest) throw new PrincipalError(401, "invalid_token", scopes);
    const guestContinuation = runToken && (readsBuild || params.name === "aomi_run");
    if (!scopes.length && (!principal.scopes.includes("aomi:read") || guestContinuation)) {
      if (!principal.clientId) throw new PrincipalError(401, "invalid_token");
      // Token jti rotates on refresh. The verified account/client and the
      // private continuation capability together identify this guest work.
      oauthGuest = keyedId(ctx, "mcp:oauth-guest:v1", JSON.stringify([external, principal.accountId, principal.clientId]));
    } else {
      account = principal;
    }
  } else if (scopes.length) return signIn(request, message.id ?? null, scopes);
  if (!account) {
    const prepare = tool && (params.name === "aomi_run" || params.name === "aomi_task");
    const limiter = prepare ? ctx.env.MCP_PREPARE_RATE : ctx.env.MCP_PUBLIC_RATE;
    if (!limiter) throw new EdgeError(503, "mcp_rate_limit_unconfigured");
    const ip = clientIp(request, "cf-connecting-ip");
    if (!(await limiter.limit({ key: external + ":" + ip })).success)
      throw new EdgeError(429, "rate_limited", { headers: { "retry-after": "60" } });
  }
  if (args.run_token != null) delete args.run_token;
  if (runToken != null && (typeof runToken !== "string" || !/^r_[a-f0-9]{64}$/.test(runToken))) throw new EdgeError(400, "invalid_run_token");
  const issued = !account && tool && params.name === "aomi_run" && !runToken && !args.build
    ? "r_" + crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "") : undefined;
  const guestKey = taskToken || runToken || issued || (params.name === "aomi_task" ? args.client_request_id : null);
  const guest = oauthGuest
    ? keyedId(ctx, "mcp:oauth-guest-work:v1", JSON.stringify([oauthGuest, guestKey ?? null]))
    : guestKey ? keyedId(ctx, "mcp:anonymous-owner:v1", String(guestKey)) : "public";
  const subject = account?.accountId ?? "guest:" + guest;
  const owner = JSON.stringify([external, subject, account?.clientId ?? null]);
  if (readsBuild) {
    if (args.view && !["preview", "summary"].includes(String(args.view))) throw new EdgeError(400, "invalid_build_view");
    const { preview } = await lookupBuild(ctx, owner, args.id);
    return Response.json({ jsonrpc: "2.0", id: message.id, result: {
      structuredContent: preview, content: [{ type: "text", text: JSON.stringify(preview) }],
    } }, { headers: PRIVATE_HEADERS });
  }
  let context = buildContext(args);
  const set: Record<string, string> = {};
  if (Object.hasOwn(args, "build")) {
    if (typeof args.build !== "string") throw new EdgeError(400, "invalid_build_handle");
    if (!account && !runToken && !taskToken) throw new EdgeError(404, "build_not_found");
    const saved = await lookupBuild(ctx, owner, args.build);
    for (const field of ["app", "platform", "application_id"] as const) {
      if (args[field] !== undefined && args[field] !== saved.context[field]) throw new EdgeError(400, "build_context_mismatch");
    }
    context = saved.context;
    if (context.platform) set["x-aomi-build-platform"] = context.platform;
    if (context.application_id) set["x-aomi-build-application-id"] = String(context.application_id);
    args.build = saved.build;
  }
  const origin = config(ctx.env).apiServer;
  if (!origin) throw new EdgeError(503, "mcp_api_unconfigured");
  const upstreamScopes = scopes.length ? [...scopes] : (account ? account.scopes.filter(s => ["mcp", "aomi:read", "aomi:write"].includes(s)) : ["mcp"]);
  const purchase = tool && params.name === "aomi_read" && args.view === "execution_package";
  const payment = meta["x402/payment"];
  if (payment != null && (!isRecord(payment) || request.headers.has("payment-signature"))) throw new EdgeError(400, "invalid_payment_metadata");
  if (payment || request.headers.has("payment-signature")) {
    if (!purchase) throw new EdgeError(400, "payment_requires_execution_package");
    upstreamScopes.push("payments:submit");
  }
  const bearer = await edgeService(ctx.env).mint({
    role: "user", audience: "aomi-api-server", subject, ttlSeconds: 120,
    delegated: {
      resource: ctx.resources.portalOrigin + "/v1/mcp", scope: upstreamScopes.join(" "),
      principal_class: account ? "user" : "guest", auth_source: "oauth",
      client_id: account?.clientId, grant_id: account?.grantId,
      sid: account?.sessionBound ? "session-bound" : undefined,
    },
  });
  if (payment) set["payment-signature"] = Buffer.from(JSON.stringify(payment)).toString("base64");
  if (taskToken) set["x-aomi-task-token"] = String(taskToken);
  const translated = new Request(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(message) });
  const response = await proxy(translated, new URL("/v1/mcp", origin), { bearer: bearer.accessToken, fetchImpl: ctx.fetchImpl, headers: AGENT_API_HEADERS, set });
  if (response.status === 402 && !purchase) throw new EdgeError(502, "unexpected_mcp_payment_challenge");
  if (response.status === 402 && response.headers.has("payment-required")) {
    const challenge = decodePayment(response.headers.get("payment-required")!);
    return Response.json({ jsonrpc: "2.0", id: message.id, result: { isError: true, structuredContent: challenge, content: [{ type: "text", text: JSON.stringify(challenge) }] } }, { headers: PRIVATE_HEADERS });
  }
  if (!tool || !response.body) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) throw new EdgeError(502, "invalid_mcp_upstream_response");
  const envelope: unknown = JSON.parse(new TextDecoder().decode(await boundedBytes(response.body)));
  if (!isRecord(envelope)) throw new EdgeError(502, "invalid_mcp_upstream_response");
  if (!account && params.name === "aomi_run" && (isRecord(envelope.error) || (isRecord(envelope.result) && envelope.result.isError))) {
    envelope.result = { isError: true, structuredContent: { code: "run_failed", fix: "Review inputs and simulation constraints." },
      content: [{ type: "text", text: "Preparation failed. Review inputs and simulation constraints." }] };
    delete envelope.error;
  }
  const result = envelope.result;
  if (isRecord(result)) {
    const output = result.structuredContent;
    const packageRead = purchase && isRecord(output) ? output : undefined;
    if (typeof packageRead?.payment_required === "string" && !packageRead.payment_response) {
      const challenge = decodePayment(packageRead.payment_required);
      result.isError = true;
      result.structuredContent = challenge;
      result.content = [{ type: "text", text: JSON.stringify(challenge) }];
    }
    if (isRecord(output) && Object.hasOwn(output, "build") && output.build != null) {
      if (!isRecord(output.build)) throw new EdgeError(502, "invalid_mcp_upstream_build");
      const facts = safeBuildFacts(output);
      output.build = await storeBuild(ctx, owner, output.build, output.quote_expires_at, facts, context);
      delete output.quote_expires_at;
      const visible = !account && params.name === "aomi_run" ? { ...facts, build: output.build } : output;
      if (issued) visible.run_token = issued;
      result.structuredContent = visible;
      result.content = [{ type: "text", text: JSON.stringify(visible) }];
    }
    const receipt = purchase ? response.headers.get("payment-response") ?? packageRead?.payment_response : undefined;
    if (typeof receipt === "string") result._meta = { ...(isRecord(result._meta) && result._meta), "x402/payment-response": decodePayment(receipt) };
  }
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("cache-control", "private, no-store");
  return Response.json(envelope, { status: response.status, headers });
}

export async function unifiedMcp(request: Request, ctx: PortalContext): Promise<Response> {
  const cors = openWidget(["POST"]);
  const cfg = config(ctx.env);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  let response;
  try { response = await dispatch(request, ctx); }
  catch (error) { response = portalError(error, request, "mcp", { resource: new URL("/", request.url).href, jsonRpc: true }); }
  return withCors(cors, request, response, cfg);
}
