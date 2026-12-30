// Aomi Build API paths, shared by the app and its tests.
//
// Isomorphic — imported by client call sites, server route handlers, and tests.
// The Edge serves the control plane; the Build server owns sandbox runs and
// integrations. Backend-contract paths remain owned by their Rust services.

const BUILD_API = "/api/build";

export const API_PATHS = {
  build: {
    auth: {
      github: {
        login: `${BUILD_API}/auth/github/login`,
        callback: `${BUILD_API}/auth/github/callback`,
        status: `${BUILD_API}/auth/github/status`,
        signout: `${BUILD_API}/auth/github/signout`,
        devSignIn: `${BUILD_API}/auth/github/dev-sign-in`,
      },
    },
    cli: {
      login: `${BUILD_API}/cli/login`,
      exchange: `${BUILD_API}/cli/exchange`,
      status: `${BUILD_API}/cli/status`,
    },
    compile: `${BUILD_API}/runs/compile`,
    publisher: `${BUILD_API}/publishers/me`,
    agent: (name: string) => `${BUILD_API}/agents/${encodeURIComponent(name)}`,
    agentReleases: (name: string) =>
      `${BUILD_API}/agents/${encodeURIComponent(name)}/releases`,
    agentPromote: (name: string) =>
      `${BUILD_API}/agents/${encodeURIComponent(name)}/promote`,
    package: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}`,
    packageReleases: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/releases`,
    packageTokens: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/tokens`,
    archive: (kind: "agent" | "package", name: string) =>
      `${BUILD_API}/${kind}s/${encodeURIComponent(name)}/archive`,
    agentSites: (name: string) =>
      `${BUILD_API}/agents/${encodeURIComponent(name)}/sites`,
    packageListing: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/listing`,
    packagePromote: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/promote`,
    packageSecret: (name: string, slot: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/secrets/${encodeURIComponent(slot)}`,
    packageCodes: (name: string) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/codes`,
    packageCode: (name: string, id: number) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/codes/${id}`,
    packageGrant: (name: string, id: number) =>
      `${BUILD_API}/packages/${encodeURIComponent(name)}/grants/${id}`,
    keys: `${BUILD_API}/keys`,
    operate: {
      channels: `${BUILD_API}/operate/channels`,
      channelCommandSecret: (channelId: string) =>
        `${BUILD_API}/operate/channels/${encodeURIComponent(channelId)}/command-secret`,
      channelWebhook: (channelId: string) =>
        `${BUILD_API}/operate/channels/${encodeURIComponent(channelId)}/webhook`,
      modelKeys: `${BUILD_API}/operate/model-keys`,
      transactions: `${BUILD_API}/operate/transactions`,
      usage: `${BUILD_API}/operate/usage`,
      logs: `${BUILD_API}/operate/logs`,
      observability: `${BUILD_API}/operate/observability`,
      payments: `${BUILD_API}/operate/payments`,
      observabilityDetail: (agentId: number) => {
        const params = new URLSearchParams({
          agentId: String(agentId),
        });
        return `${BUILD_API}/operate/observability/detail?${params}`;
      },
    },
    integrations: {
      base: `${BUILD_API}/integrations`,
    },
    e2e: {
      execute: "/api/dev/e2e/execute",
      wallet: "/api/dev/e2e/wallet",
    },
  },
} as const;
