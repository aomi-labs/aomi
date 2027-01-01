import { describe, expect, it } from "vitest";

import publicApi from "../../../apps/portal/openapi/aomi-agent-v1.json";
import { authorize, mcpGrantBudget, MCP_TOOL_SCOPES, OWNER_SESSION, OWNER_SIGNATURE, PORTAL_SESSION, resourcePolicies, resourcesFor, ROUTES, withScopeLadder } from "./policy";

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
    const read = { GET: { capability: "chat", anonymous: true, oauthScope: "aomi:read" } };
    for (const path of [
      "portfolio",
      "portfolio/position",
      "portfolio/position/details",
      "portfolio/tokens",
      "portfolio/transactions",
      "portfolio/transaction",
      "prices/history",
    ])
      expect(methods(`/v1/${path}`)).toEqual(read);
    expect(methods("/v1/portfolio/token-choice")).toEqual({ POST: { capability: "account", oauthScope: "aomi:act" } });
    expect(methods("/v1/portfolio/tokens/other")).toBeUndefined();
  });
});

describe("the Pipeline scopes", () => {
  // The api-server's committed contract: the rung each route needs behind Edge.
  const routes = Object.entries<Record<string, { security?: { aomiOAuth: string[] }[] }>>(publicApi.paths as never).flatMap(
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

describe("workflows and schedules", () => {
  const served = (method: string, path: string) => {
    const row = ROUTES.find((route) => route.path.test(path) && method in route.methods);
    return row && [row.on, row.rewrite && path.replace(...row.rewrite), row.methods[method as "GET"]];
  };
  const read = { capability: "settings", oauthScope: "aomi:read" };
  const act = { capability: "settings", oauthScope: "aomi:act" };
  it.each([
    ["GET", "", read],
    ["POST", "", act],
    ["GET", "/balance", read],
    ["GET", "/runs/r%2F1", read],
    ["GET", "/runs/r1/activity", read],
    ["POST", "/runs/r1/prepare", act],
    ["DELETE", "/w1", act],
    ["POST", "/w1/run", act],
    ["POST", "/w1/schedule", act],
  ])("%s /v1/account/workflows%s", (method, path, need) => {
    expect(served(method, `/v1/account/workflows${path}`)).toEqual(["agentRest", `/api/account/workflows${path}`, need]);
  });
  it.each([
    ["GET", "", read],
    ["GET", "/s1", read],
    ["GET", "/s1/runs", read],
    ["DELETE", "/s1", act],
    ["POST", "/s1/pause", act],
  ])("%s /v1/account/schedules%s", (method, path, need) => {
    expect(served(method, `/v1/account/schedules${path}`)).toEqual(["agentRest", `/api/account/scheduled-intents${path}`, need]);
  });
  it.each(["renew", "dismiss"])("requires a run ID to %s a request", (action) => {
    expect(served("POST", `/v1/account/schedules/s%2F1/requests/r%2F1/${action}`)).toEqual(["agentRest", undefined, act]);
    expect(served("POST", `/v1/account/schedules/s1/${action}`)).toBeUndefined();
    expect(served("POST", `/v1/account/schedules/s1/requests//${action}`)).toBeUndefined();
  });
  it("no longer answers under the backend's names", () => {
    for (const path of ["workflows", "workflows/w1/run", "scheduled-intents", "scheduled-intents/s1"])
      expect(served("GET", `/api/account/${path}`)).toBeUndefined();
    for (const path of ["", "/packages", "/workflows-other"]) expect(served("GET", `/api/account${path}`)).toBeDefined();
  });
});

/**
 * What an OAuth login cannot call: no scope opens it. A new route belongs here
 * only for a reason; otherwise give it an `oauthScope`.
 */
const NO_OAUTH: Record<string, string> = {
  "GET account.bearer /v1/account/bearer": "a raw backend token would carry more than the grant",
  "POST account.wallets /v1/account/agent-wallets/x/withdraw": "moves funds out: the owner in the Portal",
  "POST account.rules /v1/account/wallets/x/rules": "only the owner saves a wallet's rules",
  "POST account.rules /v1/account/wallets/x/rules/preview": "the owner's form; a client proposes",
  "GET account.rules /v1/account/wallets/x/rules/changes": "the owner's list, with what other clients asked for",
  "GET account.rules /v1/account/rule-changes/x": "the owner reads a change; a client sees its own in the rules",
  "POST account.rules /v1/account/rule-changes/x": "only the owner answers a rule change",
  "POST account.protection /v1/account/wallets/x/protection/submit": "only the owner signs their wallet's protection",
  "POST account.protection /v1/account/commits/x/owner-sign": "the owner signs this trade themselves",
  "PUT account.wallets /v1/account/pause-all": "the owner's stop switch, also over this client",
  "PUT account.wallets /v1/account/connection-settings/x": "a client must not widen its own connection",
  "PUT account.wallets /v1/account/connections/x/wallets": "a client must not widen its own connection",
  "POST account.link /v1/account/link/telegram/confirm": "ties another platform's login to the account",
  "GET proxy.request /api/account": "older first-party names; OAuth clients use /v1/account",
  "POST proxy.request /api/account": "older first-party names; OAuth clients use /v1/account",
  "PATCH proxy.request /api/account": "older first-party names; OAuth clients use /v1/account",
  "PUT proxy.request /api/account": "older first-party names; OAuth clients use /v1/account",
  "DELETE proxy.request /api/account": "older first-party names; OAuth clients use /v1/account",
  "GET proxy.request /api/integrations/github-app/oauth/start": "a browser redirect to GitHub",
  "GET proxy.request /api/tokens/search": "public data; the SDK sends no token",
  "GET proxy.request /api/thread/catalog": "the Portal's Library; OAuth clients use /v1/account/packages",
  "POST proxy.request /api/exec/simulate": "public simulation; the SDK sends no token",
  "GET account /v1/account": "profile, email and logins: not for a connected app",
  "PATCH account /v1/account": "profile edits are the owner's own session",
  "DELETE account /v1/account": "deactivates the account",
  "PATCH account.identity /v1/account/identities/x": "login methods are the owner's own session",
  "DELETE account.identity /v1/account/identities/x": "login methods are the owner's own session",
  "GET account.connections /v1/account/connections": "a client must not see the account's other clients",
  "DELETE account.connection /v1/account/connections/oauth/x": "a client must not cut off another",
  "DELETE account.connection.telegram /v1/account/connections/telegram": "removes a login method",
  "GET proxy.request /v1/account/alerts": "where the owner's alerts go; set in the Portal",
  "PATCH proxy.request /v1/account/alerts": "where the owner's alerts go; set in the Portal",
  "GET wallet.link /v1/account/wallets/link": "a linked wallet is a login method",
  "POST wallet.link /v1/account/wallets/link": "a linked wallet is a login method",
  "PATCH account.wallet /v1/account/wallets/x": "a linked wallet is a login method",
  "DELETE account.wallet /v1/account/wallets/x": "a linked wallet is a login method",
  "POST account.merge /v1/account/merge": "joins two accounts",
  "POST account.merge_switch /v1/account/merge/switch": "signs this browser in to another account",
  "POST provider.link /v1/account/provider/exchange": "adds a login method",
  "POST widget.oauth_bootstrap.issue /api/auth/widget/oauth-bootstrap": "starts an OAuth login from a widget session",
};

it("lists every route an OAuth login cannot call, with the reason", () => {
  const listed = Object.keys(NO_OAUTH).map((key) => key.split(" ") as [string, string, string]);
  const closed = ROUTES.flatMap((route) =>
    Object.entries(route.methods).flatMap(([method, need]) =>
      (typeof need === "object" ? !need.oauthScope : need === PORTAL_SESSION || need === OWNER_SESSION || need === OWNER_SIGNATURE)
        ? [{ method, route }]
        : [],
    ),
  );
  // A line stands for the first row that serves its path, not for one behind it.
  const matches = ({ method, route }: (typeof closed)[number], [verb, operation, path]: [string, string, string]) =>
    method === verb && route.operation === operation && route === ROUTES.find((row) => row.path.test(path) && method in row.methods);
  expect(closed.filter((entry) => !listed.some((row) => matches(entry, row))).map(({ method, route }) => `${method} ${route.path}`), "give it an oauthScope or a line in NO_OAUTH").toEqual([]);
  expect(listed.filter((row) => !closed.some((entry) => matches(entry, row))), "stale NO_OAUTH lines").toEqual([]);
});
