const MCP_ORIGINS: Record<string, string> = {
  "https://aomi.chat": "https://mcp.aomi.dev",
  "https://staging.aomi.chat": "https://mcp-staging.aomi.dev",
  "https://rc.aomi.chat": "https://mcp-rc.aomi.dev",
};

export function hostedMcpUrl(origin: string): string {
  return MCP_ORIGINS[origin] ? MCP_ORIGINS[origin] + "/" : new URL("/v1/agent/mcp", origin).href;
}
