import { readFileSync } from "node:fs";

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
  it("allows guest reads and reserves token choices for signed-in accounts", () => {
    expect(methods("/v1/portfolio/tokens")).toEqual({ GET: { capability: "chat", anonymous: true } });
    expect(methods("/v1/portfolio/token-choice")).toEqual({ POST: { capability: "account" } });
    expect(methods("/v1/portfolio/tokens/other")).toBeUndefined();
  });
});

describe("the Pipeline scopes", () => {
  // The api-server's committed contract: the rung each route needs behind Edge.
  const api = JSON.parse(
    readFileSync(new URL("../../../apps/portal/openapi/aomi-agent-v1.json", import.meta.url), "utf8"),
  );
  const routes = Object.entries<Record<string, { security?: { aomiOAuth: string[] }[] }>>(api.paths).flatMap(
    ([path, methods]) =>
      Object.entries(methods).flatMap(([method, { security }]) =>
        path.startsWith("/v1/pipeline/") && security ? [[method.toUpperCase(), path, security[0].aomiOAuth] as const] : [],
      ),
  );

  it("covers every scoped Pipeline route", () => expect(routes).toHaveLength(27));

  it.each(routes)("%s %s mints the scope the API requires", (method, path, required) => {
    const url = path.replace(/\{\w+\}/g, "00000000-0000-0000-0000-000000000001");
    const row = ROUTES.find((route) => route.path.test(url) && method in route.methods)!;
    // Only reading a commit is below execute.
    expect(required).toEqual([method === "GET" ? "aomi:read" : "aomi:execute"]);
    expect([row.methods[method as "GET" | "POST"]]).toEqual(required);
  });
});
