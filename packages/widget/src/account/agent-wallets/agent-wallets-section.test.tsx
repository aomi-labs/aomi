import { getAddress } from "viem";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AomiCommits, shortAddress } from "@aomi-labs/client";
import {
  AccountOverviewFixture,
  seedAccountOverview,
} from "@/test/account-overview-fixture";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { entry, rulesOf } from "@/account/rules/test-fixtures";
import { AgentWalletsSection } from "./agent-wallets-section";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/frame/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/frame/navigation")>()),
  useFrameNavigation: () => ({ page: { name: "chat" }, navigate }),
}));

const commit = vi.hoisted(() => ({
  approve: vi.fn(async () => undefined),
  refs: [] as string[],
  state: "awaiting_approval",
  /** A second transfer in the batch, or null for a single commit. */
  second: null as string | null,
  /** The chain takes it from this wallet only. */
  owner: null as object | null,
  reject: vi.fn(async () => undefined),
  listeners: new Set<() => void>(),
}));
/** A fake commit handle: `aomi.commits.get(ref)` answers it in place of GET /v1/commits/:ref. */
async function fakeCommit(ref: string) {
  commit.refs.push(ref);
  const member = (commit_id: string, state: string) => ({
    commit_id,
    state,
    transaction_url: `https://basescan.org/tx/${commit_id}`,
    version: 1,
    ...(commit.owner ? { owner_sign: commit.owner } : {}),
  });
  const batch = () => [
    member(ref, commit.state),
    ...(commit.second === null ? [] : [member(`${ref}-2`, commit.second)]),
  ];
  const terminal = (state: string) =>
    ["confirmed", "failed", "rejected", "expired"].includes(state);
  return {
    ref,
    approve: async () => {
      await commit.approve();
      commit.state = "confirmed";
    },
    reject: commit.reject,
    refresh: async () => batch()[0],
    subscribe: (listener: () => void) => {
      commit.listeners.add(listener);
      return () => commit.listeners.delete(listener);
    },
    close: () => undefined,
    get view() {
      return batch()[0];
    },
    get batch() {
      return batch();
    },
    get settlement() {
      const all = batch();
      const done = all.every((view) => terminal(view.state));
      const failed = done
        ? all.find((view) => view.state !== "confirmed")
        : undefined;
      return { done, confirmed: done && !failed, failed, last: all.at(-1) };
    },
  };
}

const EVM = "0xae86000000000000000000000000000000009738";
const SVM = "B4KZ1111111111111111111111111111111UJVo";
const SOLO = "0x5010000000000000000000000000000000000c0d";

const wallet = (id: string, name: string, extra: object = {}) => ({
  id,
  name,
  paused: false,
  archived_at: null,
  agent: null,
  last_used_at: null,
  created_at: 1_760_000_000,
  addresses: [],
  connections: [],
  ...extra,
});
const trading = wallet("g-trading", "Trading", {
  last_used_at: 1_760_000_500,
  addresses: [
    { family: "evm", address: EVM, wallet_id: "w_12" },
    { family: "svm", address: SVM, wallet_id: "w_13" },
  ],
  connections: [
    { key: "oauth:c1", label: "Claude Code", ask_mode: "ask_aomi" },
    { key: "portal", label: "Aomi", ask_mode: "instant" },
  ],
});
const world = wallet("g-world", "World", {
  agent: { id: 90, name: "world", label: "World" },
});
const hoodit = wallet("g-hoodit", "Hoodit", {
  paused: true,
  agent: { id: 86, name: "hoodit", label: "Hoodit" },
});
const extra = wallet("g-extra", "Extra");
const old = wallet("g-old", "Old", {
  archived_at: 1_760_000_100,
  addresses: [
    { family: "evm", address: SOLO, wallet_id: "w_20" },
    { family: "svm", address: SVM, wallet_id: "w_21" },
  ],
});
const connection = (key: string, kind: string, name: string, extra = {}) => ({
  key,
  kind,
  name,
  detail: null,
  telegram: null,
  agent: null,
  ask_only: false,
  wallets: [],
  last_used_at: null,
  connected_at: null,
  removable: kind !== "portal",
  ...extra,
});
const connections = [
  connection("portal", "portal", "Aomi", {
    wallets: [
      {
        id: "g-trading",
        name: "Trading",
        ask_mode: "instant",
        archived: false,
      },
    ],
  }),
  connection("oauth:c1", "ai", "Claude Code", {
    detail: "AI client",
    wallets: [
      {
        id: "g-trading",
        name: "Trading",
        ask_mode: "ask_aomi",
        archived: false,
      },
    ],
  }),
];

const agentRow = (
  address: string,
  id: string,
  active = false,
  label = "Trading",
): WalletRow =>
  ({
    key: `${address.startsWith("0x") ? "evm" : "svm"}:${address}`,
    family: address.startsWith("0x") ? "evm" : "svm",
    address,
    kind: "agent",
    state: "ready",
    label,
    linkedWalletId: id,
    linked: true,
    connected: false,
    operating: active,
    active,
    pendingStep: null,
    actions: [],
  }) as WalletRow;
const rows = [agentRow(EVM, "12"), agentRow(SVM, "13", true)];

/** `GET /v1/account/agent-wallets/g-trading/rules`. */
let list: { pause_all: boolean; wallets: object[] };
let calls: { method: string; path: string; body: unknown }[] = [];
let respond: (method: string, path: string) => Response | undefined;
beforeEach(() => {
  calls = [];
  commit.state = "awaiting_approval";
  commit.second = null;
  commit.owner = null;
  commit.reject.mockClear();
  commit.listeners.clear();
  commit.refs = [];
  commit.approve.mockReset();
  respond = () => undefined;
  list = {
    pause_all: false,
    wallets: [trading, world, hoodit, extra, old],
  };
  vi.spyOn(AomiCommits.prototype, "get").mockImplementation(
    fakeCommit as never,
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://portal.test");
      const method = init?.method ?? "GET";
      calls.push({
        method,
        path: `${url.pathname}${url.search}`,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      const answer = respond(method, url.pathname);
      if (answer) return answer;
      if (url.pathname === "/v1/account/agent-wallets")
        return Response.json(list);
      if (url.pathname === "/v1/account/connections")
        return Response.json({ connections });
      if (url.pathname.endsWith("/balances"))
        return Response.json({ networks: [] });
      if (method === "PATCH") return Response.json(trading);
      return Response.json({ pause_all: false });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderSection(walletRows = rows) {
  await act(async () => {
    render(
      <div>
        <AgentWalletsSection rows={walletRows} pending={null} />
      </div>,
      { wrapper: AccountOverviewFixture },
    );
  });
  await screen.findByRole("button", { name: /^Manage Trading/ });
}
const parent = (id: string) =>
  document.querySelector(`[data-agent-wallet="${id}"]`) as HTMLElement;
/** Opens a wallet's Manage sheet by clicking its row. */
const manage = async (name: string) => {
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(`^Manage ${name}\\b`) }),
  );
  return screen.findByRole("dialog");
};
/** The sheet's own actions, in order. */
const actionsOf = (sheet: HTMLElement) =>
  Array.from(sheet.querySelectorAll("button"))
    .map((button) => button.textContent ?? "")
    .filter((text) => /^(Send|Rename|Archive|Restore)/.test(text));
const writes = () => calls.filter((call) => call.method !== "GET");

describe("Delegated agent wallets", () => {
  function delegated(changes: object = {}, paused = false) {
    return wallet("g-service", "Example", {
      paused,
      connections: [{ key: "portal", label: "Aomi", ask_mode: "ask_client" }],
      delegation: {
        name: "Example",
        key_address: EVM,
        package: "demo/service",
        network: "testnet",
        owner: SOLO,
        expires_at_ms: Date.now() + 60_000,
        ask_only: false,
        status: "active",
        account: "007",
        recovery_url: "https://example.com/keys",
        note: "This key can publish updates.",
        ...changes,
      },
    });
  }

  it("opens like any wallet, with only authorized actions and no extra account reads", async () => {
    list.wallets = [trading, delegated()];
    await renderSection();
    const row = parent("g-service");
    expect(row).toHaveTextContent("Example Testnet");
    expect(row).toHaveTextContent(`Trades for ${shortAddress(SOLO)}`);
    expect(row).not.toHaveTextContent(/Connected|Setup pending/);
    expect(row.querySelector("[data-package-icon]")).toHaveAttribute(
      "data-package-icon",
      expect.stringContaining("/api/packages/demo%2Fservice/icon"),
    );
    const sheet = await manage("Example");
    expect(actionsOf(sheet)).toEqual([]);
    expect(
      within(sheet).getByRole("switch", { name: "Pause Example" }),
    ).toBeInTheDocument();
    expect(within(sheet).getByText("Who can use it")).toBeInTheDocument();
    expect(sheet).toHaveTextContent(`${shortAddress(SOLO)} · until `);
    expect(sheet).not.toHaveTextContent(EVM);
    expect(within(sheet).queryByRole("link")).toBeNull();
    expect(
      within(sheet).queryByText(
        /Receive|Send|Withdraw|Policies|Rename|Archive|Checking/,
      ),
    ).toBeNull();
    expect(
      calls.some(({ path }) => path.includes("include_delegations=true")),
    ).toBe(true);
    expect(calls.some(({ path }) => path.includes("/g-service/"))).toBe(false);
  });

  it("defaults to Ask and confirms Instant for this service without changing other wallets", async () => {
    list.wallets = [trading, delegated()];
    await renderSection();
    const sheet = await manage("Example");
    await within(sheet).findByText("Claude Code");
    const portal = sheet.querySelector<HTMLElement>(
      '[data-connection-ask-mode="portal"]',
    )!;
    const mode = within(portal).getByRole("button", { name: /: Ask$/ });
    await waitFor(() => expect(mode).toBeEnabled());
    fireEvent.click(mode);
    fireEvent.click(screen.getByRole("button", { name: /^Instant/ }));
    expect(await screen.findByText(/can sign on Example/)).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PUT",
          path: "/v1/account/connections/portal/wallets",
          body: {
            wallets: [
              { id: "g-trading", ask_mode: "instant" },
              { id: "g-service", ask_mode: "instant" },
            ],
          },
        },
      ]),
    );
  });

  it("keeps an ask-only delegation locked and uses the ordinary Pause switch", async () => {
    list.wallets = [trading, delegated({ ask_only: true })];
    await renderSection();
    const sheet = await manage("Example");
    expect(
      within(sheet).queryByRole("button", { name: /: (Ask|Instant)$/ }),
    ).toBeNull();
    // Every connection of the account, Aomi included, each held at Ask.
    expect(await within(sheet).findAllByText("Ask")).toHaveLength(2);
    list.wallets = [trading, delegated({ ask_only: true }, true)];
    fireEvent.click(
      within(sheet).getByRole("switch", { name: "Pause Example" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: "/v1/account/agent-wallets/g-service",
          body: { paused: true },
        },
      ]),
    );
    expect(
      await within(parent("g-service")).findByText("Paused"),
    ).toBeInTheDocument();
  });

  it.each(["pending", "restricted"])(
    "keeps a %s grant recoverable without enabling it",
    async (status) => {
      list.wallets = [trading, delegated({ status })];
      await renderSection();
      const sheet = await manage("Example");
      expect(sheet).toHaveTextContent("Ask Aomi to finish connecting");
      expect(
        within(sheet).queryByRole("button", { name: /: (Ask|Instant)$/ }),
      ).toBeNull();
      expect(
        within(sheet).getByRole("switch", { name: "Pause Example" }),
      ).toBeEnabled();
      expect(
        within(sheet).getByRole("button", { name: "Disconnect" }),
      ).toBeEnabled();
      expect(within(sheet).getByRole("link")).toHaveAttribute(
        "href",
        "https://example.com/keys",
      );
    },
  );

  it("lets owners inspect expired access without reactivating it", async () => {
    list.wallets = [trading, delegated({ expires_at_ms: Date.now() - 1 })];
    await renderSection();
    expect(parent("g-service")).toHaveTextContent("Expired");
    const sheet = await manage("Example");
    expect(within(sheet).queryByRole("switch")).toBeNull();
    expect(
      within(sheet).queryByRole("button", { name: /: (Ask|Instant)$/ }),
    ).toBeNull();
    expect(within(sheet).getByRole("link")).toHaveAttribute(
      "href",
      "https://example.com/keys",
    );
    expect(writes()).toHaveLength(0);
  });

  it("keeps local disconnect separate from remote revocation, even without connection settings", async () => {
    list.wallets = [trading, delegated()];
    respond = (_method, path) =>
      path.endsWith("/connections")
        ? new Response(null, { status: 503 })
        : undefined;
    await renderSection();
    const sheet = await manage("Example");
    fireEvent.click(within(sheet).getByText("Disconnect"));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(
      "keeps its access until you revoke it on Example",
    );
    expect(
      within(confirm).getByRole("link", { name: "Open Example" }),
    ).toHaveAttribute("href", "https://example.com/keys");
    list.wallets = [trading, delegated({ status: "disabled" })];
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Disconnect" }),
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          method: "PATCH",
          path: "/v1/account/agent-wallets/g-service",
          body: { disconnect: true },
        },
      ]),
    );
    expect(
      await within(sheet).findByText(/Aomi no longer signs/),
    ).toBeInTheDocument();
    expect(
      within(sheet).queryByRole("button", { name: /: (Ask|Instant)$/ }),
    ).toBeNull();
    expect(
      within(sheet).queryByRole("button", { name: "Disconnect" }),
    ).toBeNull();
    expect(within(sheet).getByRole("link")).toHaveAttribute(
      "href",
      "https://example.com/keys",
    );
  });
});

describe("Agent wallets band", () => {
  it("shows the three most recent, their addresses in the row, then Show all and Archived", async () => {
    await renderSection();
    const shown = Array.from(
      document.querySelectorAll("[data-agent-wallet]"),
    ).map((node) => node.getAttribute("data-agent-wallet"));
    expect(shown).toEqual(["g-trading", "g-world", "g-hoodit"]);
    expect(
      parent("g-trading").querySelectorAll("[data-wallet-row]"),
    ).toHaveLength(2);
    expect(parent("g-trading")).not.toHaveTextContent(/connection/);
    expect(parent("g-world")).toHaveTextContent("Made in World");
    expect(parent("g-world")).toHaveTextContent("Not used yet");
    expect(within(parent("g-hoodit")).getByText("Paused")).toBeTruthy();
    expect(
      parent("g-trading").querySelectorAll("[data-wallet-row][data-active]"),
    ).toHaveLength(1);
    // The rest open in place, under the three; no sheet and no band menu.
    const all = screen.getByRole("button", {
      name: "Show all 4 agent wallets",
    });
    expect(all).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(all);
    expect(document.querySelectorAll("[data-agent-wallet]")).toHaveLength(4);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(document.querySelectorAll("[data-agent-wallet]")).toHaveLength(3);
    expect(screen.queryByText("Pause all")).toBeNull();
    expect(screen.queryByText("Old")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    expect(parent("g-old")).toHaveTextContent("Old");
    for (const gone of ["$", "Export", "Use for an agent", "Lock"])
      expect(screen.queryByText(gone)).toBeNull();
  });

  it("offers Rename, Pause and Archive in Manage; Restore when archived", async () => {
    await renderSection();
    const sheet = await manage("World");
    expect(actionsOf(sheet)).toEqual(["Rename", "Archive"]);
    fireEvent.click(
      within(sheet).getAllByRole("button", { name: "Close" })[0]!,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    expect(actionsOf(await manage("Old"))).toEqual(["Send", "Restore"]);
  });

  it("never shows or restores an archived wallet that lost its key", async () => {
    const keyless = wallet("g-keyless", "Keyless", { archived_at: 1 });
    list.wallets = [trading, keyless];
    await renderSection();
    expect(screen.queryByRole("button", { name: /Archived/ })).toBeNull();
    cleanup();

    list.wallets = [trading, keyless, old];
    await renderSection();
    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    expect(parent("g-old")).toBeInTheDocument();
    expect(screen.queryByText("Keyless")).toBeNull();
  });

  it("names the address of a wallet that has one", async () => {
    const solo = wallet("g-solo", "Solo", {
      addresses: [{ family: "evm", address: SOLO, wallet_id: "w_14" }],
    });
    list.wallets = [trading, solo];
    await renderSection([...rows, agentRow(SOLO, "14", false, "Solo")]);
    const row = parent("g-solo");
    expect(row.querySelectorAll("[data-wallet-row]")).toHaveLength(1);
    expect(within(row).getByText("Solo")).toBeInTheDocument();
    expect(
      within(row).getByRole("button", {
        name: `Manage Solo ${shortAddress(SOLO)}`,
      }),
    ).toBeInTheDocument();
  });

  it("pauses one wallet; Resume all shows only while everything is paused", async () => {
    await renderSection();
    const pause = within(await manage("World")).getByRole("switch", {
      name: "Pause World",
    });
    await act(async () => fireEvent.click(pause));
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: "/v1/account/agent-wallets/g-world",
        body: { paused: true },
      },
    ]);
    expect(screen.queryByRole("button", { name: "Resume all" })).toBeNull();
  });

  it("resumes everything when all wallets were paused", async () => {
    list.pause_all = true;
    await renderSection();
    expect(screen.getByText("All paused, nothing signs")).toBeInTheDocument();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume all" })),
    );
    expect(writes().at(-1)).toEqual({
      method: "PUT",
      path: "/v1/account/pause-all",
      body: { paused: false },
    });
  });

  it("renames in a dialog", async () => {
    await renderSection();
    fireEvent.click(within(await manage("World")).getByText("Rename"));
    const dialog = await screen.findByRole("dialog", {
      name: "Rename agent wallet",
    });
    const input = within(dialog).getByRole("textbox", { name: "Name" });
    expect(input).toHaveValue("World");
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "   " } });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "  Markets " } });
    await act(async () => fireEvent.submit(input));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename agent wallet" }),
      ).toBeNull(),
    );
    expect(writes()).toEqual([
      {
        method: "PATCH",
        path: "/v1/account/agent-wallets/g-world",
        body: { name: "Markets" },
      },
    ]);
  });

  it("offers Send first when archiving a funded wallet, and explains a busy one", async () => {
    respond = (method, path) =>
      path.endsWith("/balances")
        ? Response.json({
            networks: [
              {
                chain_id: 8453,
                name: "Base",
                usd_total: "1.00",
                assets: [
                  {
                    token: "native",
                    symbol: "ETH",
                    decimals: 18,
                    amount: "0.001",
                    usd: "1.00",
                  },
                ],
              },
            ],
          })
        : method === "PATCH"
          ? Response.json({ error: "agent_wallet_busy" }, { status: 409 })
          : undefined;
    await renderSection();
    const archive = within(await manage("Trading")).getByText("Archive");
    await act(async () => fireEvent.click(archive));
    const dialog = await screen.findByRole("alertdialog", {
      name: 'Archive "Trading"?',
    });
    expect(dialog).toHaveTextContent("It still holds funds.");
    expect(
      within(dialog).getByRole("button", { name: "Send first" }),
    ).toBeInTheDocument();
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: "Archive" })),
    );
    expect(writes().at(-1)).toMatchObject({ body: { archived: true } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This wallet has an action in progress.",
    );
  });

  it("leads from a wallet to its connections and its live rules, and has no rules once archived", async () => {
    respond = (_method, path) =>
      path.endsWith("/rules")
        ? Response.json(
            rulesOf({
              apps: [entry("jupiter"), entry("kamino")],
            }),
          )
        : undefined;
    const opened: unknown[] = [];
    const listen = (event: Event) =>
      opened.push((event as CustomEvent<unknown>).detail);
    window.addEventListener("aomi:open-settings", listen);
    try {
      await renderSection();
      const sheet = await manage("Trading");
      const rules = await within(sheet).findByRole("button", {
        name: "Rules 2",
      });
      // The rules themselves are managed on the Rules page.
      expect(
        within(sheet).queryByRole("switch", { name: /linked wallet/ }),
      ).toBeNull();
      expect(
        calls.some(
          (call) => call.path === "/v1/account/wallets/g-trading/rules",
        ),
      ).toBe(true);
      fireEvent.click(rules);
      expect(navigate).toHaveBeenCalledWith({
        name: "rules",
        wallet: "g-trading",
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(
        within(await manage("Trading")).getByRole("button", {
          name: "Connections",
        }),
      );
      expect(opened).toEqual(["connections"]);

      fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
      const archived = await manage("Old");
      expect(
        within(archived).queryByRole("button", { name: /Rules/ }),
      ).toBeNull();
      expect(calls.some((call) => call.path.includes("g-old/rules"))).toBe(
        false,
      );
    } finally {
      window.removeEventListener("aomi:open-settings", listen);
    }
  });

  it("manages a wallet: who can use it, actions, and Receive with QR, the address and its networks", async () => {
    await renderSection();
    const sheet = await manage("Trading");
    // Who can use it, Aomi included, each with its ask mode on this wallet.
    expect(within(sheet).getByText("Who can use it")).toBeInTheDocument();
    expect(await within(sheet).findByText("Claude Code")).toBeInTheDocument();
    const askMode = within(sheet).getByRole("button", {
      name: "Trading: Ask",
    });
    expect(within(sheet).getByText("Aomi")).toBeInTheDocument();
    fireEvent.click(askMode);
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: /^Ask in Claude Code/ }),
      ),
    );
    expect(writes().at(-1)).toEqual({
      method: "PUT",
      path: "/v1/account/connections/oauth%3Ac1/wallets",
      body: { wallets: [{ id: "g-trading", ask_mode: "ask_client" }] },
    });
    // Send, Rename and a Pause switch, then Archive alone at the bottom.
    const actions = within(sheet)
      .getAllByRole("button")
      .map((button) => button.textContent)
      .filter((text) =>
        ["Send", "Rename", "Archive"].some((label) => text === label),
      );
    expect(actions).toEqual(["Send", "Rename", "Archive"]);
    expect(within(sheet).queryByRole("button", { name: /^Limits/ })).toBeNull();
    expect(
      within(sheet).getByRole("switch", { name: "Pause Trading" }),
    ).toHaveAttribute("aria-checked", "false");

    fireEvent.click(within(sheet).getByRole("button", { name: /Receive/ }));
    const receive = await screen.findByRole("dialog");
    expect(
      within(receive).getByRole("img", {
        name: `QR code for ${getAddress(EVM)}`,
      }),
    ).toBeInTheDocument();
    expect(receive).toHaveTextContent(getAddress(EVM));
    expect(
      within(receive).getByRole("link", { name: "Explorer" }),
    ).toHaveAttribute("href", expect.stringContaining(getAddress(EVM)));
    for (const network of ["Ethereum", "Base", "Robinhood Chain", "Arc"])
      expect(
        within(receive).getByRole("button", { name: network }),
      ).toBeInTheDocument();
    for (const other of ["Sepolia", "HyperEVM", "Linea"])
      expect(within(receive).queryByRole("button", { name: other })).toBeNull();
    fireEvent.click(within(receive).getByRole("radio", { name: "SVM" }));
    expect(receive).toHaveTextContent(SVM);
    expect(within(receive).queryByRole("button", { name: "Base" })).toBeNull();
  });

  it("shows no family tabs on Receive for a one-address wallet, and Restore alone when archived", async () => {
    const solo = wallet("g-solo", "Solo", {
      addresses: [{ family: "evm", address: SOLO, wallet_id: "w_14" }],
    });
    list.wallets = [trading, solo, old];
    await renderSection([...rows, agentRow(SOLO, "14", false, "Solo")]);
    const sheet = await manage("Solo");
    fireEvent.click(within(sheet).getByRole("button", { name: /Receive/ }));
    const receive = await screen.findByRole("dialog");
    expect(receive).toHaveTextContent(getAddress(SOLO));
    expect(within(receive).queryByRole("radiogroup")).toBeNull();
    fireEvent.click(
      within(receive).getAllByRole("button", { name: "Close" })[0]!,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    const archived = await manage("Old");
    expect(
      within(archived).getByRole("button", { name: "Restore" }),
    ).toBeInTheDocument();
    for (const gone of ["Rename", "Archive"])
      expect(within(archived).queryByRole("button", { name: gone })).toBeNull();
    expect(within(archived).queryByRole("switch")).toBeNull();
    // Nothing can use it, so nothing is asked who may.
    expect(archived).not.toHaveTextContent("Who can use it");
  });

  it("shows a wallet still being made, then its address once it is there", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const making = wallet("g-new", "Fresh", {
        addresses: [{ family: "evm", address: SOLO, wallet_id: "w_14" }],
        pending: ["svm"],
      });
      list.wallets = [trading, making];
      await renderSection([...rows, agentRow(SOLO, "14", false, "Fresh")]);
      const spinner = () =>
        within(parent("g-new")).queryByRole("status", { name: "Being made" });
      expect(spinner()).toBeInTheDocument();
      expect(parent("g-new")).not.toHaveTextContent("Being made");
      const sheet = await manage("Fresh");
      fireEvent.click(within(sheet).getByRole("button", { name: /Receive/ }));
      fireEvent.click(await screen.findByRole("radio", { name: "SVM" }));
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Its Solana address is being made.",
      );
      expect(screen.queryByRole("img", { name: /^QR code/ })).toBeNull();
      list.wallets = [
        trading,
        {
          ...making,
          pending: undefined,
          addresses: [
            ...making.addresses,
            { family: "svm", address: SVM, wallet_id: "w_15" },
          ],
        },
      ];
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(
        await screen.findByRole("img", { name: `QR code for ${SVM}` }),
      ).toBeVisible();
      expect(spinner()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives out no address where deposits are stopped, and still sends", async () => {
    list = {
      ...list,
      deposits_stopped: ["svm"],
      wallets: [trading, wallet("g-new", "Fresh", { pending: ["svm"] })],
    } as typeof list;
    await renderSection();
    expect(parent("g-new")).toHaveTextContent("Stopped");
    const sheet = await manage("Trading");
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeEnabled();
    fireEvent.click(within(sheet).getByRole("button", { name: /Receive/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "SVM" }));
    const receive = screen.getByRole("dialog");
    expect(receive).toHaveTextContent("Solana deposits are stopped for now.");
    expect(receive).not.toHaveTextContent(SVM);
    expect(within(receive).queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("sends on Ethereum only with ETH for gas, and on no other network it can't use", async () => {
    const usdc = {
      token: "0xusdc",
      symbol: "USDC",
      decimals: 6,
      amount: "10",
      usd: "10",
    };
    const eth = (amount: string) => ({
      token: "native",
      symbol: "ETH",
      decimals: 18,
      amount,
      usd: null,
    });
    let assets: object[] = [usdc];
    respond = (_, path) =>
      path.endsWith("/balances")
        ? Response.json({
            networks: [
              { chain_id: 1, name: "Ethereum", assets },
              { chain_id: 999, name: "HyperEVM", assets: [usdc] },
            ],
          })
        : undefined;
    await renderSection();
    const open = async () => {
      fireEvent.click(
        within(await manage("Trading")).getByRole("button", { name: "Send" }),
      );
      const sheet = await screen.findByRole("dialog");
      const row = await within(sheet).findByText("Ethereum");
      expect(sheet).not.toHaveTextContent("HyperEVM");
      fireEvent.click(row);
      return sheet;
    };
    let sheet = await open();
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send USDC" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Max" }));
    expect(sheet).toHaveTextContent("Needs ETH on Ethereum for gas.");
    const next = () => within(sheet).getByRole("button", { name: "Next" });
    expect(next()).toBeDisabled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    assets = [eth("0.5")];
    sheet = await open();
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send ETH" }));
    fireEvent.change(within(sheet).getByRole("textbox"), {
      target: { value: "0.5" },
    });
    expect(sheet).toHaveTextContent("Leave some ETH for gas, or use Max.");
    expect(next()).toBeDisabled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Max" }));
    expect(sheet).toHaveTextContent("Max keeps enough ETH for gas.");
    fireEvent.click(next());
    expect(sheet).toHaveTextContent("Network feeFrom its ETH");
  });

  it("withdraws in three steps and approves the commit on the spot", async () => {
    const own = {
      ...rows[0]!,
      key: "evm:0x80c4",
      kind: "external",
      address: "0x80c400000000000000000000000000000000293a",
      label: undefined,
      brand: "MetaMask",
      linkedWalletId: "9",
    } as WalletRow;
    respond = (method, path) =>
      path.endsWith("/balances")
        ? Response.json({
            networks: [
              {
                chain_id: 8453,
                name: "Base",
                usd_total: "412.18",
                assets: [
                  {
                    token: "0xusdc",
                    symbol: "USDC",
                    decimals: 6,
                    amount: "312.40",
                    usd: "312.40",
                  },
                  {
                    token: "native",
                    symbol: "ETH",
                    decimals: 18,
                    amount: "0.0312",
                    usd: "99.78",
                  },
                ],
              },
              { chain_id: 1, name: "Ethereum", assets: [] },
            ],
          })
        : path.endsWith("/withdraw")
          ? Response.json({
              ref: "c_1",
              stays: { amount: "0.0014", text: "Up to 0.0014 ETH stays" },
            })
          : undefined;
    await act(async () => {
      render(<AgentWalletsSection rows={[...rows, own]} pending={null} />, {
        wrapper: AccountOverviewFixture,
      });
    });
    await screen.findByRole("button", { name: /^Manage Trading/ });
    fireEvent.click(
      within(await manage("Trading")).getByRole("button", {
        name: "Send",
      }),
    );
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("1 more network")).toBeInTheDocument();
    fireEvent.click(await within(sheet).findByText("Base"));
    expect(sheet).toHaveTextContent("Step 2 of 3");
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send USDC" }));
    fireEvent.change(
      within(sheet).getByRole("textbox", { name: "USDC amount" }),
      {
        target: { value: "500" },
      },
    );
    expect(within(sheet).getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.change(
      within(sheet).getByRole("textbox", { name: "USDC amount" }),
      {
        target: { value: "312.4" },
      },
    );
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send ETH" }));
    fireEvent.click(within(sheet).getAllByRole("button", { name: "Max" })[1]!);
    expect(sheet).not.toHaveTextContent("Max keeps");
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    expect(
      within(sheet).getByRole("radio", { name: /MetaMask/ }),
    ).toHaveAttribute("aria-checked", "true");
    expect(sheet).toHaveTextContent("2 transfers on Base");
    expect(sheet).toHaveTextContent("Network feeFree");
    commit.second = "submitted";
    await act(async () =>
      fireEvent.click(
        within(sheet).getByRole("button", { name: "Sign transaction" }),
      ),
    );
    expect(writes().at(-1)).toEqual({
      method: "POST",
      path: "/v1/account/agent-wallets/g-trading/withdraw",
      body: {
        family: "evm",
        chain_id: 8453,
        to: own.address,
        assets: [
          { token: "0xusdc", amount: "312.4" },
          { token: "native", amount: "max" },
        ],
      },
    });
    expect(commit.refs).toEqual(["c_1"]);
    expect(commit.approve).toHaveBeenCalledOnce();
    expect(screen.getByText("Up to 0.0014 ETH stays")).toBeInTheDocument();
    // The USDC transfer confirmed, the ETH one is still on its way.
    expect(
      await screen.findByRole("heading", { name: "Signing…" }),
    ).toBeInTheDocument();
    act(() => {
      commit.second = "confirmed";
      commit.listeners.forEach((listener) => listener());
    });
    expect(await screen.findByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("View transfer 2 on explorer")).toBeInTheDocument();
  });

  it("sends from a protected chain with the owner's signature, and takes it back on Cancel", async () => {
    const own = {
      ...rows[0]!,
      key: "evm:0x80c4",
      kind: "external",
      address: "0x80c400000000000000000000000000000000293a",
      label: undefined,
      brand: "MetaMask",
      linkedWalletId: "9",
    } as WalletRow;
    commit.owner = {
      signer: own.address,
      name: "MetaMask",
      chain: "eip155:8453",
      text: "You own this wallet",
    };
    respond = (_method, path) =>
      path.endsWith("/protection")
        ? Response.json({
            wallet: { id: "g-trading", name: "Trading", standing: "active" },
            revision: 1,
            text: "Protected",
            owners: {
              evm: { address: own.address, name: "MetaMask" },
              solana: null,
            },
            chains: [
              {
                chain: "eip155:8453",
                state: "on",
                text: "Protected",
                offered: true,
                why_not: null,
                read_at: 1,
                parts: [],
              },
            ],
            open: null,
            recovery: { wallets: [], tokens: [] },
          })
        : path.endsWith("/balances")
          ? Response.json({
              networks: [
                {
                  chain_id: 8453,
                  name: "Base",
                  assets: [
                    {
                      token: "0xusdc",
                      symbol: "USDC",
                      decimals: 6,
                      amount: "312.40",
                      usd: "312.40",
                    },
                  ],
                },
              ],
            })
          : path.endsWith("/withdraw")
            ? Response.json({ ref: "c_9" })
            : undefined;
    await act(async () => {
      render(<AgentWalletsSection rows={[...rows, own]} pending={null} />, {
        wrapper: AccountOverviewFixture,
      });
    });
    await screen.findByRole("button", { name: /^Manage Trading/ });
    fireEvent.click(
      within(await manage("Trading")).getByRole("button", { name: "Send" }),
    );
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(await within(sheet).findByText("Base"));
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send USDC" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Max" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    fireEvent.click(
      await within(sheet).findByRole("button", { name: "Continue" }),
    );
    const sign = await within(sheet).findByRole("button", {
      name: /^(Sign transaction|Switch to MetaMask)$/,
    });
    expect(sign.querySelector("[data-wallet-brand]")).toHaveAttribute(
      "data-wallet-brand",
      "metamask",
    );
    // A tap is never enough here.
    expect(commit.approve).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(commit.reject).toHaveBeenCalledOnce());
  });

  it.each([
    ["needs_sol_for_rent", "This wallet needs a little more SOL first."],
    ["leaves_too_little_sol", "Send a bit less SOL, or use Max."],
    ["too_little_sol", "A new address needs more SOL than that."],
  ])("says what to do about %s", async (code, words) => {
    respond = (method, path) =>
      path.endsWith("/balances")
        ? Response.json({
            networks: [
              {
                chain_id: "solana",
                name: "Solana",
                usd_total: "5.00",
                assets: [
                  {
                    token: "native",
                    symbol: "SOL",
                    decimals: 9,
                    amount: "0.03",
                    usd: "5.00",
                  },
                ],
              },
            ],
          })
        : path.endsWith("/withdraw")
          ? Response.json({ code, error: code }, { status: 422 })
          : undefined;
    await renderSection();
    fireEvent.click(
      within(await manage("Trading")).getByRole("button", {
        name: "Send",
      }),
    );
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("radio", { name: "SVM" }));
    fireEvent.click(
      await within(sheet).findByRole("button", { name: /Solana.*1 asset/ }),
    );
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send SOL" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Max" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    fireEvent.change(
      within(sheet).getByRole("textbox", { name: "Destination address" }),
      { target: { value: SVM } },
    );
    await act(async () =>
      fireEvent.click(
        within(sheet).getByRole("button", { name: "Sign transaction" }),
      ),
    );
    expect(
      await within(sheet).findByText(`Nothing was sent. ${words}`),
    ).toBeVisible();
    expect(commit.approve).not.toHaveBeenCalled();
  });

  it("after an ambiguous failure, retries the same withdrawal and never posts another", async () => {
    respond = (method, path) =>
      path.endsWith("/balances")
        ? Response.json({
            networks: [
              {
                chain_id: "solana",
                name: "Solana",
                usd_total: "5.00",
                assets: [
                  {
                    token: "native",
                    symbol: "SOL",
                    decimals: 9,
                    amount: "0.03",
                    usd: "5.00",
                  },
                ],
              },
            ],
          })
        : path.endsWith("/withdraw")
          ? Response.json({ ref: "c_2" })
          : undefined;
    commit.approve.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await renderSection();
    fireEvent.click(
      within(await manage("Trading")).getByRole("button", {
        name: "Send",
      }),
    );
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("radio", { name: "SVM" }));
    fireEvent.click(
      await within(sheet).findByRole("button", { name: /Solana.*1 asset/ }),
    );
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Send SOL" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Max" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    fireEvent.change(
      within(sheet).getByRole("textbox", { name: "Destination address" }),
      { target: { value: SVM } },
    );
    await act(async () =>
      fireEvent.click(
        within(sheet).getByRole("button", { name: "Sign transaction" }),
      ),
    );
    // Solana withdraws carry no chain id.
    expect(writes().at(-1)).toEqual({
      method: "POST",
      path: "/v1/account/agent-wallets/g-trading/withdraw",
      body: {
        family: "svm",
        to: SVM,
        assets: [{ token: "native", amount: "max" }],
      },
    });
    expect(
      await within(sheet).findByText(
        "The send is waiting for you. Try again to sign it.",
      ),
    ).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent("Nothing was sent");
    await act(async () =>
      fireEvent.click(within(sheet).getByRole("button", { name: "Try again" })),
    );
    expect(commit.approve).toHaveBeenCalledTimes(2);
    expect(
      writes().filter((call) => call.path.endsWith("/withdraw")),
    ).toHaveLength(1);
    expect(commit.refs).toEqual(["c_2"]);
    expect(await screen.findByText("Confirmed")).toBeInTheDocument();
  });
});
