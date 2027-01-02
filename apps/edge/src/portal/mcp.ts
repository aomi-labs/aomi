/**
 * The one Aomi MCP (`/v1/mcp`, and `/` on the MCP host) at the edge: which
 * JSON-RPC calls pass without a token and which scope each tool needs.
 *
 * The edge reads only the method and the tool name, never tool arguments.
 * Without a token it passes `ping`, notifications, the public tools and the cap
 * tools (whose `cap` argument api-server checks). Connecting (the handshake and
 * the tool list) needs a token: a client that connects without a 401 may never
 * offer sign-in again.
 * With a token it checks the tool's one rung (`withScopeLadder`).
 */
import { MCP_CAP_TOOLS, MCP_TOOL_SCOPES } from "@aomi-labs/account/policy";

/** The one JSON-RPC message a request carries: its method and, for tools/call, the tool name. */
export type McpCall = {
  /** The JSON-RPC id, echoed in an edge-made reply. */
  id: unknown;
  method: string | null;
  tool: string | null;
};

/** The Build-spending tools that carry the grant's budget upstream. */
const SPENDING_TOOLS = new Set(["aomi_retrieve", "aomi_commit"]);

/**
 * A person who opens an MCP address in a browser goes to the guide that shows
 * how to add it to their agent, on this environment's Portal. Null for an MCP
 * client, which asks for JSON or an event stream.
 */
export function guideForBrowser(request: Request, portalOrigin: string): Response | null {
  const accept = request.headers.get("accept") ?? "";
  if (!["GET", "HEAD"].includes(request.method) || !accept.includes("text/html") || accept.includes("text/event-stream"))
    return null;
  return new Response(null, {
    status: 302,
    headers: { location: `${portalOrigin}/?connect=open`, "cache-control": "no-store", vary: "accept" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON-RPC message in the body, or null when it is not one JSON object (a batch, a scalar, invalid JSON). */
export async function readMcpCall(request: Request): Promise<McpCall | null> {
  const message: unknown = await request.clone().json().catch(() => null);
  if (!isRecord(message)) return null;
  const params = isRecord(message.params) ? message.params : null;
  const method = typeof message.method === "string" ? message.method : null;
  return {
    id: message.id ?? null,
    method,
    tool: method === "tools/call" && typeof params?.name === "string" ? params.name : null,
  };
}

/** A `run_code` call, which the edge admits against the run limit. */
export function isRunCall(call: McpCall | null): boolean {
  return call?.method === "tools/call" && call.tool === "run_code";
}

export function mcpBadRequest(): Response {
  const error = { code: -32600, message: "Send one JSON-RPC request object; batches are not supported" };
  return Response.json({ jsonrpc: "2.0", error, id: null }, { status: 400 });
}

/** A known tool's rung (null: public); undefined for anything else, which api-server names in its own error. */
function toolScope(call: McpCall | null) {
  const tool = call?.method === "tools/call" ? call.tool : null;
  return tool !== null && Object.hasOwn(MCP_TOOL_SCOPES, tool) ? MCP_TOOL_SCOPES[tool] : undefined;
}

/** Served without a token: `ping`, notifications, the public tools and the cap tools. */
export function passesWithoutToken(call: McpCall | null): boolean {
  if (!call?.method) return false;
  if (call.method === "ping" || call.method.startsWith("notifications/")) return true;
  return toolScope(call) === null || (call.tool !== null && MCP_CAP_TOOLS.has(call.tool));
}

/** What a call needs on the unified MCP: the tool's one rung, or nothing. */
export function callScopes(call: McpCall | null): string[] {
  const scope = toolScope(call);
  return scope ? [scope] : [];
}

export function spends(call: McpCall | null): boolean {
  return call?.method === "tools/call" && SPENDING_TOOLS.has(call.tool ?? "");
}

/** Decorate only the unified MCP's JSON catalog. Tool results and streams pass through. */
export async function describeToolAuth(response: Response): Promise<Response> {
  if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) return response;
  const message: unknown = await response.clone().json().catch(() => null);
  if (!isRecord(message) || !isRecord(message.result) || !Array.isArray(message.result.tools)) return response;
  for (const tool of message.result.tools) {
    if (!isRecord(tool) || typeof tool.name !== "string" || !Object.hasOwn(MCP_TOOL_SCOPES, tool.name)) continue;
    const scope = MCP_TOOL_SCOPES[tool.name];
    const securitySchemes = [
      ...(!scope || MCP_CAP_TOOLS.has(tool.name) ? [{ type: "noauth" }] : []),
      ...(scope ? [{ type: "oauth2", scopes: [scope] }] : []),
    ];
    tool.securitySchemes = securitySchemes;
    tool._meta = { ...(isRecord(tool._meta) ? tool._meta : {}), securitySchemes };
  }
  void response.body?.cancel();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  return Response.json(message, { headers, status: response.status });
}
