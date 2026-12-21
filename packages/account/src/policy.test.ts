import { describe, expect, it } from "vitest";

import { authorize, mcpGrantBudget, MCP_TOOL_SCOPES, resourcePolicies, resourcesFor, ROUTES, withScopeLadder } from "./policy";

const resources = resourcesFor("https://aomi.chat", "mcp.aomi.dev");
const policyFor = (resource: string) =>
  resourcePolicies(resources, false).find((policy) => policy.identifier === resource)!;
const can = (granted: string, tool: string) => {
  const scope = MCP_TOOL_SCOPES[tool];
  const need = { resource: resources.mcp, scopes: scope ? [scope] : [] };
  return "scopes" in authorize({ kind: "oauth", scopes: granted.split(" ") }, need, policyFor);
};

describe("the scope ladder", () => {
  it("lets a higher rung satisfy every lower one, never the other way", () => {
    expect(withScopeLadder(["aomi:execute"])).toEqual(["aomi:execute", "aomi:read", "aomi:act"]);
    expect(withScopeLadder(["aomi:read"])).toEqual(["aomi:read"]);
    expect(can("aomi:execute", "aomi_read")).toBe(true);
    expect(can("aomi:execute", "aomi_wallet_set")).toBe(true);
    expect(can("aomi:act", "aomi_wallet")).toBe(true);
    expect(can("aomi:act", "aomi_commit")).toBe(false);
    expect(can("aomi:read", "aomi_retrieve")).toBe(false);
    expect(can("offline_access", "aomi_search")).toBe(true);
  });
});

describe("an MCP grant's budget", () => {
  it("is $20 per UTC day for a grant that may spend, and none for a read-only grant", () => {
    expect(mcpGrantBudget(["mcp", "aomi:act"])).toEqual({ microusd: 20_000_000, period: "day" });
    expect(mcpGrantBudget(["mcp", "aomi:execute"])).toEqual({ microusd: 20_000_000, period: "day" });
    expect(mcpGrantBudget(["mcp", "aomi:read"])).toBeUndefined();
  });
});

describe("portfolio inventory", () => {
  const methods = (url: string) => ROUTES.find(({ path }) => path.test(url))?.methods;
  it("reserves the trading wallet exposure read for the Portal owner", () => {
    expect(methods("/v1/account/agent-wallets/id/trading-exposure")).toEqual({ GET: "portal_session" });
  });
  it("allows guest reads and reserves token choices for signed-in accounts", () => {
    expect(methods("/v1/portfolio/tokens")).toEqual({ GET: { capability: "chat", anonymous: true } });
    expect(methods("/v1/portfolio/token-choice")).toEqual({ POST: { capability: "account" } });
    expect(methods("/v1/portfolio/tokens/other")).toBeUndefined();
  });
});
