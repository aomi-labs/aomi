import { describe, expect, it, vi } from "vitest";
import {
  AomiOAuthError,
  createAomiOAuthGrantManager,
  createMemoryOAuthGrantStore,
  type AomiOAuthGrant,
  type AomiOAuthTokenRequest,
} from "./authorization";
import { acquireAomiDeviceGrant, createAomiDeviceGrantManager } from "./oauth";

const issuer = "https://portal.example/api/auth";
const clientId = "managed-client";
const agentResource = "https://portal.example/v1/agent" as const;
const pipelineResource = "https://portal.example/v1/pipeline" as const;
const apiResource = "https://portal.example/v1" as const;
const agentMcpResource = "https://portal.example/v1/mcp" as const;

function grant(
  resource: typeof apiResource | typeof agentMcpResource,
  accessToken: string,
  scopes: readonly string[],
): AomiOAuthGrant {
  return {
    issuer,
    clientId,
    accessToken,
    refreshToken: `${accessToken}-refresh`,
    expiresAt: 0,
    resource,
    scopes: [...scopes],
  };
}

describe("Aomi OAuth grant manager", () => {
  it("leaves other clients' grants in a shared store alone", async () => {
    const other = {
      ...grant(apiResource, "other", ["aomi:read"]),
      clientId: "cli",
    };
    const store = createMemoryOAuthGrantStore([other]);
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      store,
      refresh: vi.fn(),
    });
    await manager.put({
      ...grant(apiResource, "mine", ["aomi:read"]),
      expiresAt: 9,
    });
    await manager.clear();
    expect((await store.load()).map((saved) => saved.accessToken)).toEqual([
      "other",
    ]);
  });

  it("takes a grant another process rotated instead of dropping it on invalid_grant", async () => {
    const held = grant(apiResource, "old", ["aomi:read"]);
    const store = createMemoryOAuthGrantStore([held]);
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      store,
      refresh: async () => {
        // Meanwhile another process rotated the refresh token.
        await store.save([
          { ...held, accessToken: "new", refreshToken: "r2", expiresAt: 9e9 },
        ]);
        throw new AomiOAuthError("invalid_grant");
      },
      now: () => 1,
    });
    const token = await manager.tokenProvider({
      resource: agentResource,
      scopes: ["aomi:read"],
    });
    expect(token?.accessToken).toBe("new");
    expect((await manager.grants()).map((saved) => saved.refreshToken)).toEqual(
      ["r2"],
    );
  });

  it("serves agent and pipeline from one /v1 grant and deduplicates refresh", async () => {
    const refresh = vi.fn(async (current: AomiOAuthGrant) => ({
      ...current,
      accessToken: `${current.accessToken}-fresh`,
      expiresAt: 100_000,
    }));
    const acquire = vi.fn();
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      initial: [grant(apiResource, "api", ["aomi:read", "aomi:act"])],
      acquire,
      refresh,
      now: () => 1,
    });
    const [agent, pipeline] = await Promise.all([
      manager.tokenProvider({
        resource: agentResource,
        scopes: ["aomi:read"],
      }),
      manager.tokenProvider({
        resource: pipelineResource,
        scopes: ["aomi:read"],
      }),
    ]);
    expect(agent?.accessToken).toBe("api-fresh");
    expect(pipeline?.accessToken).toBe("api-fresh");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(acquire).not.toHaveBeenCalled();
    expect((await manager.grants()).map((item) => item.resource)).toEqual([
      apiResource,
    ]);
  });

  it("refreshes the whole grant, so one call can't narrow the saved sign-in", async () => {
    // A token endpoint that issues exactly the scopes it is asked for.
    const refresh = vi.fn(
      async (current: AomiOAuthGrant, request: AomiOAuthTokenRequest) => ({
        ...current,
        accessToken: `${current.accessToken}-fresh`,
        expiresAt: 100_000,
        scopes: [...request.scopes],
      }),
    );
    const acquire = vi.fn();
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      initial: [
        grant(apiResource, "api", ["aomi:read", "account:credits:read"]),
      ],
      acquire,
      refresh,
      now: () => 1,
    });
    await manager.tokenProvider({
      resource: agentResource,
      scopes: ["aomi:read"],
    });
    const credits = await manager.tokenProvider({
      resource: apiResource,
      scopes: ["account:credits:read"],
    });
    expect(credits?.accessToken).toBe("api-fresh");
    expect(acquire).not.toHaveBeenCalled();
    expect((await manager.grants())[0]?.scopes).toEqual([
      "aomi:read",
      "account:credits:read",
    ]);
  });

  it("starts one sign-in for calls that find the grant short at once", async () => {
    let approve!: () => void;
    const approved = new Promise<void>((resolve) => (approve = resolve));
    const acquire = vi.fn(async (request: AomiOAuthTokenRequest) => {
      await approved;
      return { ...grant(apiResource, "api", request.scopes), expiresAt: 9e9 };
    });
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      scopes: ["aomi:read", "account:credits:read", "account:wallets:read"],
      acquire,
      refresh: vi.fn(),
      now: () => 1,
    });
    const calls = Promise.all([
      manager.tokenProvider({
        resource: apiResource,
        scopes: ["account:credits:read"],
      }),
      manager.tokenProvider({
        resource: apiResource,
        scopes: ["account:wallets:read"],
      }),
      manager.tokenProvider({
        resource: agentResource,
        scopes: ["aomi:read"],
      }),
    ]);
    await vi.waitFor(() => expect(acquire).toHaveBeenCalled());
    approve();
    expect((await calls).map((token) => token?.accessToken)).toEqual([
      "api",
      "api",
      "api",
    ]);
    expect(acquire).toHaveBeenCalledTimes(1);
  });

  it("acquires one /v1 sign-in for agent and pipeline, MCP separately", async () => {
    const acquire = vi.fn(
      async (request: AomiOAuthTokenRequest): Promise<AomiOAuthGrant> => ({
        ...grant(
          request.resource as typeof apiResource,
          "fresh",
          request.scopes,
        ),
        expiresAt: 100_000,
      }),
    );
    const manager = createAomiOAuthGrantManager({
      issuer,
      clientId,
      scopes: ["aomi:read", "aomi:act", "offline_access"],
      acquire,
      refresh: vi.fn(),
      now: () => 1,
    });

    await manager.tokenProvider({
      resource: agentResource,
      scopes: ["aomi:read", "offline_access"],
    });
    await manager.tokenProvider({
      resource: pipelineResource,
      scopes: ["aomi:read", "offline_access"],
    });
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(acquire.mock.calls[0]?.[0]).toMatchObject({
      resource: apiResource,
      scopes: ["aomi:read", "aomi:act", "offline_access"],
    });

    // A scope the held sign-in lacks widens it rather than starting another.
    await manager.tokenProvider({
      resource: agentResource,
      scopes: ["aomi:execute"],
    });
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(acquire.mock.calls[1]?.[0]).toMatchObject({
      resource: apiResource,
      scopes: ["aomi:read", "aomi:act", "offline_access", "aomi:execute"],
    });

    // MCP keeps its own exact grant, without the sign-in extras.
    await manager.tokenProvider({
      resource: agentMcpResource,
      scopes: ["aomi:read"],
    });
    expect(acquire).toHaveBeenCalledTimes(3);
    expect(acquire.mock.calls[2]?.[0]).toMatchObject({
      resource: agentMcpResource,
      scopes: ["aomi:read"],
    });

    await manager.revoke(pipelineResource);
    expect((await manager.grants()).map((item) => item.resource)).toEqual([
      agentMcpResource,
    ]);
  });

  it.each([
    ["/v1", agentResource, apiResource],
    ["MCP", agentMcpResource, agentMcpResource],
  ] as const)(
    "removes invalid %s grants and rejects refresh scope expansion",
    async (_label, resource, held) => {
      const manager = createAomiOAuthGrantManager({
        issuer,
        clientId,
        initial: [grant(held, "held", ["aomi:read"])],
        refresh: async (current) => ({
          ...current,
          scopes: [...current.scopes, "aomi:act"],
        }),
        now: () => 1,
      });
      await expect(
        manager.tokenProvider({ resource, scopes: ["aomi:read"] }),
      ).rejects.toBeInstanceOf(AomiOAuthError);
      await expect(manager.grants()).resolves.toEqual([]);
    },
  );
});

describe("createAomiDeviceGrantManager", () => {
  it.each([undefined, "", "  "])(
    "needs a client ID (%j) when the server registers none",
    async (missing) => {
      const portal = "https://portal.example";
      const fetch = vi.fn(async () =>
        Response.json({
          issuer: `${portal}/api/auth`,
          authorization_endpoint: `${portal}/api/auth/oauth2/authorize`,
          token_endpoint: `${portal}/api/auth/oauth2/token`,
          revocation_endpoint: `${portal}/api/auth/oauth2/revoke`,
          device_authorization_endpoint: `${portal}/api/auth/device/code`,
          jwks_uri: `${portal}/api/auth/jwks`,
        }),
      );
      await expect(
        createAomiDeviceGrantManager({
          portalBaseUrl: portal,
          clientId: missing,
          fetch,
          onVerification: () => {},
        }),
      ).rejects.toThrow(/no client registration/);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("preserves HTTP status and descriptions on OAuth token errors", async () => {
    const metadata = {
      issuer,
      authorization_endpoint: "https://portal.example/api/auth/oauth2/authorize",
      token_endpoint: "https://portal.example/api/auth/oauth2/token",
      revocation_endpoint: "https://portal.example/api/auth/oauth2/revoke",
      device_authorization_endpoint: "https://portal.example/api/auth/device/code",
      jwks_uri: "https://portal.example/api/auth/jwks",
    };
    const runWithTokenResponse = (tokenResponse: Response) => {
      let calls = 0;
      return acquireAomiDeviceGrant({
        metadata,
        clientId,
        request: { resource: apiResource, scopes: ["aomi:read"] },
        onVerification: () => {},
        fetch: vi.fn(async () => {
          calls += 1;
          if (calls === 1) {
            return Response.json({
              device_code: "dev-1",
              user_code: "ABCD",
              verification_uri: "https://portal.example/oauth/device",
              expires_in: 60,
              interval: 0,
            });
          }
          return tokenResponse;
        }),
      });
    };

    await expect(
      runWithTokenResponse(new Response("", { status: 500 })),
    ).rejects.toMatchObject({
      name: "AomiOAuthError",
      code: "token_error",
      status: 500,
      message: "token_error (HTTP 500)",
    });

    await expect(
      runWithTokenResponse(
        Response.json(
          { error: "access_denied", error_description: "User denied" },
          { status: 400 },
        ),
      ),
    ).rejects.toMatchObject({
      name: "AomiOAuthError",
      code: "access_denied",
      status: 400,
      message: "User denied",
    });
  });
});
