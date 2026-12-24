// @vitest-environment node
// Fetch plumbing only — node keeps Request/AbortSignal in one realm (jsdom
// mixes undici's Request with its own AbortSignal and the constructor's
// brand check rejects the cross-realm signal).
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRequestedAgentConfig,
  withDebugLogging,
} from "./portal-client-options";

const PAGE_HREF = "http://localhost:3000/";

beforeEach(() => {
  vi.stubGlobal("window", { location: { href: PAGE_HREF } });
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

describe("withDebugLogging", () => {
  it("uses the Portal namespace for private chat, preserving request bodies and auth", async () => {
    const origin = "https://demo--8078--preview.chatgpt.site";
    vi.stubGlobal("window", { location: new URL(origin) });
    const seen: Request[] = [];
    const send = withDebugLogging("test.fetch", async (input, init) => {
      seen.push(new Request(input, init));
      return new Response("{}");
    });
    const source = new Request(origin + "/v1/agent/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"message":"hello"}',
    });
    await send(source, { headers: { "idempotency-key": "keep" } });
    expect(source.bodyUsed).toBe(false);
    expect(seen[0]?.url).toBe(origin + "/api/aomi/chat");
    expect(seen[0]?.headers.get("idempotency-key")).toBe("keep");
    expect(await seen[0]?.text()).toBe('{"message":"hello"}');
    await send("/v1/agent/chat/test/stream?cursor=abc");
    await send("/v1/agent/sessions");
    await send("https://example.org/v1/agent/chat");
    await send("/v1/agent/chatter");
    expect(seen.slice(1).map((r) => r.url)).toEqual([
      origin + "/api/aomi/chat/test/stream?cursor=abc",
      origin + "/api/aomi/sessions",
      "https://example.org/v1/agent/chat",
      origin + "/v1/agent/chatter",
    ]);
  });

  it("does not mistake preview admission failures for expired guest sessions", async () => {
    vi.stubGlobal("window", {
      location: new URL("https://demo--8078--preview.chatgpt.site"),
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const denied = new Response(null, {
      status: 401,
      headers: { "x-error-json": "1" },
    });
    const blocked = withDebugLogging("test.fetch", async () => denied);
    await expect(blocked("/v1/agent/sessions")).rejects.toThrow(
      "private preview",
    );
    const expired = withDebugLogging(
      "test.fetch",
      async () => new Response(null, { status: 401 }),
    );
    expect((await expired("/v1/agent/sessions")).status).toBe(401);
  });

  it("authenticates only same-origin public catalogs at the private preview gateway", async () => {
    vi.stubGlobal("window", {
      location: new URL("https://demo--8078--preview.chatgpt.site/"),
    });
    const fetchImpl = vi.fn(async () => new Response("{}"));
    const wrapped = withDebugLogging("test.fetch", fetchImpl);
    const init = { credentials: "omit" } as const;
    await wrapped("/api/public/catalog/packages", init);
    await wrapped("/api/public/catalog/models", init);
    await wrapped("https://example.org/api/public/catalog/packages", init);
    await wrapped("/api/account", init);
    await wrapped("/api/public/catalog/models", { ...init, method: "POST" });
    for (const n of [1, 2]) {
      expect(fetchImpl).toHaveBeenNthCalledWith(n, expect.any(String), {
        credentials: "same-origin",
        cache: "no-store",
      });
    }
    for (const n of [3, 4, 5]) {
      expect(fetchImpl).toHaveBeenNthCalledWith(
        n,
        expect.any(String),
        expect.objectContaining({ credentials: "omit" }),
      );
    }
  });

  it("passes Request inputs through untouched", async () => {
    // Regression: rebuilding via `new Request(url, request)` treated the
    // Request as a RequestInit, turning its buffered body into a stream —
    // POST /api/exec/simulate then left the page with an empty body (or died
    // with ERR_ALPN_NEGOTIATION_FAILED on plain-http localhost).
    const seen: Array<RequestInfo | URL> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      seen.push(input);
      return new Response("{}", { status: 200 });
    });
    const wrapped = withDebugLogging(
      "test.fetch",
      fetchImpl as unknown as typeof fetch,
    );

    const request = new Request("http://localhost:3000/api/exec/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"transactions":[]}',
    });
    await wrapped(request);

    expect(seen).toEqual([request]);
    expect(request.bodyUsed).toBe(false);
    expect(await request.clone().text()).toBe('{"transactions":[]}');
  });

  it("resolves string inputs against the page origin and forwards init", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const wrapped = withDebugLogging(
      "test.fetch",
      fetchImpl as unknown as typeof fetch,
    );

    const init: RequestInit = { method: "POST", body: '{"a":1}' };
    await wrapped("/api/exec/simulate", init);

    const [input, forwardedInit] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(input).toBe(new URL("/api/exec/simulate", PAGE_HREF).toString());
    expect(forwardedInit).toBe(init);
  });
});

describe("getRequestedAgentConfig", () => {
  it("reads the one canonical slug and its lock flag", () => {
    expect(
      getRequestedAgentConfig("?agent=publisher%2Fname&lock_agent=1"),
    ).toEqual({ agent: "publisher/name", locked: true });
    expect(getRequestedAgentConfig("")).toEqual({ agent: null, locked: false });
  });
});
