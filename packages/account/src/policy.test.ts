import { describe, expect, it } from "vitest";

import {
  authorize,
  mcpGrantBudget,
  MCP_SCOPES,
  MCP_TOOL_SCOPES,
  resourcePolicies,
  resourcesFor,
  withScopeLadder,
} from "./policy";

const resources = resourcesFor("https://aomi.chat", "mcp.aomi.dev");
const policyFor = (resource: string) =>
  resourcePolicies(resources, false).find((policy) => policy.identifier === resource)!;
const can = (granted: string, tool: string) => {
  const scope = MCP_TOOL_SCOPES[tool];
  const need = { resource: resources.mcp, scopes: scope ? ["mcp", scope] : ["mcp"] };
  return "scopes" in authorize({ kind: "oauth", scopes: granted.split(" ") }, need, policyFor);
};

describe("the one Aomi MCP scope table", () => {
  it("offers three rungs on top of the mcp marker, and no aomi:write", () => {
    expect(MCP_SCOPES).toEqual(["mcp", "aomi:read", "aomi:act", "aomi:execute"]);
  });

  it("gives each of the eight tools exactly one scope", () => {
    expect(MCP_TOOL_SCOPES).toEqual({
      aomi_search: null,
      aomi_run: null,
      aomi_read: "aomi:read",
      aomi_wallet: "aomi:read",
      aomi_wallet_set: "aomi:act",
      aomi_chat: "aomi:act",
      aomi_retrieve: "aomi:act",
      aomi_commit: "aomi:execute",
    });
  });

  it("lets a higher rung satisfy every lower one, never the other way", () => {
    expect(withScopeLadder(["mcp", "aomi:execute"])).toEqual(["mcp", "aomi:execute", "aomi:read", "aomi:act"]);
    expect(withScopeLadder(["mcp", "aomi:read"])).toEqual(["mcp", "aomi:read"]);
    expect(withScopeLadder(["agent:read"])).toEqual(["agent:read"]);
    expect(can("mcp aomi:execute", "aomi_read")).toBe(true);
    expect(can("mcp aomi:execute", "aomi_wallet_set")).toBe(true);
    expect(can("mcp aomi:act", "aomi_wallet")).toBe(true);
    expect(can("mcp aomi:act", "aomi_commit")).toBe(false);
    expect(can("mcp aomi:read", "aomi_retrieve")).toBe(false);
    expect(can("aomi:execute", "aomi_read")).toBe(false);
  });
});

describe("an MCP grant's budget", () => {
  it("is $20 per UTC day for a grant that may spend, and none for a read-only grant", () => {
    expect(mcpGrantBudget(["mcp", "aomi:act"])).toEqual({ microusd: 20_000_000, period: "day" });
    expect(mcpGrantBudget(["mcp", "aomi:execute"])).toEqual({ microusd: 20_000_000, period: "day" });
    expect(mcpGrantBudget(["mcp", "aomi:read"])).toBeUndefined();
  });
});
