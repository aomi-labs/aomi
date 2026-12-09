import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SEARCH =
  "client_id=codex-mcp&scope=aomi%3Aread+aomi%3Aact+aomi%3Aexecute&resource=https%3A%2F%2Fstaging.aomi.chat%2Fv1%2Fmcp&exp=4102444800&sig=signed-request";
const mocks = vi.hoisted(() => ({ search: "" }));

vi.mock("@/lib/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("@aomi-labs/widget/host-composition", async (original) => ({
  ...(await original<typeof import("@aomi-labs/widget/host-composition")>()),
  useAomiWalletKit: () => ({}),
}));

import {
  ConsentSheet,
  consentAgent,
  BUDGET,
  oauthConsentRedirect,
  scopeLines,
} from "./oauth-consent-client";

/** Allow, once the wallets have loaded. */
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
      screen.getByText("Let Aomi sign and send Builds within your wallet rules"),
    ).toBeInTheDocument();
  });

  it("submits Better Auth's signed query instead of requiring a nonexistent consent code", async () => {
    render(<ConsentSheet name="Codex" />);

    // Allow waits for the wallet list (here it fails, so nothing is written).
    fireEvent.click(await allowButton());

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/oauth2/consent",
        expect.anything(),
      ),
    );
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/oauth2/consent",
      expect.objectContaining({
        body: JSON.stringify({
          accept: true,
          oauth_query: mocks.search,
          scope: "aomi:read aomi:act aomi:execute",
        }),
      }),
    );
    expect(
      await screen.findByText("That didn’t go through. Try again."),
    ).toBeInTheDocument();
  });

  it("offers a restart once the signed request has expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes("/oauth2/consent")
          ? Response.json({ error: "invalid_signature" }, { status: 400 })
          : Response.json({ wallets: [] }),
      ),
    );
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<ConsentSheet name="Codex" />);
    fireEvent.click(await allowButton());
    fireEvent.click(await screen.findByRole("button", { name: "Start again" }));
    expect(assign).toHaveBeenCalledWith(
      `/api/auth/oauth2/authorize?${mocks.search}`,
    );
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
      screen.getByText("Codex will use World with your Aomi account."),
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

  it("consenting again keeps the client's access and writes nothing when it is unchanged", async () => {
    const writes: unknown[] = [];
    const wallet = {
      id: "6f0c1f2e-0000-4000-8000-000000000001",
      name: "Trading",
      paused: false,
      archived_at: null,
      agent: null,
      last_used_at: null,
      created_at: 1,
      addresses: [],
      connections: [
        { key: "oauth:codex-mcp", label: "Codex", ask_mode: "instant" },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "PUT") writes.push(JSON.parse(String(init.body)));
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
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ConsentSheet name="Codex" />);
    expect(await screen.findByText("Trading")).toBeInTheDocument();
    // Its ask mode on the wallet pre-fills from what it has.
    expect(
      screen.getByRole("combobox", { name: "Trading: Instant" }),
    ).toBeInTheDocument();
    fireEvent.click(await allowButton());
    expect(
      await screen.findByRole("heading", { name: "Codex is connected" }),
    ).toBeInTheDocument();
    expect(writes).toEqual([]);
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
      await screen.findByText(
        "Codex is connected, but its wallet settings didn’t save. Set them in Settings → Connections. (internal)",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Change which wallets it may use in Settings → Connections.",
      ),
    ).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Codex is connected" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Change which wallets it may use in Settings → Connections.",
      ),
    ).toBeInTheDocument();
    expect(puts).toBe(2);
  });
});

describe("Instant on a wallet whose admin is a wallet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves it on Ask and files its Instant for the admin to sign", async () => {
    mocks.search = SEARCH;
    const puts: unknown[] = [];
    const filed: unknown[] = [];
    const wallet = {
      id: "g-mm",
      name: "MetaMask",
      paused: false,
      archived_at: null,
      app: null,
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
      { wallets: [{ id: "g-mm", ask_mode: "instant" }] },
      { wallets: [{ id: "g-mm", ask_mode: "ask_aomi" }] },
    ]);
    expect(filed).toEqual([{ instant: ["oauth:codex-mcp"] }]);
    expect(assign).not.toHaveBeenCalled();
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
  it("shows the grant's budget for a rung that spends, once", () => {
    expect(scopeLines(["mcp", "aomi:execute"]).filter((line) => line === BUDGET)).toHaveLength(1);
    expect(scopeLines(["mcp", "aomi:act", "aomi:execute"]).filter((line) => line === BUDGET)).toHaveLength(1);
    expect(scopeLines(["mcp", "aomi:read"])).not.toContain(BUDGET);
  });
});
