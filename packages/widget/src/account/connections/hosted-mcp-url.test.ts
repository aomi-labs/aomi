import { expect, it } from "vitest";
import { hostedMcpUrl } from "./hosted-mcp-url";

it.each([
  ["https://aomi.chat", "https://mcp.aomi.dev/"],
  ["https://staging.aomi.chat", "https://mcp-staging.aomi.dev/"],
  ["https://rc.aomi.chat", "https://mcp-rc.aomi.dev/"],
  ["https://partner.example", "https://mcp.aomi.dev/"],
  ["http://localhost:3000", "http://localhost:3000/v1/agent/mcp"],
])("offers one MCP URL for %s", (origin, url) => {
  expect(hostedMcpUrl(origin)).toBe(url);
});
