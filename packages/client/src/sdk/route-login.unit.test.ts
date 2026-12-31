import { describe, expect, it, vi } from "vitest";
import type { AomiOAuthGrant } from "../authorization";
import { Aomi } from "./aomi";
import { oauth } from "./auth";
import { wrapFetchWithPublicApiAuthorization } from "../client";

const ORIGIN = "https://aomi.chat";
const issuer = `${ORIGIN}/api/auth`;
const grant = (...scopes: string[]): AomiOAuthGrant => ({
  issuer,
  clientId: "cli",
  accessToken: "token",
  expiresAt: Date.now() + 600_000,
  resource: `${ORIGIN}/v1`,
  scopes: [...scopes, "offline_access"],
});

/** The portal. A device approval is asked for by the first call that needs it. */
function portal(
  initial?: AomiOAuthGrant[],
  clientId?: string,
  refusal?: () => Response,
) {
  const calls: [string, string | null][] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (pathname.includes("/.well-known/"))
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/oauth2/authorize`,
        token_endpoint: `${issuer}/oauth2/token`,
        registration_endpoint: `${issuer}/oauth2/register`,
        device_authorization_endpoint: `${issuer}/device/code`,
        revocation_endpoint: `${issuer}/oauth2/revoke`,
        jwks_uri: `${issuer}/jwks`,
      });
    if (pathname.startsWith("/api/auth/"))
      throw new Error(`login started: ${pathname}`);
    calls.push([pathname, new Headers(init?.headers).get("authorization")]);
    if (refusal) return refusal();
    return Response.json({ wallets: [], workflows: [], points: [], ok: true });
  });
  const aomi = new Aomi({
    baseUrl: ORIGIN,
    fetch: fetch as typeof globalThis.fetch,
    auth: oauth({ clientId, initial, onCode: () => {} }),
  });
  return { aomi, calls, fetch };
}
const price = { asset: "eip155:1/native", span: "7d" } as const;

describe("an OAuth login on workflow, schedule, portfolio and price calls", () => {
  it("sends its token", async () => {
    const { aomi, calls } = portal([grant("aomi:read", "aomi:act")], "cli");
    await aomi.workflows.list();
    await aomi.workflows.run("w", { version: 1, inputs: {} });
    await aomi.workflows.schedules.pause("s");
    await aomi.workflows.schedules.renew("s", "r");
    await aomi.workflows.schedules.dismiss("s", "r");
    await aomi.portfolio.get({ wallets: ["w_1"], stored: true });
    await aomi.portfolio.chooseToken("eip155:1", "0x1", "hidden");
    await aomi.portfolio.priceHistory(price);
    expect(calls).toEqual(
      [
        "/v1/account/workflows",
        "/v1/account/workflows/w/run",
        "/v1/account/schedules/s/pause",
        "/v1/account/schedules/s/requests/r/renew",
        "/v1/account/schedules/s/requests/r/dismiss",
        "/v1/portfolio",
        "/v1/portfolio/token-choice",
        "/v1/prices/history",
      ].map((path) => [path, "Bearer token"]),
    );
  });

  it("reads a public address without a login, registering nothing", async () => {
    const { aomi, calls, fetch } = portal();
    await aomi.portfolio.get({ wallets: ["0x1"], stored: true });
    await aomi.portfolio.priceHistory(price);
    expect(calls).toEqual([
      ["/v1/portfolio", null],
      ["/v1/prices/history", null],
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    // Anything of the account's own still asks.
    await expect(aomi.workflows.list()).rejects.toThrow("login started");
    await expect(
      aomi.portfolio.chooseToken("eip155:1", "0x1", null),
    ).rejects.toThrow("login started");
  });

  it("asks to widen a login that lacks the scope, as any other route does", async () => {
    const { aomi, calls } = portal([grant("account:usage:read")], "cli");
    await expect(aomi.account.wallets.list()).rejects.toThrow("login started");
    await expect(
      aomi.portfolio.get({ wallets: ["0x1"], stored: true }),
    ).rejects.toThrow("login started");
    await expect(aomi.workflows.list()).rejects.toThrow("login started");
    expect(calls).toEqual([]);
  });
});

it("creates no guest for a portfolio read, and answers a refusal once", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ wallets: [] }))
    .mockResolvedValueOnce(new Response("", { status: 401 }));
  const guest = new Aomi({ baseUrl: ORIGIN, fetch });
  await guest.portfolio.get({ wallets: ["0x1"], stored: true });
  await expect(
    guest.portfolio.get({ wallets: ["w_1"], stored: true }),
  ).rejects.toMatchObject({ status: 401 });
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/v1/portfolio",
    "/v1/portfolio",
  ]);
});

it("never answers an expired login with an anonymous read", async () => {
  const { aomi, calls } = portal([grant("aomi:read")], "cli", () =>
    Response.json({ error: "invalid_token" }, { status: 401 }),
  );
  await expect(
    aomi.portfolio.get({ wallets: ["w_1"], stored: true }),
  ).rejects.toMatchObject({ code: "insufficient_scope" });
  expect(calls).toEqual([["/v1/portfolio", "Bearer token"]]);
});

it("passes on that only the Portal may do it, without a retry", async () => {
  const { aomi, calls } = portal([grant("aomi:act")], "cli", () =>
    Response.json({ error: "portal_required" }, { status: 403 }),
  );
  await expect(aomi.workflows.schedules.resume("s")).rejects.toMatchObject({
    status: 403,
    code: "portal_required",
  });
  expect(calls).toHaveLength(1);
});

it("starts no login for a public read when only another resource is signed in", async () => {
  const { aomi, calls } = portal([
    { ...grant("aomi:read"), resource: `${ORIGIN}/v1/mcp` },
  ]);
  await aomi.portfolio.get({ wallets: ["0x1"], stored: true });
  expect(calls).toEqual([["/v1/portfolio", null]]);
});

it("keeps a guest's thread the guest's, and an account's workflows the account's", async () => {
  const sent: (string | null)[] = [];
  const fetch = async (_: unknown, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("authorization"));
    return Response.json({});
  };
  const send = wrapFetchWithPublicApiAuthorization({
    baseUrl: ORIGIN,
    fetch,
    guest: async () => "guest",
  });
  const headers = { authorization: "Bearer account" };
  await send(`${ORIGIN}/api/thread/model`, { method: "POST", headers });
  await send(`${ORIGIN}/v1/account/workflows`, { headers });
  expect(sent).toEqual(["Bearer guest", "Bearer account"]);
});
