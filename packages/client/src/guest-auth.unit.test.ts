import { afterEach, describe, expect, it, vi } from "vitest";
import { AomiClient, wrapFetchWithPublicApiAuthorization } from "./client";
import { AgentApiError } from "./agent/transport";
import {
  createGuestSessionProvider,
  GuestSignInError,
  withBrowserSessionTransition,
} from "./guest-auth";

afterEach(() => vi.unstubAllGlobals());
const origin = "https://aomi.chat";
const session = (anonymous = false) => ({
  session: { id: "existing" },
  user: { id: "user-existing", isAnonymous: anonymous },
});

describe("guest connection diagnostics", () => {
  it.each([
    ["api.aomi.dev", "aomi.chat"],
    ["api-staging.aomi.dev", "staging.aomi.chat"],
  ])(
    "explains a raw backend 404 on %s without retrying elsewhere",
    async (backend, portal) => {
      vi.stubGlobal("location", undefined);
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(new Response(null, { status: 404 }));
      const guest = createGuestSessionProvider({
        baseUrl: `https://${backend}`,
        fetch,
      });

      await expect(guest()).rejects.toThrow(
        `Aomi guest sign-in failed with HTTP 404 at https://${backend} (/api/auth/guest). This is a backend origin; guest sign-in requires the Portal origin at https://${portal}. Check baseUrl.`,
      );
      expect(fetch).toHaveBeenCalledOnce();
      expect(String(fetch.mock.calls[0]?.[0])).toBe(
        `https://${backend}/api/auth/guest`,
      );
    },
  );

  it("reports a rate-limited guest sign-in with its Retry-After", async () => {
    vi.stubGlobal("location", undefined);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        Response.json(
          { error: "rate_limited" },
          { status: 429, headers: { "retry-after": "42" } },
        ),
      );
    const guest = createGuestSessionProvider({ baseUrl: origin, fetch });

    const error = await guest().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GuestSignInError);
    expect(error).toMatchObject({
      status: 429,
      code: "guest_rate_limited",
      retryAfterSeconds: 42,
    });
  });

  it("redacts credentials, query strings and response bodies from connection errors", async () => {
    vi.stubGlobal("location", undefined);
    const guest = createGuestSessionProvider({
      baseUrl: "https://user:password@custom.example/private?token=secret",
      fetch: async () => new Response("private response", { status: 404 }),
    });

    await expect(guest()).rejects.toThrow(
      /^Aomi guest sign-in failed with HTTP 404 at https:\/\/custom.example \(\/api\/auth\/guest\)\. Check that baseUrl points to the Portal origin\.$/,
    );
  });

  it("does not diagnose an authorization refusal as a missing route", async () => {
    vi.stubGlobal("location", undefined);
    const guest = createGuestSessionProvider({
      baseUrl: "https://api-staging.aomi.dev",
      fetch: async () => new Response(null, { status: 403 }),
    });

    await expect(guest()).rejects.toThrow(
      "Aomi guest sign-in failed with HTTP 403 at https://api-staging.aomi.dev (/api/auth/guest).",
    );
  });

  it("reports the widget route for a cross-origin browser failure", async () => {
    vi.stubGlobal("location", { origin: "https://vendor.example" });
    const guest = createGuestSessionProvider({
      baseUrl: origin,
      fetch: async () => new Response(null, { status: 404 }),
    });

    await expect(guest()).rejects.toThrow(
      "HTTP 404 at https://aomi.chat (/api/auth/guest).",
    );
  });

  it("exposes the same transport diagnosis to a direct SDK consumer", async () => {
    vi.stubGlobal("location", undefined);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 404 }));
    const client = new AomiClient({
      baseUrl: "https://api-staging.aomi.dev",
      fetch,
    });

    await expect(
      client.requestResponse("POST", "/v1/agent/chat", {}),
    ).rejects.toThrow(
      "Aomi guest sign-in failed with HTTP 404 at https://api-staging.aomi.dev (/api/auth/guest). This is a backend origin; guest sign-in requires the Portal origin at https://staging.aomi.chat. Check baseUrl.",
    );
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("interactive guest preparation", () => {
  it("does not restore a prepared guest after its owner cleared it", async () => {
    vi.stubGlobal("location", { origin });
    const read = Promise.withResolvers<Response>();
    const fetch = vi
      .fn()
      .mockReturnValueOnce(read.promise)
      .mockResolvedValueOnce(Response.json(session()));
    const guest = createGuestSessionProvider({ baseUrl: origin, fetch });
    const prepared = guest.prepare!();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    guest.clear();
    read.resolve(Response.json(session(true)));
    await prepared;
    expect(guest.getIdentity!()).toBeNull();
    await guest.prepare!();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps a rejected widget guest on the first send and the next attempt", async () => {
    vi.stubGlobal("location", { origin: "https://vendor.example" });
    const fetch = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/api/auth/guest")
        ? Response.json({
            access_token: "aomi_wst_guest",
            user: { id: "guest" },
          })
        : Response.json({ error: { code: "invalid_token" } }, { status: 401 }),
    );
    const guest = createGuestSessionProvider({ baseUrl: origin, fetch });
    await guest.prepare!();
    const authorized = wrapFetchWithPublicApiAuthorization({
      baseUrl: origin,
      fetch,
      guest,
    });
    for (let send = 0; send < 2; send++)
      await expect(
        authorized(origin + "/v1/agent/chat", {
          method: "POST",
          headers: { "x-session-id": "chat" },
        }),
      ).rejects.toMatchObject({ code: "guest_chat_denied", retryable: false });
    expect(
      fetch.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(["/api/auth/guest", "/v1/agent/chat", "/v1/agent/chat"]);
  });

  it("refuses to resend a chat request under a renewed guest", async () => {
    vi.stubGlobal("location", { origin: "https://vendor.example" });
    let subject = 0;
    let expired = false;
    const posts: string[] = [];
    const fetch = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        if (String(url).endsWith("/api/auth/guest"))
          return Response.json({
            access_token: `aomi_wst_${++subject}`,
            user: { id: `guest-${subject}` },
          });
        const token = new Headers(init?.headers).get("authorization")!;
        posts.push(token);
        return new Response(null, { status: expired ? 401 : 200 });
      },
    );
    const guest = createGuestSessionProvider({ baseUrl: origin, fetch });
    const authorized = wrapFetchWithPublicApiAuthorization({
      baseUrl: origin,
      fetch,
      guest,
    });
    const options = { method: "POST", headers: { "x-session-id": "old-chat" } };
    await authorized(`${origin}/v1/agent/chat`, options);
    expired = true;
    await expect(
      authorized(`${origin}/v1/agent/chat`, options),
    ).rejects.toMatchObject({
      name: "AgentApiError",
      code: "guest_identity_changed",
      status: 401,
      retryable: false,
    });
    expect(posts).toEqual(["Bearer aomi_wst_1", "Bearer aomi_wst_1"]);
    expect(guest.getIdentity?.()).toBe("guest-2");
    expired = false;
    await authorized(`${origin}/v1/agent/chat`, {
      method: "POST",
      headers: { "x-session-id": "fresh-chat" },
    });
    expect(posts).toEqual([
      "Bearer aomi_wst_1",
      "Bearer aomi_wst_1",
      "Bearer aomi_wst_2",
    ]);
    expect(subject).toBe(2);
  });

  it.each([401, 403])(
    "does not rotate a guest for an Agent refusal (%s)",
    async (status) => {
      vi.stubGlobal("location", { origin: "https://vendor.example" });
      let acquisitions = 0;
      const fetch = vi.fn(async (url: string | URL | Request) => {
        if (String(url).endsWith("/api/auth/guest")) {
          acquisitions++;
          return Response.json({
            access_token: "aomi_wst_guest",
            user: { id: "guest" },
          });
        }
        return Response.json(
          { error: { code: "agent_key_not_scoped" } },
          { status },
        );
      });
      const guest = createGuestSessionProvider({ baseUrl: origin, fetch });
      const authorized = wrapFetchWithPublicApiAuthorization({
        baseUrl: origin,
        fetch,
        guest,
      });
      expect(
        (
          await authorized(`${origin}/v1/agent/chat`, {
            method: "POST",
            headers: { "x-session-id": "chat" },
          })
        ).status,
      ).toBe(status);
      expect(acquisitions).toBe(1);
    },
  );
  it("stays passive on load, coalesces interaction, and makes immediate Send join the pending cookie", async () => {
    vi.stubGlobal("location", { origin });
    let finish!: (response: Response) => void;
    const fetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/get-session")) return Response.json(null);
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    });
    const guest = createGuestSessionProvider({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
    });
    await guest();
    expect(fetch).not.toHaveBeenCalled();
    const first = guest.prepare!();
    const second = guest.prepare!();
    const upstream = vi.fn(async () => new Response(null, { status: 200 }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      baseUrl: origin,
      fetch: upstream as typeof globalThis.fetch,
      guest,
    });
    const send = authorized(`${origin}/v1/agent/chat`, { method: "POST" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(upstream).not.toHaveBeenCalled();
    finish(Response.json({}));
    await Promise.all([first, second, send]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0][0])).toBe(
      `${origin}/api/auth/get-session`,
    );
    expect(String(fetch.mock.calls[1][0])).toBe(`${origin}/api/auth/guest`);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "preserves an existing signed/anonymous session (anonymous=%s)",
    async (anonymous) => {
      vi.stubGlobal("location", { origin });
      const fetch = vi.fn(async () => Response.json(session(anonymous)));
      const guest = createGuestSessionProvider({
        baseUrl: origin,
        fetch: fetch as typeof globalThis.fetch,
      });
      await guest.prepare!();
      await guest.prepare!();
      await expect(guest()).resolves.toBeNull();
      expect(guest.getIdentity?.()).toBe(anonymous ? "user-existing" : null);
      expect(fetch).toHaveBeenCalledOnce();
      expect(String(fetch.mock.calls[0][0])).toBe(
        `${origin}/api/auth/get-session`,
      );
    },
  );

  it("prepares before a direct Send and admits the first Agent request without a 401", async () => {
    vi.stubGlobal("location", { origin });
    const paths: string[] = [];
    let cookieReady = false;
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      if (path.endsWith("get-session")) return Response.json(null);
      if (path.endsWith("/api/auth/guest")) {
        cookieReady = true;
        return Response.json({});
      }
      return new Response(null, { status: cookieReady ? 200 : 401 });
    });
    const client = new AomiClient({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(
      (
        await client.requestResponse("POST", "/v1/agent/chat", {
          body: { message: "immediate" },
        })
      ).status,
    ).toBe(200);
    expect(paths).toEqual([
      "/api/auth/get-session",
      "/api/auth/guest",
      "/v1/agent/chat",
    ]);
  });

  it("reuses a confirmed same-origin cookie while a 401 still forces the live session guard", async () => {
    vi.stubGlobal("location", { origin });
    const fetch = vi.fn(async () =>
      Response.json({ code: "session_exists" }, { status: 409 }),
    );
    const hint = vi.fn(() => true);
    const guest = createGuestSessionProvider({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
      getCookieSessionAvailable: hint,
    });
    await guest.prepare!();
    expect(fetch).not.toHaveBeenCalled();
    const upstream = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const authorized = wrapFetchWithPublicApiAuthorization({
      baseUrl: origin,
      fetch: upstream as typeof globalThis.fetch,
      guest,
    });
    expect(
      (await authorized(`${origin}/v1/agent/chat`, { method: "POST" })).status,
    ).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).toBe(`${origin}/api/auth/guest`);
  });

  it("does not replace a session when the existing-session check fails", async () => {
    vi.stubGlobal("location", { origin });
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    const client = new AomiClient({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
    });
    await expect(client.prepareGuestSession()).rejects.toThrow(
      "session check failed with HTTP 503",
    );
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).toBe(
      `${origin}/api/auth/get-session`,
    );
  });

  it("checks the session once per short window while the check keeps failing", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { origin });
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    const client = new AomiClient({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
    });
    for (let keystroke = 0; keystroke < 5; keystroke++)
      await expect(client.prepareGuestSession()).rejects.toThrow("HTTP 503");
    expect(fetch).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(client.prepareGuestSession()).rejects.toThrow("HTTP 503");
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("uses the origin-bound bearer lane for a cross-origin embed without reading cookies", async () => {
    vi.stubGlobal("location", { origin: "https://vendor.example" });
    const fetch = vi.fn(
      async (url: string | URL | Request, options?: RequestInit) => {
        if (String(url).endsWith("/api/auth/guest")) {
          expect(options?.credentials).toBe("omit");
          return Response.json({ access_token: "aomi_wst_interactive" });
        }
        expect(new Headers(options?.headers).get("authorization")).toBe(
          "Bearer aomi_wst_interactive",
        );
        return new Response(null, { status: 200 });
      },
    );
    const guest = createGuestSessionProvider({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
      getCookieSessionAvailable: () => true,
    });
    const client = new AomiClient({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
      guest,
    });
    await Promise.all([
      client.prepareGuestSession(),
      client.prepareGuestSession(),
    ]);
    await client.requestResponse("POST", "/v1/agent/chat", {
      body: { message: "embed" },
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0][0])).toBe(`${origin}/api/auth/guest`);
  });

  it("checks the resulting signed-in cookie after an in-flight wallet session transition", async () => {
    vi.stubGlobal("location", { origin });
    let finishWallet!: () => void;
    const wallet = withBrowserSessionTransition(
      () =>
        new Promise<void>((resolve) => {
          finishWallet = resolve;
        }),
    );
    await Promise.resolve();
    const fetch = vi.fn(async () => Response.json(session()));
    const guest = createGuestSessionProvider({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
    });
    const preparation = guest.prepare!();
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
    finishWallet();
    await Promise.all([wallet, preparation]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(String(fetch.mock.calls[0][0])).toBe(
      `${origin}/api/auth/get-session`,
    );
  });

  it("leaves explicitly configured account authentication in control", async () => {
    vi.stubGlobal("location", { origin });
    const fetch = vi.fn();
    const client = new AomiClient({
      baseUrl: origin,
      fetch: fetch as typeof globalThis.fetch,
      getAccountBearer: vi.fn(async () => "signed"),
    });
    await client.prepareGuestSession();
    expect(fetch).not.toHaveBeenCalled();
  });
});
