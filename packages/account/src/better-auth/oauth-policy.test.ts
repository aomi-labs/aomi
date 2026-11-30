import { describe, expect, it } from "vitest";
import {
  AOMI_SCOPES,
  MCP_CLIENT_REGISTRATION_SCOPES,
  OFFLINE_ACCESS_SCOPE,
  narrowScopesForAomiResource,
  aomiOAuthResourcePolicies,
  aomiOAuthResourcePolicy,
  aomiOAuthResources,
  appMcpName,
  appMcpResource,
  guestScopesForAomiResource,
  validateAomiResourceScopes,
} from "./oauth-policy";
import {
  authorize,
  MCP_DPOP_REQUIRED,
  ROUTES,
  resourcePolicies,
} from "../policy";

const env = {
  NODE_ENV: "test",
  AGENT_MCP_HOST: "mcp.test",
  DATABASE_URL: "postgres://test.invalid/aomi",
  BETTER_AUTH_URL: "https://portal.example",
};

describe("Aomi OAuth resource policy", () => {
  it("uses the Better Auth base path as the one canonical issuer", () => {
    const resources = aomiOAuthResources(env);
    expect(resources.authorizationServerIssuer).toBe(
      "https://portal.example/api/auth",
    );
    expect(resources.agentMcp).toBe("https://portal.example/v1/agent/mcp");
    expect(resources.pipelineMcp).toBe(
      "https://portal.example/v1/pipeline/mcp",
    );
  });

  it("restricts new scopes to the canonical audience and preserves exact legacy grants", () => {
    const r = aomiOAuthResources(env);
    const root = r.dedicatedAgentMcp!;
    const unified = ["mcp", "aomi:read", "aomi:write"];
    expect(root).toBe("https://mcp.test/");
    expect(validateAomiResourceScopes(root, unified, env).ok).toBe(true);
    expect(guestScopesForAomiResource(root, unified, env)).toEqual(["mcp"]);
    for (const resource of [
      r.agentMcp,
      r.pipelineMcp,
      r.dedicatedPipelineMcp!,
      r.apiRest,
      appMcpResource("world", env),
    ]) {
      for (const scope of unified) {
        expect(validateAomiResourceScopes(resource, [scope], env)).toEqual({
          ok: false,
          error: "invalid_scope",
        });
        expect(
          authorize(
            { kind: "oauth", scopes: unified },
            { resource, scopes: [scope] },
            () => aomiOAuthResourcePolicy(resource, env)!,
          ),
        ).toMatchObject({ denied: { code: "insufficient_scope" } });
      }
    }
    for (const [resource, scopes] of [
      [root, ["agent:read", "mcp:agent"]],
      [r.dedicatedPipelineMcp!, ["pipeline:execute", "mcp:pipeline"]],
      [appMcpResource("world", env), ["mcp:agent", "agent:write"]],
    ] as const) {
      expect(narrowScopesForAomiResource(resource, scopes, env)).toEqual(
        scopes,
      );
    }
    expect(MCP_CLIENT_REGISTRATION_SCOPES).toEqual(["mcp", "offline_access"]);
  });

  it("exposes the existing batch simulation contract on its public route only", () => {
    const batch = ROUTES.find((row) => row.path.test("/v1/simulations/batch"));
    expect(batch?.methods.POST).toEqual({
      capability: "chat",
      anonymous: true,
    });
    expect(batch?.rewrite).toEqual([
      "/v1/simulations/batch",
      "/api/exec/simulate",
    ]);
    expect(ROUTES.some((row) => row.path.test("/api/exec/simulate"))).toBe(
      false,
    );
  });

  it("rejects cross-resource, OIDC-mixed, duplicate, and unknown scopes", () => {
    const resources = aomiOAuthResources(env);
    expect(
      validateAomiResourceScopes(resources.agentRest, ["agent:read"], env),
    ).toMatchObject({ ok: true });
    for (const scopes of [
      ["pipeline:catalog"],
      ["agent:read", "openid"],
      ["agent:read", "agent:read"],
      ["unknown:scope"],
    ]) {
      expect(
        validateAomiResourceScopes(resources.agentRest, scopes, env),
      ).toMatchObject({ ok: false });
    }
  });

  it("allows self-custodial guest work without privileged scopes", () => {
    const resources = aomiOAuthResources(env);
    expect(
      guestScopesForAomiResource(
        resources.agentRest,
        ["agent:read", "agent:actions:resolve", "custody:delegate"],
        env,
      ),
    ).toEqual(["agent:read", "agent:actions:resolve"]);
    expect(
      guestScopesForAomiResource(
        resources.pipelineRest,
        ["pipeline:catalog", "pipeline:execute", "payments:submit"],
        env,
      ),
    ).toEqual(["pipeline:catalog", "pipeline:execute"]);
    expect(
      guestScopesForAomiResource(
        resources.pipelineMcp,
        ["mcp:pipeline", "pipeline:execute", "custody:delegate"],
        env,
      ),
    ).toEqual(["mcp:pipeline", "pipeline:execute"]);
  });

  // Agent wallets v1 step 4: per-client signing rules replace delegated
  // custody, so no resource grants it and no client registers with it. An old
  // request that still names it is narrowed away.
  it("grants custody:delegate nowhere", () => {
    expect([...AOMI_SCOPES]).not.toContain("custody:delegate");
    expect([...MCP_CLIENT_REGISTRATION_SCOPES]).not.toContain(
      "custody:delegate",
    );
    for (const policy of aomiOAuthResourcePolicies(env)) {
      expect(policy.grantableScopes).not.toContain("custody:delegate");
      expect(
        narrowScopesForAomiResource(
          policy.identifier,
          ["custody:delegate", ...policy.allowedScopes],
          env,
        ),
      ).toEqual([...policy.allowedScopes]);
      expect(
        validateAomiResourceScopes(
          policy.identifier,
          ["custody:delegate"],
          env,
        ),
      ).toEqual({ ok: false, error: "invalid_scope" });
    }
  });

  it("centralizes the MCP DPoP rollout switch", () => {
    const mcp = (dpop: boolean) =>
      resourcePolicies(aomiOAuthResources(env), dpop).filter((policy) =>
        policy.kind.endsWith("Mcp"),
      );
    expect(mcp(true).every((p) => p.dpopBoundAccessTokensRequired)).toBe(true);
    expect(
      aomiOAuthResourcePolicies(env)
        .filter((policy) => policy.kind.endsWith("Mcp"))
        .every((p) => p.dpopBoundAccessTokensRequired === MCP_DPOP_REQUIRED),
    ).toBe(true);
  });

  // Regression: MCP login was broken by registering DCR clients with the union
  // of both resources' scopes plus the OIDC scopes. Better Auth registers a
  // client with the allowed set rather than the scope it requested, the client
  // then asks for its whole registered set at authorize, and that request is
  // validated against a single resource — so a registration set that is not
  // valid for one resource on its own cannot complete login.
  it("registers MCP clients with a scope set one resource can satisfy", () => {
    const resources = aomiOAuthResources(env);
    const result = validateAomiResourceScopes(
      resources.dedicatedAgentMcp!,
      [...MCP_CLIENT_REGISTRATION_SCOPES],
      env,
    );
    expect(result.ok).toBe(true);
  });

  // Both `codex mcp add aomi-agent` and `codex mcp add aomi-pipeline` must be
  // able to log in. A client builds its scope request from the authorization
  // server's `scopes_supported`, which spans every resource this server hosts,
  // so what makes that possible is narrowing the request to the resource it
  // names — not anything decided at registration.
  it("narrows one over-broad request into a valid grant for either resource", () => {
    const resources = aomiOAuthResources(env);
    // The full advertised set, which is what a client actually asks for.
    const requested = [...AOMI_SCOPES];
    for (const resource of [resources.agentMcp, resources.pipelineMcp]) {
      const narrowed = narrowScopesForAomiResource(resource, requested, env);
      expect(narrowed.length).toBeGreaterThan(0);
      expect(validateAomiResourceScopes(resource, narrowed, env).ok).toBe(true);
    }
  });

  // Clients do request the OIDC scopes — Codex sends `openid` — and the
  // authorization server fails a registration outright on any scope it does
  // not permit, so those must stay requestable. They must equally never reach
  // a resource grant, which validateAomiResourceScopes refuses outright.
  it("keeps identity scopes requestable but out of every resource grant", () => {
    const resources = aomiOAuthResources(env);
    for (const identity of ["openid", "profile", "email"]) {
      expect([...AOMI_SCOPES]).toContain(identity);
      for (const resource of [resources.agentMcp, resources.pipelineMcp]) {
        expect(
          narrowScopesForAomiResource(resource, [...AOMI_SCOPES], env),
        ).not.toContain(identity);
      }
    }
  });

  it("narrows to nothing when no requested scope suits the resource", () => {
    const resources = aomiOAuthResources(env);
    expect(
      narrowScopesForAomiResource(
        resources.agentMcp,
        ["pipeline:execute"],
        env,
      ),
    ).toEqual([]);
    expect(narrowScopesForAomiResource(resources.agentMcp, [], env)).toEqual(
      [],
    );
  });

  // Regression: the protected-resource metadata and the WWW-Authenticate
  // challenge both advertise a resource's scope set, and a client asks for
  // exactly what it is shown. Advertising only the API capabilities meant no
  // client ever requested `offline_access`, no grant carried a refresh token,
  // and every MCP session died at the five-minute access-token expiry with
  // nothing to refresh. What a grant may carry has to be one derived set.
  it("keeps offline_access in every resource's grantable scopes", () => {
    for (const policy of aomiOAuthResourcePolicies(env)) {
      expect(policy.grantableScopes).toContain(OFFLINE_ACCESS_SCOPE);
      expect(policy.grantableScopes).toEqual([
        ...policy.allowedScopes,
        OFFLINE_ACCESS_SCOPE,
      ]);
      // The advertised set must survive its own narrowing and validation, or
      // a client that asks for exactly what it was shown is refused.
      const narrowed = narrowScopesForAomiResource(
        policy.identifier,
        [...policy.grantableScopes],
        env,
      );
      expect(narrowed).toEqual([...policy.grantableScopes]);
      expect(
        validateAomiResourceScopes(policy.identifier, narrowed, env).ok,
      ).toBe(true);
    }
  });

  // offline_access buys a refresh token; it is never an API capability, so it
  // must stay out of the ceiling that bounds what a principal may do.
  it("keeps offline_access out of the capability ceiling", () => {
    for (const policy of aomiOAuthResourcePolicies(env)) {
      expect(policy.allowedScopes).not.toContain(OFFLINE_ACCESS_SCOPE);
    }
  });

  it("refuses the union of every scope against one MCP resource", () => {
    const resources = aomiOAuthResources(env);
    const result = validateAomiResourceScopes(
      resources.agentMcp,
      [...AOMI_SCOPES],
      env,
    );
    expect(result).toMatchObject({ ok: false, error: "invalid_scope" });
  });
  it("limits app credential capabilities to authenticated account grants", () => {
    const resources = aomiOAuthResources(env);
    const scopes = [
      "account:apps:read",
      "account:apps:write",
      "account:credentials:read",
      "account:credentials:write",
    ];
    expect(
      validateAomiResourceScopes(resources.accountRest, scopes, env),
    ).toMatchObject({ ok: true });
    expect(
      validateAomiResourceScopes(resources.agentRest, scopes, env),
    ).toMatchObject({ ok: false });
    expect(
      guestScopesForAomiResource(resources.accountRest, scopes, env),
    ).toEqual([]);
  });

  it("accepts an app-locked MCP resource with the agent MCP's scopes", () => {
    const resources = aomiOAuthResources(env);
    const world = appMcpResource("world", env);
    expect(world).toBe("https://portal.example/v1/apps/world/mcp");
    expect(appMcpName(world, env)).toBe("world");
    const policy = aomiOAuthResourcePolicy(world, env);
    expect(policy).toMatchObject({ kind: "appMcp", identifier: world });
    expect(policy?.grantableScopes).toEqual(
      aomiOAuthResourcePolicy(resources.agentMcp, env)?.grantableScopes,
    );
    expect(
      validateAomiResourceScopes(world, ["mcp:agent", "agent:write"], env),
    ).toMatchObject({ ok: true });
    for (const resource of [
      "https://portal.example/v1/apps/World/mcp",
      "https://portal.example/v1/apps/-x/mcp",
      "https://portal.example/v1/apps/a/b/mcp",
      "https://other.example/v1/apps/world/mcp",
      "https://portal.example/v1/apps/world/mcp/extra",
    ]) {
      expect(appMcpName(resource, env)).toBeUndefined();
      expect(aomiOAuthResourcePolicy(resource, env)).toBeNull();
    }
  });
});
