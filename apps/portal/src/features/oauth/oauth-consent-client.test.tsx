import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { SCOPE_LADDER, mcpGrantBudget } from "@aomi-labs/account/policy";
import { useOAuthClient } from "./oauth-client-name";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SEARCH =
  "client_id=codex-mcp&scope=aomi%3Aread+aomi%3Aact+aomi%3Aexecute&resource=https%3A%2F%2Fstaging.aomi.chat%2Fv1%2Fmcp&exp=4102444800&sig=signed-request";
const mocks = vi.hoisted(() => ({ search: "", signOut: vi.fn() }));

vi.mock("@/lib/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("@aomi-labs/widget/host-composition", async (original) => ({
  ...(await original<typeof import("@aomi-labs/widget/host-composition")>()),
  useAomiWalletKit: () => ({
    accountUser: { id: "1", email: "me@example.com" },
    signOutAccount: mocks.signOut,
  }),
}));

import {
  ConsentSheet,
  consentAgent,
  BUDGET,
  oauthConsentRedirect,
  scopeLines,
} from "./oauth-consent-client";

/** A constrained request waits for its wallet policy. */
async function allowButton() {
  const allow = screen.getByRole("button", { name: "Allow" });
  await waitFor(() => expect(allow).toBeEnabled());
  return allow;
}

describe("OAuthConsentClient", () => {
  beforeEach(() => {
    mocks.search = SEARCH;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({}, { status: 400 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("names the client and words its scopes plainly", () => {
    render(<ConsentSheet name="Codex" />);
    expect(screen.getByRole("heading", { name: "Allow Codex?" })).toBeTruthy();
    expect(
      screen.getByText("Codex will use your Aomi account."),
    ).toBeInTheDocument();
    // One rung, the highest asked for: execute's lines include act's and read's, once each.
    expect(
      screen.getAllByText("Read your chats, Builds, wallets and rules"),
    ).toHaveLength(1);
    expect(
      screen.getByText(
        "Let Aomi sign and send Builds within your wallet rules",
      ),
    ).toBeInTheDocument();
  });

  it.each(["Allow", "Deny"])(
    "hands %s back once without a wallet read or write",
    async (action) => {
      mocks.search = SEARCH.replace("&resource", "+offline_access&resource");
      const assign = vi.fn().mockImplementationOnce(() => {
        throw new Error("Navigation blocked");
      });
      vi.stubGlobal("location", { ...window.location, assign });
      const callback =
        action === "Allow"
          ? "https://host.test/?code=one"
          : "https://host.test/?error=access_denied";
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(Response.json({ redirect: true, url: callback })),
      );
      render(<ConsentSheet name="ChatGPT" destination="https://host.test" />);
      expect(screen.getByText("me@example.com")).toBeInTheDocument();
      expect(screen.getByText("https://host.test")).toBeInTheDocument();
      expect(screen.getByText(/Existing wallet settings/)).toHaveTextContent(
        "Instant",
      );
      expect(screen.getByText(/Renew access/)).toBeInTheDocument();
      expect(fetch).not.toHaveBeenCalled();
      const button = screen.getByRole("button", { name: action });
      fireEvent.click(button);
      fireEvent.click(button);
      await waitFor(() => expect(assign).toHaveBeenCalledWith(callback));
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/oauth2/consent",
        expect.objectContaining({
          body: JSON.stringify({
            accept: action === "Allow",
            oauth_query: mocks.search,
            scope: "aomi:read aomi:act aomi:execute offline_access",
          }),
        }),
      );
      expect(screen.queryByText(/is connected/)).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: "Return to ChatGPT" }),
      );
      expect(assign).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("shows current approvals on demand without changing them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          pause_all: false,
          wallets: [
            {
              id: "one",
              name: "Trading",
              archived_at: null,
              connections: [{ key: "oauth:codex-mcp", ask_mode: "instant" }],
            },
            {
              id: "two",
              name: "Savings",
              archived_at: null,
              connections: [{ key: "oauth:other", ask_mode: "instant" }],
            },
          ],
        }),
      ),
    );
    render(<ConsentSheet name="Claude" />);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Review wallet approvals"));
    expect(
      (await screen.findByText("Trading")).parentElement,
    ).toHaveTextContent("Instant");
    expect(screen.getByText("Savings").parentElement).toHaveTextContent(
      "Ask on Aomi",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
  });

  it("shows only the signed destination origin and drops the previous client on a new request", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ client_name: "Claude" }))
        .mockResolvedValueOnce(Response.json({}, { status: 401 })),
    );
    const { result, rerender } = renderHook(
      (query: string) => useOAuthClient(new URLSearchParams(query)),
      { initialProps: SEARCH + "&redirect_uri=https://example.com/cb?private" },
    );
    await waitFor(() =>
      expect(result.current).toEqual({
        name: "Claude",
        destination: "https://example.com",
      }),
    );
    rerender(SEARCH.replace("codex-mcp", "different"));
    expect(result.current).toEqual({ name: "Your app" });
  });

  it("warns before signing out and lets the user cancel the switch", () => {
    const confirm = vi
      .fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    render(<ConsentSheet name="Claude" />);
    const button = screen.getByText("Use another account");
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("lose refresh access"),
    );
    expect(mocks.signOut).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["invalid_signature", "This link expired"],
    ["unknown", "Couldn’t confirm your decision"],
  ])("requires a fresh request after %s", async (error, title) => {
    vi.stubGlobal(
      "fetch",
      error === "unknown"
        ? vi.fn().mockRejectedValue(new Error())
        : vi.fn().mockResolvedValue(Response.json({ error }, { status: 400 })),
    );
    render(<ConsentSheet name="Codex" />);
    fireEvent.click(await allowButton());
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(/Start a new connection/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("blocks approval when a required wallet read fails but still allows denial", async () => {
    mocks.search = SEARCH + "&mode=ask";
    render(<ConsentSheet name="Codex" />);
    await screen.findByText(/Couldn’t load the required wallet settings/);
    expect(screen.getByRole("button", { name: "Allow" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
  });

  it("reads the agent an agent-locked resource names", () => {
    expect(consentAgent("https://mcp.aomi.dev/aomi/world")).toBe("aomi/world");
    expect(consentAgent("https://aomi.chat/v1/mcp/aomi/world")).toBe(
      "aomi/world",
    );
    expect(consentAgent("https://mcp.aomi.dev/")).toBeUndefined();
    expect(consentAgent("https://aomi.chat/v1/mcp")).toBeUndefined();
    expect(consentAgent("https://mcp.aomi.dev/aomi/World")).toBeUndefined();
    expect(consentAgent(null)).toBeUndefined();
  });

  it("locks an agent's client to its wallet on an Ask-only link, then writes the pairs after the grant", async () => {
    mocks.search = SEARCH.replace(
      "%2Fv1%2Fmcp&",
      "%2Fv1%2Fmcp%2Faomi%2Fworld&",
    ).concat("&mode=ask");
    const writes: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "PUT")
          writes.push({ url, body: JSON.parse(String(init.body)) });
        if (url.endsWith("/v1/account/connections"))
          return Response.json({ connections: [] });
        if (url.includes("/v1/account/agent-wallets"))
          return Response.json({ pause_all: false, wallets: [] });
        if (url.includes("/oauth2/consent"))
          return Response.json({ redirect: true, url: "https://codex.test" });
        return Response.json({ wallets: [] });
      }),
    );
    vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
    render(<ConsentSheet name="Codex" />);
    expect(
      screen.getByText("Codex will use aomi/world with your Aomi account."),
    ).toBeInTheDocument();
    expect(await screen.findByText("Your wallets")).toBeInTheDocument();
    expect(screen.getByText("Codex sees all")).toBeInTheDocument();
    // The agent's wallet, made on approval, is locked at Ask on Aomi.
    expect(screen.getByText(/Created on approval/)).toBeInTheDocument();
    expect(screen.getByText("Ask on Aomi")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByText(/This link asks you to approve every trade on Aomi/),
    ).toBeInTheDocument();
    fireEvent.click(await allowButton());
    await waitFor(() =>
      expect(writes).toEqual([
        {
          url: expect.stringContaining(
            "/v1/account/connections/oauth%3Acodex-mcp/wallets",
          ),
          body: {
            wallets: [],
            agent: "aomi/world",
            new_agent_wallet: { ask_mode: "ask_aomi" },
            ask_only: true,
          },
        },
      ]),
    );
  });

  it("caps existing Instant access on an Ask-only request", async () => {
    mocks.search = SEARCH + "&mode=ask";
    const writes: unknown[] = [];
    vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PUT") writes.push(JSON.parse(String(init.body)));
        if (String(input).includes("/agent-wallets"))
          return Response.json({
            pause_all: false,
            wallets: [
              {
                id: "g1",
                name: "Trading",
                archived_at: null,
                addresses: [],
                connections: [
                  {
                    key: "oauth:codex-mcp",
                    label: "Codex",
                    ask_mode: "instant",
                  },
                ],
              },
            ],
          });
        if (String(input).includes("/oauth2/consent"))
          return Response.json({ redirect: true, url: "https://codex.test" });
        return Response.json({ wallets: [] });
      }),
    );
    render(<ConsentSheet name="Codex" />);
    expect(await screen.findByText("Trading")).toBeInTheDocument();
    fireEvent.click(await allowButton());
    await waitFor(() =>
      expect(writes).toEqual([
        { wallets: [{ id: "g1", ask_mode: "ask_aomi" }], ask_only: true },
      ]),
    );
  });

  it("never shows success when the wallet settings fail to save, and retries the same write", async () => {
    mocks.search = SEARCH.replace(
      "%2Fv1%2Fmcp&",
      "%2Fv1%2Fmcp%2Faomi%2Fworld&",
    );
    let puts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "PUT")
          return ++puts === 1
            ? Response.json({ error: "internal" }, { status: 500 })
            : Response.json({ wallets: [] });
        if (url.endsWith("/v1/account/connections"))
          return Response.json({ connections: [] });
        if (url.includes("/v1/account/agent-wallets"))
          return Response.json({ pause_all: false, wallets: [] });
        if (url.includes("/v1/account/wallets"))
          return Response.json({ wallets: [] });
        return Response.json({ redirect: true, url: "https://codex.test" });
      }),
    );
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<ConsentSheet name="Codex" />);
    await screen.findByText("Your wallets");
    fireEvent.click(await allowButton());
    expect(
      await screen.findByText("Wallet settings didn’t save"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/is connected|Return to Codex/)).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://codex.test"),
    );
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes("/oauth2/consent")),
    ).toHaveLength(1);
    expect(puts).toBe(2);
  });
});

describe("Instant on a wallet whose admin is a wallet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves it on Ask and files its Instant for the admin to sign", async () => {
    mocks.search = SEARCH.replace(
      "%2Fv1%2Fmcp&",
      "%2Fv1%2Fmcp%2Faomi%2Fworld&",
    );
    const puts: unknown[] = [];
    const filed: unknown[] = [];
    const wallet = {
      id: "g-mm",
      name: "MetaMask",
      paused: false,
      archived_at: null,
      agent: { id: 90, name: "aomi/world", label: "World" },
      last_used_at: null,
      created_at: 1,
      addresses: [],
      connections: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        if (init?.method === "PUT") {
          puts.push(body);
          return puts.length === 1
            ? Response.json(
                { error: "rules_signature_required" },
                { status: 403 },
              )
            : Response.json({ wallets: [] });
        }
        if (url.endsWith("/g-mm/policy")) {
          if (init?.method === "POST") filed.push(body);
          const rules = {
            agent_wallet_id: "g-mm",
            wallet_name: "MetaMask",
            revision: 1,
            rules: { mode: "blacklist", rules: [], linked_only: true },
            sentences: [],
            admin: {
              kind: "wallet",
              family: "evm",
              address: "0x1111111111111111111111111111111111111111",
            },
            stopped_until: null,
            pending: null,
            enforced_by: {},
            enforcement: [],
            admin_wallets: [],
          };
          return Response.json(
            init?.method === "POST" ? { status: "waiting", rules } : rules,
          );
        }
        if (url.endsWith("/v1/account/connections"))
          return Response.json({ connections: [] });
        if (url.includes("/v1/account/agent-wallets"))
          return Response.json({ pause_all: false, wallets: [wallet] });
        if (url.includes("/v1/account/wallets"))
          return Response.json({ wallets: [] });
        return Response.json({ redirect: true, url: "https://codex.test" });
      }),
    );
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<ConsentSheet name="Codex" />);
    fireEvent.click(
      await screen.findByRole("combobox", { name: /^MetaMask: / }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Instant/ }));
    fireEvent.click(await allowButton());
    expect(
      await screen.findByText(
        'Instant on "MetaMask" needs its admin wallet to sign, so it asks for now. Approve it in Settings → Policies.',
      ),
    ).toBeInTheDocument();
    expect(puts).toEqual([
      { agent: "aomi/world", wallets: [{ id: "g-mm", ask_mode: "instant" }] },
      { agent: "aomi/world", wallets: [{ id: "g-mm", ask_mode: "ask_aomi" }] },
    ]);
    expect(filed).toEqual([{ instant: ["oauth:codex-mcp"] }]);
    expect(assign).toHaveBeenCalledWith("https://codex.test");
  });
});

describe("OAuth consent response", () => {
  it("accepts Better Auth's canonical redirect response", () => {
    expect(
      oauthConsentRedirect({
        redirect: true,
        url: "https://partner.example/oauth/callback?code=code-1",
      }),
    ).toBe("https://partner.example/oauth/callback?code=code-1");
  });

  it("rejects legacy redirect field aliases", () => {
    expect(
      oauthConsentRedirect({ redirect_uri: "https://example.com/a" }),
    ).toBe(null);
    expect(oauthConsentRedirect({ redirectURI: "https://example.com/b" })).toBe(
      null,
    );
  });
});

describe("scopeLines", () => {
  it.each(SCOPE_LADDER)("matches the server budget for %s", (scope) => {
    const budget = mcpGrantBudget([scope]);
    const lines = scopeLines(["aomi:read", scope]);
    expect(lines.filter((line) => line === BUDGET)).toHaveLength(
      budget ? 1 : 0,
    );
    if (budget)
      expect(BUDGET).toContain(
        `$${budget.microusd / 1_000_000} of your credits per UTC ${budget.period}`,
      );
    expect(lines.some((line) => line.includes("sign and send"))).toBe(
      scope === "aomi:execute",
    );
  });
});
