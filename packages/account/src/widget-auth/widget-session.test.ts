// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ identity: vi.fn() }));
vi.mock("../db/queries", () => ({
  findAomiUserById: async () => ({ id: "user-1" }),
  findAuthIdentityById: mocks.identity,
}));
import type { WidgetAuthStore, WidgetAuthTicket } from "./store";
import {
  issueWidgetSession,
  resolveWidgetSession,
  revokeWidgetSession,
  validateWidgetSessionBinding,
} from "./session";
import { observedWidgetOrigin } from "./origin";

function memoryStore() {
  const tickets = new Map<
    string,
    { ticket: WidgetAuthTicket; expiresAt: Date }
  >();
  const store: WidgetAuthStore = {
    write: async ({ identifier, ticket, expiresAt }) => {
      tickets.set(identifier, { ticket, expiresAt });
    },
    read: async ({ identifier, now }) => {
      const value = tickets.get(identifier);
      return value && value.expiresAt > now ? value.ticket : null;
    },
    consume: async ({ identifier, now }) => {
      const value = tickets.get(identifier);
      tickets.delete(identifier);
      return value && value.expiresAt > now ? value.ticket : null;
    },
    delete: async ({ identifier }) => tickets.delete(identifier),
  };
  return { store, tickets };
}

describe("widget sessions", () => {
  it("stores only a hash, binds the token to origin, expires, and revokes", async () => {
    const { store, tickets } = memoryStore();
    const now = new Date("2030-01-01T00:00:00.000Z");
    const session = await issueWidgetSession({
      userId: "user-1",
      origin: "https://consumer.example",
      authMethod: "siwe",
      now,
      ttlSeconds: 60,
      store,
    });
    expect(session.token).toMatch(/^aomi_wst_/);
    expect([...tickets.keys()].join(" ")).not.toContain(session.token);
    expect(JSON.stringify([...tickets.values()])).not.toContain(session.token);

    const request = new Request("https://portal.example/api/account", {
      headers: {
        Authorization: `Bearer ${session.token}`,
        Origin: "https://consumer.example",
      },
    });
    await expect(
      resolveWidgetSession({
        request,
        now,
        store,
        isUserActive: async () => true,
      }),
    ).resolves.toMatchObject({ userId: "user-1", authMethod: "siwe" });

    const wrongOrigin = new Request(request, {
      headers: {
        Authorization: `Bearer ${session.token}`,
        Origin: "https://attacker.example",
      },
    });
    await expect(
      resolveWidgetSession({
        request: wrongOrigin,
        now,
        store,
        isUserActive: async () => true,
      }),
    ).resolves.toBeNull();
    await expect(
      resolveWidgetSession({
        request,
        now,
        store,
        isUserActive: async () => false,
      }),
    ).resolves.toBeNull();
    await expect(
      resolveWidgetSession({
        request,
        now: new Date(now.getTime() + 61_000),
        store,
        isUserActive: async () => true,
      }),
    ).resolves.toBeNull();
    await expect(
      revokeWidgetSession({
        request,
        now,
        store,
        isUserActive: async () => true,
      }),
    ).resolves.toBe(true);
    expect(tickets.size).toBe(0);
  });

  it("checks the live identity and application on reads and OAuth handoffs", async () => {
    vi.stubEnv("PRIVY_APP_ID", "enabled-app");
    const { store, tickets } = memoryStore();
    const origin = "https://consumer.example";
    const login = {
      userId: "user-1",
      authMethod: "privy",
      providerIdentityId: "23",
      origin,
      store,
    };
    const session = await issueWidgetSession(login);
    const request = new Request("https://portal.example", {
      headers: { Authorization: `Bearer ${session.token}`, Origin: origin },
    });
    const check = () =>
      Promise.all([
        resolveWidgetSession({ request, store }),
        validateWidgetSessionBinding({
          ...login,
          identifier: [...tickets.keys()][0]!,
        }),
      ]);
    const identity = {
      userId: login.userId,
      provider: login.authMethod,
      issuerEnvironment: "privy:prod",
      tenantId: "enabled-app",
      revokedAt: null,
    };
    mocks.identity.mockResolvedValue(identity);
    expect(await check()).toMatchObject([{ userId: "user-1" }, true]);
    for (const invalid of [
      null,
      { ...identity, userId: "user-2" },
      { ...identity, tenantId: "other-app" },
      { ...identity, issuerEnvironment: "other" },
      { ...identity, revokedAt: new Date() },
    ]) {
      mocks.identity.mockResolvedValue(invalid);
      expect(await check()).toEqual([null, false]);
    }
    vi.unstubAllEnvs();
  });

  it.each([
    ["retired", "23"],
    ["retired", undefined],
    ["privy", undefined],
  ])(
    "refuses unavailable or unbound %s sessions (%s)",
    async (authMethod, providerIdentityId) => {
      const { store } = memoryStore();
      const origin = "https://consumer.example";
      const session = await issueWidgetSession({
        userId: "user-1",
        authMethod: authMethod!,
        providerIdentityId,
        origin,
        store,
      });
      const request = new Request("https://portal.example", {
        headers: { Authorization: `Bearer ${session.token}`, Origin: origin },
      });
      await expect(
        resolveWidgetSession({ request, store }),
      ).resolves.toBeNull();
      await expect(revokeWidgetSession({ request, store })).resolves.toBe(true);
    },
  );

  it("requires explicit secure origins, with localhost HTTP in every environment", () => {
    expect(
      observedWidgetOrigin(
        new Request("https://portal.example", {
          headers: { Origin: "https://consumer.example" },
        }),
        "production",
      ),
    ).toBe("https://consumer.example");
    expect(
      observedWidgetOrigin(
        new Request("https://portal.example", {
          headers: { Origin: "http://localhost:3001" },
        }),
        "development",
      ),
    ).toBe("http://localhost:3001");
    expect(
      observedWidgetOrigin(
        new Request("https://portal.example", {
          headers: { Origin: "http://localhost:3001" },
        }),
        "production",
      ),
    ).toBe("http://localhost:3001");
    expect(
      observedWidgetOrigin(
        new Request("https://portal.example", {
          headers: { Origin: "http://192.168.1.20:3001" },
        }),
        "production",
      ),
    ).toBeNull();
    expect(
      observedWidgetOrigin(new Request("https://portal.example")),
    ).toBeNull();
  });
});
