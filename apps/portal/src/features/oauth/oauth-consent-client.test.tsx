import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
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
    accountWallets: [],
    accountUser: { id: "1", email: "me@example.com" },
    signOutAccount: mocks.signOut,
  }),
}));

import {
  ConsentSheet,
  consentAgent,
  oauthConsentRedirect,
  scopeLines,
} from "./oauth-consent-client";

/** A constrained request waits for its wallet policy. */
async function allowButton() {
  const allow = screen.getByRole("button", { name: "Allow" });
  await waitFor(() => expect(allow).toBeEnabled());
  return allow;
}

const verified = {
  verification: "verified",
  retry: vi.fn(),
  destination: undefined,
};
const agentQuery = SEARCH.replace(
  "%2Fv1%2Fmcp&",
  "%2Fv1%2Fmcp%2Faomi%2Fworld&",
);
const trading = {
  id: "g1",
  name: "Trading",
  archived_at: null,
  addresses: [],
  connections: [
    { key: "oauth:codex-mcp", label: "Codex", ask_mode: "instant" },
  ],
};

function walletServer(
  wallets: unknown[] = [],
  firstFailure?: Response | ((signal: AbortSignal) => Promise<Response>),
  connections: unknown[] = [],
) {
  const writes: unknown[] = [];
  const filed: unknown[] = [];
  const assign = vi.fn();
  const consent = vi.fn(() =>
    Response.json({ redirect: true, url: "https://codex.test" }),
  );
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/oauth2/consent")) return consent();
      if (init?.method === "PUT") {
        expect(consent).not.toHaveBeenCalled();
        expect(url).toContain(
          "/v1/account/connections/oauth%3Acodex-mcp/wallets",
        );
        writes.push(JSON.parse(String(init.body)));
        if (writes.length === 1 && firstFailure)
          return typeof firstFailure === "function"
            ? firstFailure(init.signal!)
            : firstFailure;
      }
      if (url.endsWith("/g-mm/policy")) {
        const rules = {
          agent_wallet_id: "g-mm",
          wallet_name: "MetaMask",
          revision: 1,
          admin: {
            kind: "wallet",
            family: "evm",
            address: "0x1111111111111111111111111111111111111111",
          },
        };
        if (init?.method !== "POST") return Response.json(rules);
        filed.push(JSON.parse(String(init.body)));
        return Response.json({ status: "waiting", rules });
      }
      if (url.includes("/agent-wallets"))
        return Response.json({ pause_all: false, wallets });
      return Response.json({ wallets: [], connections });
    }),
  );
  return { writes, filed, assign, consent };
}

describe("OAuthConsentClient", () => {
  beforeEach(() => {
    mocks.search = SEARCH;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({}, { status: 400 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(["header", "footer"])(
    "denies an expired request from the %s Close",
    async (control) => {
      render(
        <ConsentSheet {...verified} verification="expired" name="Codex" />,
      );
      expect(screen.getByText(/This link expired/)).toBeVisible();
      expect(screen.queryByText("Allow")).toBeNull();
      expect(screen.queryByText("Deny")).toBeNull();
      const [header, footer] = screen.getAllByRole("button", { name: "Close" });
      fireEvent.click(control === "header" ? header! : footer!);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/oauth2/consent",
        expect.objectContaining({
          body: expect.stringContaining('"accept":false'),
        }),
      );
      await screen.findByText("Couldn’t confirm your decision");
    },
  );

  it.each([0, 1])("leaves a link with no client from Close %i", (index) => {
    mocks.search = "scope=aomi%3Aread";
    render(<ConsentSheet {...verified} verification="expired" name="Codex" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[index]!);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Close window" })).toBeVisible();
  });

  it("explains zero-wallet access without provisioning or promising signing", () => {
    mocks.search = SEARCH.replace("+aomi%3Aexecute", "");
    render(<ConsentSheet {...verified} name="Claude" />);
    expect(screen.getByText("It can’t sign them.")).toBeVisible();
    expect(screen.queryByText(/No wallet needed/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText(/No wallet needed/)).toBeVisible();
    expect(screen.queryByText(/sign and send/)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says who, which account and what it can do without opening Details", async () => {
    mocks.search = SEARCH.replace("&resource", "+offline_access&resource");
    walletServer();
    render(
      <ConsentSheet
        {...verified}
        name="Codex"
        destination="https://host.test"
      />,
    );
    expect(screen.getByRole("heading", { name: "Allow Codex?" })).toBeTruthy();
    expect(screen.getByText("host.test")).toBeVisible();
    expect(
      screen.getByText("Stays connected until you disconnect it"),
    ).toBeVisible();
    expect(screen.getByText("me@example.com")).toBeVisible();
    expect(screen.getByText("Switch account")).toBeVisible();
    await allowButton();
    expect(
      [...screen.getByRole("list", { name: "What Codex can do" }).children].map(
        (row) => row.textContent,
      ),
    ).toEqual([
      "Read your chats and wallets",
      "Chat with Aomi and manage agent wallets",
      "Prepare trades.You approve each one.",
      "Spend up to $20 a day on fees.Trades can be larger.",
    ]);
    expect(screen.queryByText("Who approves trades")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText(/midnight UTC/)).toBeVisible();
    expect(screen.getByText(/Disconnect it any time/)).toBeVisible();
    expect(screen.queryByText(/Build|MCP|API/)).toBeNull();
  });

  it("lists every power outside the Aomi ladder in full", () => {
    mocks.search = SEARCH.replace(
      "aomi%3Aread+aomi%3Aact+aomi%3Aexecute",
      "aomi%3Aread+email+account%3Acredentials%3Awrite+future%3Ascope",
    );
    render(<ConsentSheet {...verified} name="Codex" />);
    for (const line of [
      "Read your chats and wallets",
      "Read your email address",
      "Save and remove package keys",
      "future:scope",
    ])
      expect(screen.getByText(line)).toBeVisible();
    expect(screen.queryByText(/Prepare trades/)).toBeNull();
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
  });

  it.each(["Allow", "Deny"])(
    "hands %s back once without a wallet write",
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
      const { consent, writes } = walletServer();
      // `walletServer` stubs its own `location`; keep the blocked one.
      vi.stubGlobal("location", { ...window.location, assign });
      consent.mockImplementation(() =>
        Response.json({ redirect: true, url: callback }),
      );
      render(
        <ConsentSheet
          {...verified}
          name="ChatGPT"
          destination="https://host.test"
        />,
      );
      await allowButton();
      const button = screen.getByRole("button", { name: action });
      fireEvent.click(button);
      fireEvent.click(button);
      await waitFor(() => expect(assign).toHaveBeenCalledWith(callback));
      expect(consent).toHaveBeenCalledOnce();
      expect(writes).toEqual([]);
      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/oauth2/consent",
        expect.objectContaining({
          body: JSON.stringify({
            accept: action === "Allow",
            oauth_query: mocks.search,
            scope: "aomi:read aomi:act aomi:execute offline_access",
            expected_account_id: "1",
          }),
        }),
      );
      expect(screen.queryByText(/is connected/)).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: "Return to ChatGPT" }),
      );
      expect(assign).toHaveBeenCalledTimes(2);
      expect(consent).toHaveBeenCalledOnce();
    },
  );

  it("retries offline decisions but never replays an uncertain submission", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    render(<ConsentSheet {...verified} name="Claude" />);
    const allow = await allowButton();
    vi.mocked(fetch).mockClear();
    fireEvent.click(allow);
    expect(screen.getByText(/offline/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    vi.stubGlobal("navigator", { onLine: true });
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("disconnected"));
    fireEvent.click(allow);
    expect(
      await screen.findByText(/Start a new connection from Claude/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });

  describe("agent wallet approvals", () => {
    const savings = {
      ...trading,
      id: "g2",
      name: "Savings",
      connections: [{ key: "oauth:other", ask_mode: "instant" }],
    };
    /** Stored modes, a key this page never lists included. */
    const stored = [
      {
        key: "oauth:codex-mcp",
        kind: "ai",
        name: "Codex",
        wallets: [
          { id: "g1", name: "Trading", ask_mode: "instant" },
          { id: "delegated", name: "Exchange key", ask_mode: "ask_client" },
        ],
      },
    ];
    const pick = async (wallet: string, mode: RegExp) => {
      fireEvent.click(
        await screen.findByRole("button", { name: new RegExp(`^${wallet}: `) }),
      );
      fireEvent.click(await screen.findByRole("button", { name: mode }));
    };

    it("shows saved modes up front, and Allow writes none of them", async () => {
      const { writes, consent } = walletServer(
        [trading, savings],
        undefined,
        stored,
      );
      render(<ConsentSheet {...verified} name="Codex" />);
      // Who approves trades is unknown until the wallets load.
      expect(screen.getByRole("button", { name: "Allow" })).toBeDisabled();
      expect(
        await screen.findByRole("button", { name: "Trading: Instant" }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Savings: Ask" }),
      ).toBeVisible();
      expect(screen.getByText("Approvals are shown below.")).toBeVisible();
      expect(
        screen.getByText("Codex can trade from Trading without asking you."),
      ).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Allow" }));
      await waitFor(() => expect(consent).toHaveBeenCalledOnce());
      expect(writes).toEqual([]);
    });

    it("saves a changed wallet on Allow, before the grant, and keeps every other mode", async () => {
      const { writes, assign } = walletServer(
        [trading, savings],
        undefined,
        stored,
      );
      render(<ConsentSheet {...verified} name="Codex" />);
      await pick("Savings", /^Ask in Codex/);
      expect(
        screen.getByText(
          "Codex can approve its own trades from Savings, Exchange key.",
        ),
      ).toBeVisible();
      expect(writes).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Allow" }));
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://codex.test"),
      );
      // The server replaces the whole list, so the rest goes back as stored.
      expect(writes).toEqual([
        {
          wallets: [
            { id: "g1", ask_mode: "instant" },
            { id: "delegated", ask_mode: "ask_client" },
            { id: "g2", ask_mode: "ask_client" },
          ],
        },
      ]);
    });

    it("warns about a new Instant wallet and writes nothing once it is put back", async () => {
      const { writes, consent } = walletServer(
        [trading, savings],
        undefined,
        stored,
      );
      render(<ConsentSheet {...verified} name="Codex" />);
      await pick("Savings", /^Instant/);
      const warning =
        "Codex can trade from Trading, Savings without asking you.";
      expect(screen.getByText(warning)).toBeVisible();
      await pick("Savings", /^Ask\s*You/);
      await waitFor(() => expect(screen.queryByText(warning)).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Allow" }));
      await waitFor(() => expect(consent).toHaveBeenCalledOnce());
      expect(writes).toEqual([]);
    });

    it.each(["Deny", "Close"])(
      "%s writes no changed wallet",
      async (action) => {
        const { writes, consent } = walletServer([savings], undefined, stored);
        render(<ConsentSheet {...verified} name="Codex" />);
        await pick("Savings", /^Instant/);
        fireEvent.click(screen.getByRole("button", { name: action }));
        await waitFor(() => expect(consent).toHaveBeenCalledOnce());
        expect(writes).toEqual([]);
      },
    );

    it.each(["write", "read"])(
      "never grants when the %s fails, and a retry saves the same choice",
      async (step) => {
        const { writes, assign, consent } = walletServer(
          [savings],
          step === "write"
            ? Response.json({ error: "internal" }, { status: 500 })
            : undefined,
          stored,
        );
        render(<ConsentSheet {...verified} name="Codex" />);
        await pick("Savings", /^Instant/);
        if (step === "read")
          vi.mocked(fetch).mockRejectedValueOnce(new TypeError("offline"));
        fireEvent.click(screen.getByRole("button", { name: "Allow" }));
        expect(
          await screen.findByText(/Wallet settings didn’t save/),
        ).toBeVisible();
        expect(consent).not.toHaveBeenCalled();
        expect(assign).not.toHaveBeenCalled();
        fireEvent.click(await allowButton());
        await waitFor(() => expect(assign).toHaveBeenCalledOnce());
        expect(writes.at(-1)).toEqual({
          wallets: [
            { id: "g1", ask_mode: "instant" },
            { id: "delegated", ask_mode: "ask_client" },
            { id: "g2", ask_mode: "instant" },
          ],
        });
      },
    );

    it("never says the person approves every trade while a linked key does not ask them", async () => {
      walletServer([], undefined, [
        {
          ...stored[0],
          wallets: [{ id: "key", name: "Exchange key", ask_mode: "instant" }],
        },
      ]);
      render(<ConsentSheet {...verified} name="Codex" />);
      expect(
        await screen.findByText(
          "Codex can trade from Exchange key without asking you.",
        ),
      ).toBeVisible();
      expect(screen.queryByText("You approve each one.")).toBeNull();
    });

    it("leaves paused and archived linked keys out of the Instant warning", async () => {
      const key = (id: string, state: object) => ({
        ...trading,
        id,
        name: id,
        delegation: {
          package: "aomi/exchange",
          name: "exchange",
          network: "mainnet",
          status: "active",
          expires_at_ms: 4_102_444_800_000,
          owner: "0x1111111111111111111111111111111111111111",
          key_address: "0x2222222222222222222222222222222222222222",
        },
        ...state,
      });
      const saved = ["live", "paused", "archived"].map((id) => ({
        id,
        name: id,
        ask_mode: "instant",
      }));
      walletServer(
        [
          key("live", {}),
          key("paused", { paused: true }),
          key("archived", { archived_at: 1 }),
        ],
        undefined,
        [
          {
            ...stored[0],
            wallets: [
              ...saved,
              // No longer in the wallet list at all.
              {
                id: "gone",
                name: "gone",
                ask_mode: "instant",
                archived: true,
              },
            ],
          },
        ],
      );
      render(<ConsentSheet {...verified} name="Codex" />);
      expect(
        await screen.findByText(
          "Codex can trade from live without asking you.",
        ),
      ).toBeVisible();
    });

    it("drops a pick on a wallet that gets paused and shows its saved mode", async () => {
      const wallets: object[] = [trading];
      const { writes, consent } = walletServer(wallets, undefined, stored);
      render(<ConsentSheet {...verified} name="Codex" />);
      await pick("Trading", /^Ask\s*You/);
      wallets[0] = { ...trading, paused: true };
      fireEvent(window, new Event("visibilitychange"));
      const paused = await screen.findByText("Paused");
      expect(paused.parentElement).toHaveTextContent("InstantPaused");
      fireEvent.click(screen.getByRole("button", { name: "Allow" }));
      await waitFor(() => expect(consent).toHaveBeenCalledOnce());
      expect(writes).toEqual([]);
    });

    it("files Instant for an admin wallet to sign and says so before returning", async () => {
      const { writes, filed, assign } = walletServer(
        [trading, { ...savings, id: "g-mm", name: "MetaMask" }],
        Response.json({ error: "rules_signature_required" }, { status: 403 }),
        stored,
      );
      render(<ConsentSheet {...verified} name="Codex" />);
      await pick("MetaMask", /^Instant/);
      fireEvent.click(screen.getByRole("button", { name: "Allow" }));
      expect(
        await screen.findByText(/needs its admin wallet to sign/),
      ).toBeVisible();
      expect(filed).toEqual([{ instant: ["oauth:codex-mcp"] }]);
      expect(writes.at(-1)).toEqual({
        wallets: [
          { id: "g1", ask_mode: "instant" },
          { id: "delegated", ask_mode: "ask_client" },
          { id: "g-mm", ask_mode: "ask_aomi" },
        ],
      });
      expect(assign).not.toHaveBeenCalled();
    });

    it("keeps paused wallets and Ask-only connections read-only", async () => {
      walletServer([{ ...trading, paused: true }, savings], undefined, [
        { ...stored[0], ask_only: true },
      ]);
      render(<ConsentSheet {...verified} name="Codex" />);
      expect(await screen.findByText("Paused")).toBeVisible();
      expect(screen.getByText(/requires your approval on Aomi/)).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /^(Trading|Savings): / }),
      ).toBeNull();
    });

    it("offers a retry when approvals don’t load, and still allows a plain grant", async () => {
      render(<ConsentSheet {...verified} name="Codex" />);
      expect(
        await screen.findByText("Couldn’t load who approves trades."),
      ).toBeVisible();
      expect(screen.getByText("Your saved approvals apply.")).toBeVisible();
      expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
    });
  });

  it("blocks Allow until the signed request resolves to the same client, but keeps Deny available", async () => {
    function Review() {
      const client = useOAuthClient(new URLSearchParams(mocks.search));
      return <ConsentSheet {...client} />;
    }
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ client_id: "other", client_name: "Other" }),
        )
        .mockResolvedValueOnce(
          Response.json({ client_id: "codex-mcp", client_name: "Codex" }),
        ),
    );
    mocks.search = SEARCH.replace("+aomi%3Aexecute", "");
    render(<Review />);
    const allow = screen.getByRole("button", { name: "Allow" });
    expect(allow).toBeDisabled();
    fireEvent.click(await screen.findByText("Try again"));
    expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
    await screen.findByText("Allow Codex?");
    expect(allow).toBeEnabled();
  });

  it("shows only the signed destination origin and drops the previous client on a new request", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ client_id: "codex-mcp", client_name: "Claude" }),
        )
        .mockResolvedValueOnce(Response.json({}, { status: 401 })),
    );
    const { result, rerender } = renderHook(
      (query: string) => useOAuthClient(new URLSearchParams(query)),
      { initialProps: SEARCH + "&redirect_uri=https://example.com/cb?private" },
    );
    await waitFor(() =>
      expect(result.current).toMatchObject({
        name: "Claude",
        destination: "https://example.com",
      }),
    );
    rerender(SEARCH.replace("codex-mcp", "different"));
    expect(result.current.name).toBe("Your app");
    expect(result.current.destination).toBeUndefined();
    await waitFor(() => expect(result.current.verification).toBe("failed"));
  });

  it("warns before signing out and lets the user cancel the switch", async () => {
    render(<ConsentSheet {...verified} name="Claude" />);
    const button = screen.getByText("Switch account");
    fireEvent.click(button);
    expect(await screen.findByText(/signs you out/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText(/signs you out/)).not.toBeInTheDocument(),
    );
    expect(mocks.signOut).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["invalid_signature", "This link expired"],
    ["account_changed", "Your account changed"],
    ["unknown", "Couldn’t confirm your decision"],
  ])("requires a fresh request after %s", async (error, title) => {
    vi.stubGlobal(
      "fetch",
      error === "unknown"
        ? vi.fn().mockRejectedValue(new Error())
        : vi.fn(async () => Response.json({ error }, { status: 400 })),
    );
    render(<ConsentSheet {...verified} name="Codex" />);
    fireEvent.click(await allowButton());
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(/Start a new connection/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("blocks approval when a required wallet read fails but still allows denial", async () => {
    mocks.search = SEARCH + "&mode=ask";
    render(<ConsentSheet {...verified} name="Codex" />);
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
    for (const host of ["mcp", "mcp-staging", "mcp-rc"])
      expect(consentAgent(`https://${host}.aomi.dev/v1/world`)).toBe(
        "v1/world",
      );
    expect(consentAgent("https://aomi.chat/v1/world")).toBeUndefined();
    expect(consentAgent(null)).toBeUndefined();
  });

  it("locks an agent's client to its wallet on an Ask-only link, and saves the pairs before the grant", async () => {
    mocks.search = agentQuery + "&mode=ask";
    const { writes } = walletServer();
    render(<ConsentSheet {...verified} name="Codex" />);
    expect(
      screen.getByText("Codex will use aomi/world with your Aomi account."),
    ).toBeInTheDocument();
    expect(await screen.findByText("Your wallets")).toBeInTheDocument();
    expect(screen.getByText("Codex sees all")).toBeInTheDocument();
    // The agent's wallet, made on approval, is locked at Ask.
    expect(screen.getByText(/Created on approval/)).toBeInTheDocument();
    expect(screen.getByText("Ask")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByText(/requires your approval on Aomi for every trade/),
    ).toBeInTheDocument();
    fireEvent.click(await allowButton());
    await waitFor(() =>
      expect(writes).toEqual([
        {
          wallets: [],
          agent: "aomi/world",
          new_agent_wallet: { ask_mode: "ask_aomi" },
          ask_only: true,
        },
      ]),
    );
  });

  it("caps existing Instant access on an Ask-only request", async () => {
    mocks.search = SEARCH + "&mode=ask";
    const { writes } = walletServer([trading]);
    render(<ConsentSheet {...verified} name="Codex" />);
    expect(await screen.findByText("Trading")).toBeInTheDocument();
    fireEvent.click(await allowButton());
    await waitFor(() =>
      expect(writes).toEqual([
        { wallets: [{ id: "g1", ask_mode: "ask_aomi" }], ask_only: true },
      ]),
    );
  });

  it.each(["close", "timeout"])(
    "cancels the wallet save on %s",
    async (reason) => {
      mocks.search = agentQuery;
      let pending: AbortSignal | undefined;
      const { writes, consent } = walletServer([], async (signal) => {
        pending = signal;
        await new Promise((resolve) =>
          signal.addEventListener("abort", resolve),
        );
        return Response.json(
          { error: "rules_signature_required" },
          { status: 403 },
        );
      });
      const view = render(<ConsentSheet {...verified} name="Codex" />);
      const allow = await allowButton();
      const timer = new AbortController();
      const deadline = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValueOnce(timer.signal);
      fireEvent.click(allow);
      expect(deadline).toHaveBeenCalledWith(30_000);
      deadline.mockRestore();
      await waitFor(() => expect(pending?.aborted).toBe(false));
      if (reason === "close") view.unmount();
      else {
        timer.abort();
        await screen.findByText(/Wallet settings didn’t save/);
        expect(allow).toBeEnabled();
        expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
      }
      expect(pending?.aborted).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(writes).toHaveLength(1);
      expect(consent).not.toHaveBeenCalled();
    },
  );

  it("never shows success when the wallet settings fail to save, and retries the same write", async () => {
    mocks.search = agentQuery;
    const { writes, assign, consent } = walletServer(
      [],
      Response.json({ error: "internal" }, { status: 500 }),
    );
    render(<ConsentSheet {...verified} name="Codex" />);
    await screen.findByText("Your wallets");
    fireEvent.click(await allowButton());
    expect(
      await screen.findByText(/Wallet settings didn’t save/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/is connected|Return to Codex/)).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(consent).not.toHaveBeenCalled();
    fireEvent.click(await allowButton());
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://codex.test"),
    );
    expect(consent).toHaveBeenCalledOnce();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
  });
});

describe("Instant on a wallet whose admin is a wallet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves it on Ask and files its Instant for the admin to sign", async () => {
    mocks.search = agentQuery;
    const wallet = {
      ...trading,
      id: "g-mm",
      name: "MetaMask",
      connections: [],
      agent: { id: 90, name: "aomi/world", label: "World" },
    };
    const { writes, filed, assign } = walletServer(
      [wallet],
      Response.json({ error: "rules_signature_required" }, { status: 403 }),
    );
    render(<ConsentSheet {...verified} name="Codex" />);
    fireEvent.click(await screen.findByRole("button", { name: /^MetaMask: / }));
    fireEvent.click(screen.getByRole("button", { name: /^Instant/ }));
    mocks.signOut.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByText("Switch account"));
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await screen.findByText("Couldn’t sign out. Try again.");
    fireEvent.click(await allowButton());
    expect(
      await screen.findByText(
        'Instant on "MetaMask" needs its admin wallet to sign, so it asks for now. Approve it in Settings → Policies.',
      ),
    ).toBeInTheDocument();
    expect(writes).toEqual([
      { agent: "aomi/world", wallets: [{ id: "g-mm", ask_mode: "instant" }] },
      { agent: "aomi/world", wallets: [{ id: "g-mm", ask_mode: "ask_aomi" }] },
    ]);
    expect(filed).toEqual([{ instant: ["oauth:codex-mcp"] }]);
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Return to Codex" }));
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
  it.each(["aomi:read", "aomi:act", "aomi:execute"])(
    "explains the budget and signing rights for %s",
    (scope) => {
      const lines = scopeLines(["aomi:read", scope]);
      expect(
        lines.filter((line) => line.includes("$20 in Aomi credits per day")),
      ).toHaveLength(scope === "aomi:read" ? 0 : 1);
      expect(lines.some((line) => line.includes("sign and send"))).toBe(
        scope === "aomi:execute",
      );
    },
  );
});
