import { describe, expect, it, vi } from "vitest";

import { Aomi } from "./aomi";
import { AccountGraphApiError } from "../account/graph";
import { AomiError, isAomiError } from "../api-error";
import type { AomiOAuthTokenRequest } from "../authorization";
import { bearer } from "./auth";

type Call = { method: string; path: string; body: unknown; csrf: boolean };

function backend(routes: Record<string, (body: unknown) => Response>) {
  const calls: Call[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      method,
      path: url.pathname + url.search,
      body,
      csrf: new Headers(init?.headers).has("x-aomi-csrf"),
    });
    const route = routes[`${method} ${url.pathname}`];
    return route
      ? route(body)
      : Response.json({ error: "unexpected" }, { status: 500 });
  });
  return {
    calls,
    aomi: new Aomi({ baseUrl: "https://chat.example", guest: false, fetch }),
  };
}

describe("aomi.account", () => {
  it("reads the profile and the wallets, and an agent wallet's balances", async () => {
    const { aomi, calls } = backend({
      "GET /v1/account": () =>
        Response.json({
          user: { id: "u1" },
          linkedAccounts: [{ id: "i1", provider: "github", subject: "1" }],
          wallets: [],
          session: { betterAuthUserId: "b1" },
        }),
      "GET /v1/account/wallets": () =>
        Response.json({
          wallets: [
            {
              id: "w_4",
              kind: "agent",
              family: "evm",
              address: "0x8f3a",
              label: "Trading",
              custom_label: null,
              browser_app: null,
              provider: null,
              created_at: 1,
              agent_wallet_id: "aw_1",
              maker_app: null,
            },
          ],
        }),
      "GET /v1/account/agent-wallets/aw_1/balances": () =>
        Response.json({ networks: [] }),
    });

    expect((await aomi.account.me()).user).toEqual({ id: "u1" });
    expect(await aomi.account.logins.list()).toEqual([
      { id: "i1", provider: "github", subject: "1" },
    ]);
    const [trading] = await aomi.account.wallets.list();
    expect(trading?.label).toBe("Trading");
    await expect(aomi.account.wallets.balance(trading!.id)).resolves.toEqual({
      networks: [],
    });
    expect(calls.at(-1)?.path).toBe(
      "/v1/account/agent-wallets/aw_1/balances?family=evm",
    );
  });

  it("requests Instant only for the creating connection and returns the owner's review path", async () => {
    const { aomi, calls } = backend({
      "POST /v1/account/agent-wallets": () =>
        Response.json({ id: "aw_1", name: "Trading" }),
      "POST /v1/account/agent-wallets/aw_1/rules/propose": () =>
        Response.json({
          status: "waiting",
          rules: { pending: { id: "ch_1" } },
        }),
    });
    const wallet = await aomi.account.wallets.createAgentWallet({
      name: "Trading",
      askMode: "instant",
    });
    expect(wallet).toMatchObject({ id: "aw_1", approvalPath: "/rules/ch_1" });
    expect(calls.map((call) => call.body)).toEqual([
      { name: "Trading" },
      { instant_here: true },
    ]);
  });

  it("surfaces proposal errors and retries without recreating the wallet", async () => {
    const { aomi, calls } = backend({
      "POST /v1/account/agent-wallets": () =>
        Response.json({ id: "aw_1", name: "Trading" }),
      "POST /v1/account/agent-wallets/aw_1/rules/propose": vi
        .fn()
        .mockReturnValueOnce(
          Response.json({ error: "scope_denied" }, { status: 403 }),
        )
        .mockReturnValueOnce(
          Response.json({
            status: "waiting",
            rules: { pending: { id: "ch_2" } },
          }),
        ),
    });
    await expect(
      aomi.account.wallets.createAgentWallet({
        id: "aw_1",
        name: "Trading",
        askMode: "instant",
      }),
    ).rejects.toMatchObject({ code: "scope_denied" });
    await expect(aomi.account.wallets.requestInstant("aw_1")).resolves.toBe(
      "/rules/ch_2",
    );
    expect(calls).toHaveLength(3);
  });

  it("creates an agent wallet and puts a thread on both of its keys", async () => {
    const wallet = {
      id: "aw_1",
      name: "Research bot",
      paused: false,
      archived_at: null,
      agent: null,
      last_used_at: null,
      created_at: 1,
      addresses: [
        { family: "evm", address: "0x8f3a", wallet_id: "w_4" },
        { family: "svm", address: "7piy", wallet_id: "w_5" },
      ],
      connections: [],
    };
    const { aomi, calls } = backend({
      "POST /v1/account/agent-wallets": () => Response.json(wallet),
      "PUT /api/thread/wallet": () =>
        Response.json({ active_wallet: { evm: "w_4", svm: "w_5" } }),
    });

    const made = await aomi.account.wallets.createAgentWallet({
      name: "Research bot",
    });
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: { name: "Research bot" },
      csrf: true,
    });
    await expect(
      aomi.account.wallets.use(made, { thread: "t1" }),
    ).resolves.toEqual({ active_wallet: { evm: "w_4", svm: "w_5" } });
    expect(calls.slice(1).map((call) => call.body)).toEqual([
      { agent_wallet_id: made.id },
    ]);
  });

  it("reads, switches and connects packages on the contract paths", async () => {
    const row = { package_id: 9003, id: "aomi/jupiter", enabled: true };
    const { aomi, calls } = backend({
      "GET /api/account/packages": () =>
        Response.json({ agent: { id: "aomi/main" }, packages: [row] }),
      "PUT /api/account/packages/9003/choice": () => Response.json(row),
      "DELETE /api/account/packages/9003/choice": () => Response.json(row),
      "PUT /api/account/packages/9003/secrets/JUP_KEY": () =>
        Response.json({ slot: "JUP_KEY", status: "ready" }),
      "DELETE /api/account/packages/9003/secrets/JUP_KEY": () =>
        Response.json({ status: "missing" }),
      "PUT /api/account/packages/7/choice": () =>
        Response.json({ error: "agent_listed" }, { status: 409 }),
    });

    const catalog = await aomi.account.packages.list({ threadId: "t 1" });
    expect(catalog.packages).toEqual([row]);
    await aomi.account.packages.setChoice(9003, false, { threadId: "t 1" });
    await aomi.account.packages.clearChoice(9003, { threadId: "t 1" });
    await expect(
      aomi.account.packages.setSecret(9003, "JUP_KEY", "v"),
    ).resolves.toEqual({ slot: "JUP_KEY", status: "ready" });
    await expect(
      aomi.account.packages.clearSecret(9003, "JUP_KEY"),
    ).resolves.toEqual({ status: "missing" });
    expect(
      calls.map(({ method, path, body, csrf }) => [method, path, body, csrf]),
    ).toEqual([
      ["GET", "/api/account/packages?thread_id=t%201", undefined, false],
      [
        "PUT",
        "/api/account/packages/9003/choice?thread_id=t%201",
        { enabled: false },
        true,
      ],
      [
        "DELETE",
        "/api/account/packages/9003/choice?thread_id=t%201",
        undefined,
        true,
      ],
      [
        "PUT",
        "/api/account/packages/9003/secrets/JUP_KEY",
        { value: "v" },
        true,
      ],
      ["DELETE", "/api/account/packages/9003/secrets/JUP_KEY", undefined, true],
    ]);
    await expect(aomi.account.packages.setChoice(7, false)).rejects.toSatisfy(
      (error) => error instanceof AccountGraphApiError && error.status === 409,
    );
  });

  it("uses each public package route's OAuth scope and sends the account grant", async () => {
    const origin = "https://api.example";
    const oauth = vi.fn(
      async ({ resource, scopes }: AomiOAuthTokenRequest) => ({
        accessToken: "package-grant",
        resource,
        scopes,
        expiresAt: Number.MAX_SAFE_INTEGER,
      }),
    );
    const calls: string[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer package-grant",
      );
      calls.push(`${init?.method} ${String(url).slice(origin.length)}`);
      return Response.json({});
    });
    const { packages } = new Aomi({ baseUrl: origin, oauth, fetch }).account;
    await packages.list({ threadId: "t 1" });
    await packages.activate("code");
    await packages.setChoice(7, true, { account: "a" });
    await packages.clearChoice(7);
    await packages.setSecret(7, "KEY", "value");
    await packages.clearSecret(7, "KEY");
    await packages.remove(7);
    expect(calls).toEqual([
      "GET /v1/account/packages?thread_id=t%201",
      "POST /v1/account/packages/activate",
      "PUT /v1/account/packages/7/choice?account=a",
      "DELETE /v1/account/packages/7/choice",
      "PUT /v1/account/packages/7/secrets/KEY",
      "DELETE /v1/account/packages/7/secrets/KEY",
      "DELETE /v1/account/packages/7",
    ]);
    expect(oauth.mock.calls.map(([grant]) => grant.resource)).toEqual(
      Array(7).fill(origin + "/v1/account"),
    );
    expect(oauth.mock.calls.map(([grant]) => grant.scopes)).toEqual([
      ["account:packages:read"],
      ["account:packages:write"],
      ["account:packages:write"],
      ["account:packages:write"],
      ["account:credentials:write"],
      ["account:credentials:write"],
      ["account:packages:write", "account:credentials:write"],
    ]);
  });

  it("keeps a required first-party session on its own package path", async () => {
    const oauth = vi.fn(async () => null);
    const getAccountBearer = Object.assign(async () => "session-token", {
      required: true,
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      expect(String(url)).toBe("https://chat.example/api/account/packages");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer session-token",
      );
      return Response.json({ packages: [] });
    });
    const aomi = new Aomi({
      baseUrl: "https://chat.example",
      fetch,
      getAccountBearer,
      oauth,
    });
    await aomi.account.packages.list();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(oauth).not.toHaveBeenCalled();
  });

  it("adds a private package with its code, removes it and reports an invalid code", async () => {
    const row = { package_id: 9100, id: "acme/private", enabled: true };
    const { aomi, calls } = backend({
      "POST /api/account/packages/activate": (body) =>
        (body as { code: string }).code === "good"
          ? Response.json(row)
          : Response.json({ error: "code_invalid" }, { status: 404 }),
      "DELETE /api/account/packages/9100": () =>
        Response.json({ removed: true }),
    });
    await expect(aomi.account.packages.activate("good")).resolves.toEqual(row);
    await expect(aomi.account.packages.activate("bad")).rejects.toSatisfy(
      (error) => error instanceof AccountGraphApiError && error.status === 404,
    );
    await expect(aomi.account.packages.remove(9100)).resolves.toEqual({
      removed: true,
    });
    expect(calls.map(({ method, path, csrf }) => [method, path, csrf])).toEqual(
      [
        ["POST", "/api/account/packages/activate", true],
        ["POST", "/api/account/packages/activate", true],
        ["DELETE", "/api/account/packages/9100", true],
      ],
    );
  });

  it("names the account a package write is for", async () => {
    const { aomi, calls } = backend({
      "POST /api/account/packages/activate": () => Response.json({}),
      "DELETE /api/account/packages/7": () => Response.json({}),
      "PUT /api/account/packages/7/choice": () => Response.json({}),
      "DELETE /api/account/packages/7/choice": () => Response.json({}),
      "PUT /api/account/packages/7/secrets/KEY": () => Response.json({}),
      "DELETE /api/account/packages/7/secrets/KEY": () => Response.json({}),
    });
    const { packages } = aomi.account;
    const as = { account: "acct 1" };
    await packages.activate("good", as);
    await packages.setChoice(7, true, { threadId: "t 1", ...as });
    await packages.clearChoice(7, as);
    await packages.setSecret(7, "KEY", "v", as);
    await packages.clearSecret(7, "KEY", as);
    await packages.remove(7, as);
    expect(calls.map(({ path }) => path)).toEqual([
      "/api/account/packages/activate?account=acct%201",
      "/api/account/packages/7/choice?thread_id=t%201&account=acct%201",
      "/api/account/packages/7/choice?account=acct%201",
      "/api/account/packages/7/secrets/KEY?account=acct%201",
      "/api/account/packages/7/secrets/KEY?account=acct%201",
      "/api/account/packages/7?account=acct%201",
    ]);
  });

  it("raises the limit a request went over, and only while it is the one reviewed", async () => {
    const uni = {
      id: "uni",
      action: "spend" as const,
      token: "usdc",
      limit: { amount: "200", per: "day" as const },
      place: { kind: "app" as const, id: "uniswap" },
    };
    const any = { id: "any", place: { kind: "any_app" as const } };
    const rules = (held: object[]) => ({
      agent_wallet_id: "aw_1",
      wallet_name: "Trading",
      revision: 2,
      rules: held.map((rule) => ({
        rule,
        label: "",
        sentence: "",
        used: "0",
        held: "0",
      })),
      stopped_until: null,
      pending: null,
    });
    const named = { ...uni, name: "Swaps" };
    const { aomi, calls } = backend({
      "GET /v1/account/agent-wallets/aw_1/rules": vi
        .fn()
        .mockReturnValueOnce(Response.json(rules([any, named])))
        .mockReturnValueOnce(
          Response.json(
            rules([any, { ...uni, limit: { amount: "50", per: "day" } }]),
          ),
        )
        .mockReturnValueOnce(Response.json(rules([any])))
        .mockReturnValueOnce(
          Response.json(rules([{ ...any, until: 4_000_000_000 }])),
        ),
      "POST /v1/account/agent-wallets/aw_1/rules": () =>
        Response.json({ status: "waiting", rules: rules([any, named]) }),
    });
    const raised = { ...uni, limit: { amount: "270", per: "day" as const } };
    const reviewed = [
      {
        rule: "uni",
        label: "",
        symbol: "USDC",
        limit: "200",
        used: "120",
        adds: "150",
      },
    ];
    const allow = () => aomi.account.rules.allow("aw_1", raised, reviewed);

    await expect(allow()).resolves.toMatchObject({ status: "waiting" });
    // Only the amount moves: the name given meanwhile stays.
    expect(calls.at(-1)?.body).toEqual({
      rules: [any, { ...named, limit: raised.limit }],
      revision: 2,
    });
    // Lowered or removed since, or a grant added where there was none:
    // nothing is written.
    for (const _ of ["lowered", "removed"])
      await expect(allow()).rejects.toMatchObject({ code: "rules_changed" });
    await expect(
      aomi.account.rules.allow("aw_1", any, []),
    ).rejects.toMatchObject({ code: "rules_changed" });
    expect(calls.filter(({ method }) => method === "POST")).toHaveLength(1);
  });

  it("reads credits and the statement", async () => {
    const { aomi, calls } = backend({
      "GET /v1/account/credits": () => Response.json({ balance_microusd: 5 }),
      "GET /v1/account/statement": () =>
        Response.json({ entries: [], next_cursor: null }),
    });
    await expect(aomi.account.credits.get()).resolves.toEqual({
      balance_microusd: 5,
    });
    await expect(aomi.account.statement({ limit: 5 })).resolves.toEqual({
      entries: [],
      next_cursor: null,
    });
    expect(calls.at(-1)?.path).toBe("/v1/account/statement?limit=5");
  });

  it("carries a merge offer and Retry-After in the error", async () => {
    const offer = {
      ticket: "t1",
      other: {
        name: "Old",
        created_at: "2026-01-01",
        chats: 2,
        wallets: 1,
        credits: "0",
        dropped: [],
      },
    };
    const { aomi } = backend({
      "POST /v1/account/wallets/link": () =>
        Response.json(
          { error: "account_merge_available", ...offer },
          { status: 409, headers: { "retry-after": "3" } },
        ),
      "POST /v1/account/merge": () =>
        Response.json({ moved: { chats: 2, wallets: 1 }, account: {} }),
    });
    const error = await aomi.account.logins
      .link({
        family: "evm",
        address: "0x1",
        chainId: 1,
        nonce: "n",
        message: "m",
        signature: "s",
      })
      .catch((caught: unknown) => caught);
    expect(isAomiError(error, "account_merge_available")).toBe(true);
    expect((error as AccountGraphApiError).mergeOffer).toEqual(offer);
    expect((error as AccountGraphApiError).retryAfter).toBe(3);
    await expect(aomi.account.merge(offer.ticket)).resolves.toMatchObject({
      moved: { chats: 2, wallets: 1 },
    });
  });

  it("reads a builder's own credits under /v1/builder", async () => {
    const { aomi, calls } = backend({
      "GET /v1/builder/credits": () => Response.json({ balance_microusd: 0 }),
    });
    await aomi.builder.credits.get();
    expect(calls[0]?.path).toBe("/v1/builder/credits");
  });

  it("keeps BYOK keys under /v1/account", async () => {
    const { aomi, calls } = backend({
      "POST /v1/account/keys": () =>
        Response.json({ handles: { "BYOK:openai": "$SECRET:BYOK:openai" } }),
      "GET /v1/account/keys": () => Response.json({ names: ["BYOK:openai"] }),
      "DELETE /v1/account/keys/BYOK%3Aopenai": () =>
        Response.json({ deleted: true }),
    });
    const scope = { thread: "t1", clientId: "c1" };
    await expect(
      aomi.account.keys.set({ "BYOK:openai": "sk" }, scope),
    ).resolves.toEqual({ "BYOK:openai": "$SECRET:BYOK:openai" });
    await expect(aomi.account.keys.list(scope)).resolves.toEqual([
      "BYOK:openai",
    ]);
    await expect(aomi.account.keys.remove("BYOK:openai", scope)).resolves.toBe(
      true,
    );
    expect(calls.map(({ method, path, body }) => [method, path, body])).toEqual(
      [
        [
          "POST",
          "/v1/account/keys",
          { client_id: "c1", secrets: { "BYOK:openai": "sk" } },
        ],
        ["GET", "/v1/account/keys?client_id=c1", undefined],
        ["DELETE", "/v1/account/keys/BYOK%3Aopenai?client_id=c1", undefined],
      ],
    );
  });
});

describe("new Aomi auth options", () => {
  it("refuses bearer() next to another credential", () => {
    expect(
      () =>
        new Aomi({
          baseUrl: "https://chat.example",
          auth: bearer("token"),
          oauth: async () => null,
        } as never),
    ).toThrow(/cannot be combined/);
  });

  it("turns a missing OAuth grant into insufficient_scope with a hint", async () => {
    const aomi = new Aomi({
      baseUrl: "https://chat.example",
      oauth: async () => null,
      fetch: vi.fn<typeof globalThis.fetch>(),
    });
    const error = await aomi.account.credits.get().catch((e: unknown) => e);
    expect(isAomiError(error, "insufficient_scope")).toBe(true);
    expect((error as AomiError).hint).toMatch(/Sign in again/);
  });
});
