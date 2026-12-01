/**
 * The one Aomi MCP (`/v1/mcp`, and `/` on the MCP host) at the edge: which
 * JSON-RPC calls are open discovery and which scope each tool needs.
 */
import { MCP_TOOL_SCOPES } from "@aomi-labs/account/policy";


/** The one JSON-RPC message a request carries. */
export type McpCall = {
  id: unknown;
  method: string | null;
  tool: string | null;
  arguments: Record<string, unknown> | null;
  message: Record<string, unknown>;
};

const OPEN_METHODS = new Set(["initialize", "ping", "tools/list", "server/discover"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON-RPC message in the body, or null when there is none (api-server answers that). */
export async function readMcpCall(request: Request): Promise<McpCall | null> {
  const message: unknown = await request.clone().json().catch(() => null);
  if (!isRecord(message)) return null;
  const params = isRecord(message.params) ? message.params : null;
  const method = typeof message.method === "string" ? message.method : null;
  return {
    id: message.id ?? null,
    method,
    tool: method === "tools/call" && typeof params?.name === "string" ? params.name : null,
    arguments: method === "tools/call" && isRecord(params?.arguments) ? params.arguments : null,
    message,
  };
}

function toolScope(tool: string | null) {
  return tool !== null && Object.hasOwn(MCP_TOOL_SCOPES, tool) ? MCP_TOOL_SCOPES[tool] : undefined;
}

/** Discovery, served without a token: the handshake, the tool list, notifications and the catalog tools. */
export function isOpenCall(call: McpCall | null): boolean {
  if (!call?.method) return false;
  if (OPEN_METHODS.has(call.method) || call.method.startsWith("notifications/")) return true;
  return call.method === "tools/call" && toolScope(call.tool) === null;
}

/** What a call needs on the unified MCP: `mcp`, plus a tool's own scope. */
export function callScopes(call: McpCall | null): string[] {
  const scope = call?.method === "tools/call" ? toolScope(call.tool) : undefined;
  return scope ? ["mcp", scope] : ["mcp"];
}
