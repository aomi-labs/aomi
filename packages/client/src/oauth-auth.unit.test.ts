import { afterEach, describe, expect, it, vi } from "vitest";

import { wrapFetchWithPublicApiAuthorization } from "./client";
import {
  createGuestSessionProvider,
  withBrowserSessionTransition,
} from "./guest-auth";
import type { AomiOAuthTokenRequest } from "./authorization";

afterEach(() => vi.unstubAllGlobals());

describe("public API OAuth transport", () => {
  it("requests Agent scopes for durable Commit reads and responses", async () => {
    const upstream = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response("{}", { status: 200 }),
    );
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "agent-token",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    await authorized(
      "https://aomi.chat/api/commits/c0ffee00-0000-4000-8000-000000000001",
      {
        method: "GET",
      },
    );
    await authorized(
      "https://aomi.chat/api/commits/c0ffee00-0000-4000-8000-000000000001/manual",
      {
        method: "POST",
      },
    );

    expect(oauth).toHaveBeenNthCalledWith(1, {
      resource: "https://aomi.chat/v1/agent",
      scopes: ["aomi:read"],
      forceRefresh: false,
    });
    expect(oauth).toHaveBeenNthCalledWith(2, {
      resource: "https://aomi.chat/v1/agent",
      scopes: ["aomi:act"],
      forceRefresh: false,
    });
    for (const call of upstream.mock.calls) {
      expect(new Headers(call[1]?.headers).get("authorization")).toBe(
        "Bearer agent-token",
      );
    }
  });

  it("requests the exact Agent resource and route scope", async () => {
    const upstream = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer agent-token",
        );
        return new Response("{}", { status: 200 });
      },
    );
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "agent-token",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    await authorized("https://aomi.chat/v1/agent/sessions", {
      method: "GET",
    });

    expect(oauth).toHaveBeenCalledWith({
      resource: "https://aomi.chat/v1/agent",
      scopes: ["aomi:read"],
      forceRefresh: false,
    });
  });

  it("authorizes the exact public API roots", async () => {
    const upstream = vi.fn(async () => new Response("{}", { status: 200 }));
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "root-token",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    await authorized("https://aomi.chat/v1/agent", { method: "GET" });
    await authorized("https://aomi.chat/v1/pipeline", { method: "GET" });

    expect(oauth).toHaveBeenNthCalledWith(1, {
      resource: "https://aomi.chat/v1/agent",
      scopes: ["aomi:read"],
      forceRefresh: false,
    });
    expect(oauth).toHaveBeenNthCalledWith(2, {
      resource: "https://aomi.chat/v1/pipeline",
      scopes: ["aomi:read"],
      forceRefresh: false,
    });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it.each(["build", "stage", "simulate", "commit"])(
    "requests execute for a Pipeline %s",
    async (step) => {
      const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
        accessToken: "pipeline-token",
        expiresAt: Date.now() + 60_000,
        resource: request.resource,
        scopes: request.scopes,
      }));
      const authorized = wrapFetchWithPublicApiAuthorization({
        fetch: vi.fn(async () => new Response("{}", { status: 200 })),
        baseUrl: "https://aomi.chat",
        oauth,
      });

      await authorized(`https://aomi.chat/v1/pipeline/evm/${step}`, {
        method: "POST",
      });

      expect(oauth).toHaveBeenCalledWith({
        resource: "https://aomi.chat/v1/pipeline",
        scopes: ["aomi:execute"],
        forceRefresh: false,
      });
    },
  );

  it("requests exact account scopes and steps up signed funding events", async () => {
    const upstream = vi.fn(async () => new Response("{}", { status: 200 }));
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "account-token",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    await authorized("https://aomi.chat/v1/account/credits");
    await authorized("https://aomi.chat/v1/account/statement");
    await authorized("https://aomi.chat/v1/account/credits/funding-events", {
      method: "POST",
      headers: { "payment-signature": "signed" },
    });
    await authorized("https://aomi.chat/v1/account/packages/7", {
      method: "DELETE",
    });

    expect(oauth).toHaveBeenNthCalledWith(4, {
      resource: "https://aomi.chat/v1/account",
      scopes: ["account:packages:write", "account:credentials:write"],
      forceRefresh: false,
    });
    expect(oauth).toHaveBeenNthCalledWith(1, {
      resource: "https://aomi.chat/v1/account",
      scopes: ["account:credits:read"],
      forceRefresh: false,
    });
    expect(oauth).toHaveBeenNthCalledWith(2, {
      resource: "https://aomi.chat/v1/account",
      scopes: ["account:usage:read"],
      forceRefresh: false,
    });
    expect(oauth).toHaveBeenNthCalledWith(3, {
      resource: "https://aomi.chat/v1/account",
      scopes: ["account:credits:fund", "payments:submit"],
      forceRefresh: false,
    });
  });

  it("retries once with a refreshed token after a token failure", async () => {
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: request.forceRefresh ? "fresh" : "stale",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    expect(
      (
        await authorized("https://aomi.chat/v1/pipeline/tool-calls", {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    expect(oauth).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("answers a DPoP nonce challenge with a newly signed proof", async () => {
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 401,
          headers: { "dpop-nonce": "nonce-1" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const dpopProof = vi.fn(
      async ({ nonce }: { nonce?: string }) => `proof:${nonce ?? "initial"}`,
    );
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "dpop-token",
      expiresAt: Date.now() + 60_000,
      resource: request.resource,
      scopes: request.scopes,
      tokenType: "DPoP" as const,
      dpopProof,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      oauth,
    });

    await authorized("https://aomi.chat/v1/agent/chat", {
      method: "POST",
    });

    expect(dpopProof).toHaveBeenCalledTimes(2);
    expect(dpopProof).toHaveBeenLastCalledWith(
      expect.objectContaining({ nonce: "nonce-1" }),
    );
    expect(oauth).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: false }),
    );
  });
});

describe("Better Auth guest bootstrap", () => {
  it("uses the opaque Better Auth session as a bearer in server runtimes", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("location", undefined);
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ token: "server-guest-session" }));
    const guest = createGuestSessionProvider({
      baseUrl: "https://portal.example",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest()).resolves.toBe("server-guest-session");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://portal.example/api/auth/guest",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("accepts Better Auth's session response header in server runtimes", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("location", undefined);
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { user: { id: "guest" } },
          { headers: { "set-auth-token": "header-guest-session" } },
        ),
      );
    const guest = createGuestSessionProvider({
      baseUrl: "https://portal.example",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest()).resolves.toBe("header-guest-session");
  });

  it("uses the origin-bound widget guest route without credentialed CORS", async () => {
    vi.stubGlobal("location", { origin: "https://widget.example" });
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        Response.json({ access_token: "aomi_wst_widget_guest" }),
      );
    const guest = createGuestSessionProvider({
      baseUrl: "https://portal.example",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest()).resolves.toBe("aomi_wst_widget_guest");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://portal.example/api/auth/guest",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("uses the existing same-origin session without probing or creating a guest", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    const fetchImpl = vi.fn();
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest()).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not replace a signed-in session during forced guest acquisition", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: "session_exists" }, { status: 409 }),
      );
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest({ forceRefresh: true })).resolves.toBeNull();
    await expect(guest()).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("/api/auth/guest");
  });

  it("falls back to the anonymous cookie when Better Auth refuses a second anonymous sign-in", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    const fetchImpl = vi.fn().mockResolvedValue(
      Response.json(
        {
          code: "ANONYMOUS_USERS_CANNOT_SIGN_IN_AGAIN_ANONYMOUSLY",
          message: "Anonymous users cannot sign in again anonymously",
        },
        { status: 400 },
      ),
    );
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });

    // The live anonymous cookie IS a working credential; the refusal must
    // not fail the caller's request, and the null result is cached so the
    // provider does not re-POST on every call.
    await expect(guest({ forceRefresh: true })).resolves.toBeNull();
    await expect(guest()).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries a same-origin 401 after establishing the guest cookie", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    const authFetch = vi.fn().mockResolvedValue(Response.json({}));
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: authFetch as typeof fetch,
    });
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://aomi.chat",
      guest,
    });

    expect(
      (await authorized("https://aomi.chat/v1/agent/sessions")).status,
    ).toBe(200);
    expect(authFetch).toHaveBeenCalledTimes(1);
    expect(String(authFetch.mock.calls[0]?.[0])).toContain("/api/auth/guest");
    expect(upstream).toHaveBeenCalledTimes(2);
    for (const [, init] of upstream.mock.calls) {
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
    }
  });

  it.each(["agent_key_required", "agent_key_not_scoped"])(
    "keeps the guest identity when an Agent rejects access (%s)",
    async (code) => {
      vi.stubGlobal("location", { origin: "https://aomi.chat" });
      const authFetch = vi.fn().mockResolvedValue(
        Response.json({
          session: { id: "guest-session" },
          user: { id: "guest-user", isAnonymous: true },
        }),
      );
      const upstream = vi.fn().mockResolvedValue(
        Response.json(
          {
            error: { code, message: "Agent access denied", retryable: false },
          },
          { status: 401 },
        ),
      );
      const authorized = wrapFetchWithPublicApiAuthorization({
        fetch: upstream as typeof fetch,
        baseUrl: "https://aomi.chat",
        guest: createGuestSessionProvider({
          baseUrl: "https://aomi.chat",
          fetch: authFetch as typeof fetch,
        }),
      });

      expect(
        (
          await authorized("https://aomi.chat/v1/agent/chat", {
            method: "POST",
          })
        ).status,
      ).toBe(401);
      expect(upstream).toHaveBeenCalledTimes(1);
      expect(authFetch).toHaveBeenCalledOnce();
      expect(String(authFetch.mock.calls[0][0])).toContain(
        "/api/auth/get-session",
      );
    },
  );

  it.each(["agent_key_not_scoped", "origin_not_allowed"])(
    "does not refresh an OAuth grant for %s",
    async (code) => {
      const upstream = vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { code, message: "Agent access denied" } },
            { status: 403 },
          ),
        );
      const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
        accessToken: "agent-token",
        expiresAt: Date.now() + 60_000,
        resource: request.resource,
        scopes: request.scopes,
      }));
      const authorized = wrapFetchWithPublicApiAuthorization({
        fetch: upstream as typeof fetch,
        baseUrl: "https://aomi.chat",
        oauth,
      });

      expect(
        (
          await authorized("https://aomi.chat/v1/agent/chat", {
            method: "POST",
          })
        ).status,
      ).toBe(403);
      expect(upstream).toHaveBeenCalledTimes(1);
      expect(oauth).toHaveBeenCalledTimes(1);
    },
  );

  it("finishes an in-flight guest session before a wallet session transition", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    let finishGuest!: (response: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finishGuest = resolve;
        }),
    );
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });
    const guestRequest = guest({ forceRefresh: true });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());

    const walletTransition = vi.fn(async () => undefined);
    const walletRequest = withBrowserSessionTransition(walletTransition);
    await Promise.resolve();
    expect(walletTransition).not.toHaveBeenCalled();

    finishGuest(Response.json({}));
    await guestRequest;
    await walletRequest;
    expect(walletTransition).toHaveBeenCalledOnce();
  });

  it("makes a guest retry wait for an active wallet session transition", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    let finishWallet!: () => void;
    const walletRequest = withBrowserSessionTransition(
      () =>
        new Promise<void>((resolve) => {
          finishWallet = resolve;
        }),
    );
    await Promise.resolve();

    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: "session_exists" }, { status: 409 }),
      );
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });
    const guestRequest = guest({ forceRefresh: true });
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();

    finishWallet();
    await walletRequest;
    await expect(guestRequest).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("fails closed when anonymous session establishment is unavailable", async () => {
    vi.stubGlobal("location", { origin: "https://aomi.chat" });
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 503 }));
    const guest = createGuestSessionProvider({
      baseUrl: "https://aomi.chat",
      fetch: fetchImpl as typeof fetch,
    });

    await expect(guest({ forceRefresh: true })).rejects.toThrow(
      "Aomi guest sign-in failed with HTTP 503",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("/api/auth/guest");
  });
});

it.each(["/api/thread/model", "/api/thread/sim/world"])(
  "uses the selected Agent grant for %s",
  async (path) => {
    const upstream = vi.fn(async () => new Response("{}"));
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => ({
      accessToken: "selected-account",
      expiresAt: Date.now() + 60000,
      resource: request.resource,
      scopes: request.scopes,
    }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream,
      baseUrl: "https://aomi.chat",
      oauth,
    });
    await authorized(`https://aomi.chat${path}`, { method: "POST" });
    expect(oauth).toHaveBeenCalledWith({
      resource: "https://aomi.chat/v1/agent",
      scopes: ["aomi:act"],
      forceRefresh: false,
    });
  },
);
