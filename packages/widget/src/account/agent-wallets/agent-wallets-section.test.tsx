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
import { AgentWalletsSection } from "./agent-wallets-section";

const commit = vi.hoisted(() => ({
  approve: vi.fn(async () => undefined),
  refs: [] as string[],
  state: "awaiting_approval",
  /** A second transfer in the batch, or null for a single commit. */
  second: null as string | null,
  listeners: new Set<() => void>(),
}));
/** A fake commit handle: `aomi.commits.get(ref)` answers it in place of GET /v1/commits/:ref. */
async function fakeCommit(ref: string) {
  commit.refs.push(ref);
  const member = (commit_id: string, state: string) => ({
    commit_id,
    state,
    transaction_url: `https://basescan.org/tx/${commit_id}`,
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

/** `GET /v1/account/agent-wallets/g-trading/policy`. */
const walletPolicies = (extra: object = {}) => ({
  agent_wallet_id: "g-trading",
  wallet_name: "Trading",
  revision: 1,
  rules: { mode: "blacklist", rules: [], linked_only: true },
  sentences: ["Sends only to your linked wallets"],
  admin: { kind: "aomi_managed" },
  stopped_until: null,
  pending: null,
  enforced_by: {},
  enforcement: [],
  admin_wallets: [],
  ...extra,
});

let list: { pause_all: boolean; wallets: object[] };
let calls: { method: string; path: string; body: unknown }[] = [];
let respond: (method: string, path: string) => Response | undefined;
beforeEach(() => {
  calls = [];
  commit.state = "awaiting_approval";
  commit.second = null;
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
  await screen.findByRole("button", { name: "Actions for Trading" });
}
const parent = (id: string) =>
  document.querySelector(`[data-agent-wallet="${id}"]`) as HTMLElement;
const menuOf = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` }));
  return screen.getByRole("menu", { name: `Actions for ${name}` });
};
const names = (menu: HTMLElement) =>
  Array.from(menu.querySelectorAll('[role^="menuitem"]')).map(
    (item) => item.textContent,
  );
/** Opens a wallet's Manage sheet from its ⋯ menu. */
const manage = async (name: string) => {
  fireEvent.click(within(menuOf(name)).getByText("Manage"));
  return screen.findByRole("dialog");
};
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

  it("uses the same wallet menu, with only authorized actions and no extra account reads", async () => {
    list.wallets = [trading, delegated()];
    await renderSection();
    const row = parent("g-service");
    expect(row).toHaveTextContent("Example · Testnet");
    expect(row).toHaveTextContent(`Owner ${shortAddress(SOLO)} · Account 007`);
    expect(row).not.toHaveTextContent(/Connected|Setup pending/);
    expect(row.querySelector("[data-package-icon]")).toHaveAttribute(
      "data-package-icon",
      expect.stringContaining("/api/packages/demo%2Fservice/icon"),
    );
    const menu = menuOf("Example");
    expect(names(menu)).toEqual(["Manage", "Pause"]);
    fireEvent.click(within(menu).getByText("Manage"));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Who can use it")).toBeInTheDocument();
    expect(within(sheet).getByText(SOLO)).toBeInTheDocument();
    expect(within(sheet).getByText(EVM)).toBeInTheDocument();
    expect(
      within(sheet).getByText("This key can publish updates."),
    ).toBeInTheDocument();
    expect(
      within(sheet).queryByText(
        /Receive|Send|Withdraw|Policies|Rename|Archive|Claude Code|Checking/,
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
    fireEvent.click(screen.getByText("Example · Testnet"));
    const sheet = await screen.findByRole("dialog");
    const mode = within(sheet).getByRole("combobox");
    await waitFor(() => expect(mode).toBeEnabled());
    expect(mode).toHaveTextContent("Ask");
    fireEvent.click(mode);
    fireEvent.click(screen.getByText("Instant"));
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
    expect(within(sheet).queryByRole("combobox")).toBeNull();
    expect(within(sheet).getByText("Ask")).toBeInTheDocument();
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
      expect(sheet).toHaveTextContent("Ask Aomi to finish authorizing");
      expect(within(sheet).queryByRole("combobox")).toBeNull();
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
    expect(within(sheet).queryByRole("combobox")).toBeNull();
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
    expect(confirm).toHaveTextContent("Revoke the key separately on Example");
    expect(
      within(confirm).getByRole("link", { name: "Manage access on Example" }),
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
      await within(sheet).findByText(/Aomi has stopped signing/),
    ).toBeInTheDocument();
    expect(within(sheet).queryByRole("combobox")).toBeNull();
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
  it("shows the three most recent without agent labels, the EVM/SVM rows under the active one, then Show all and Archived", async () => {
    await renderSection();
    expect(
      screen.getByText("Hosted by Aomi · choose how each connection signs"),
    ).toBeInTheDocument();
    const shown = Array.from(
      document.querySelectorAll("[data-agent-wallet]"),
    ).map((node) => node.getAttribute("data-agent-wallet"));
    expect(shown).toEqual(["g-trading", "g-world", "g-hoodit"]);
    // Every parent reads "N addresses · EVM/SVM"; no connection count.
    expect(parent("g-trading")).toHaveTextContent("2 addresses · EVM/SVM");
    expect(parent("g-trading")).not.toHaveTextContent(/connection/);
    // Rows name no agent; Paused sits at the row's end.
    expect(parent("g-world")).toHaveTextContent("0 addresses");
    expect(within(parent("g-world")).queryByText("used by World")).toBeNull();
    expect(within(parent("g-hoodit")).getByText("Paused")).toBeTruthy();
    // The active wallet starts open, its SVM child row striped Active.
    const toggle = within(parent("g-trading")).getByRole("button", {
      name: "Hide Trading addresses",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const active = parent("g-trading").querySelector("[data-active]")!;
    expect(active).toHaveTextContent("Trading");
    expect(within(active as HTMLElement).getByText("Active")).toBeTruthy();
    fireEvent.click(toggle);
    expect(parent("g-trading").querySelector("[data-wallet-row]")).toBeNull();
    // Wallets without addresses have nothing to expand.
    expect(
      within(parent("g-world")).queryByRole("button", {
        name: /^(Show|Hide) /,
      }),
    ).toBeNull();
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
    expect(
      screen.queryByRole("button", { name: "Actions for agent wallets" }),
    ).toBeNull();
    expect(screen.queryByText("Pause all")).toBeNull();
    expect(screen.queryByText("Old")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    expect(parent("g-old")).toHaveTextContent("2 addresses");
    for (const gone of ["$", "Export", "Use for an agent", "Lock"])
      expect(screen.queryByText(gone)).toBeNull();
  });

  it("offers Manage, Rename, Pause and Archive; Restore when archived", async () => {
    await renderSection();
    const worldMenu = menuOf("World");
    expect(names(worldMenu)).toEqual(["Manage", "Rename", "Pause", "Archive"]);
    // Archive is destructive: last, after a separator.
    expect(worldMenu.lastElementChild?.previousElementSibling).toHaveAttribute(
      "role",
      "separator",
    );
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    expect(names(menuOf("Hoodit"))).toEqual([
      "Manage",
      "Rename",
      "Resume",
      "Archive",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
    expect(names(menuOf("Old"))).toEqual(["Manage", "Restore"]);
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

  it("renders a wallet with one address as that address row", async () => {
    const solo = wallet("g-solo", "Solo", {
      addresses: [{ family: "evm", address: SOLO, wallet_id: "w_14" }],
    });
    list.wallets = [trading, solo];
    await renderSection([...rows, agentRow(SOLO, "14", false, "Solo")]);
    const row = parent("g-solo");
    expect(row.querySelectorAll("[data-wallet-row]")).toHaveLength(1);
    expect(
      within(row).queryByRole("button", { name: /^(Show|Hide) / }),
    ).toBeNull();
    expect(within(row).getByText("Solo")).toBeInTheDocument();
    // Its ⋯ is the wallet's own menu; copy stays on the row, the explorer
    // lives in Manage › Receive.
    fireEvent.click(
      within(row).getByRole("button", { name: /^Actions for Solo / }),
    );
    expect(names(screen.getByRole("menu"))).toEqual([
      "Manage",
      "Rename",
      "Pause",
      "Archive",
    ]);
  });

  it("pauses one wallet; Resume all shows only while everything is paused", async () => {
    await renderSection();
    const pause = within(menuOf("World")).getByText("Pause");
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
    expect(
      screen.getByText("Hosted by Aomi · all paused, nothing signs"),
    ).toBeInTheDocument();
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
    fireEvent.click(within(menuOf("World")).getByText("Rename"));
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
    const archive = within(menuOf("Trading")).getByText("Archive");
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

  it("counts a wallet's connections and live policies between its ask modes and its actions, with the way to each tab, and hides them once archived", async () => {
    const rule = (id: string, extra: object = {}) => ({
      id,
      asset: "solana:mainnet-beta/native",
      amount: "500000000",
      to: { kind: "protocol", id },
      active_from: 1_760_000_000,
      symbol: "SOL",
      decimals: 9,
      ...extra,
    });
    respond = (_method, path) =>
      path.endsWith("/policy")
        ? Response.json(
            walletPolicies({
              rules: {
                mode: "whitelist",
                rules: [
                  rule("jupiter"),
                  rule("kamino"),
                  // Ended: listed in Policies, not counted here.
                  rule("orca", { active_until: 1_760_000_100 }),
                ],
                linked_only: true,
              },
            }),
          )
        : undefined;
    const opened: string[] = [];
    const listen = (event: Event) =>
      opened.push((event as CustomEvent<string>).detail);
    window.addEventListener("aomi:open-settings", listen);
    try {
      await renderSection();
      const sheet = await manage("Trading");
      const summary = await within(sheet).findByRole("region", {
        name: "Connections and policies",
      });
      // The portal is not a connection to manage: one is left.
      expect(summary).toHaveTextContent("Connections1");
      await waitFor(() => expect(summary).toHaveTextContent("Policies2"));
      // The policies themselves are managed in Settings › Policies.
      expect(
        within(sheet).queryByRole("switch", { name: /linked wallet/ }),
      ).toBeNull();
      expect(sheet).not.toHaveTextContent("Policy change authority");
      const after = (node: Element) =>
        Boolean(
          summary.compareDocumentPosition(node) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
      expect(
        within(sheet).getByRole("button", { name: /Manage in Connections/ }),
      ).toBe(
        within(summary).getByRole("button", { name: /Manage in Connections/ }),
      );
      expect(after(within(sheet).getByText("Who can use it"))).toBe(false);
      expect(after(within(sheet).getByRole("button", { name: "Send" }))).toBe(
        true,
      );
      expect(
        calls.some(
          (call) => call.path === "/v1/account/agent-wallets/g-trading/policy",
        ),
      ).toBe(true);
      fireEvent.click(
        within(summary).getByRole("button", { name: /Manage in Policies/ }),
      );
      expect(opened).toEqual(["policies"]);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(
        within(
          within(await manage("Trading")).getByRole("region", {
            name: "Connections and policies",
          }),
        ).getByRole("button", { name: /Manage in Connections/ }),
      );
      expect(opened).toEqual(["policies", "connections"]);

      fireEvent.click(screen.getByRole("button", { name: /Archived/ }));
      const archived = await manage("Old");
      expect(
        within(archived).queryByRole("region", {
          name: "Connections and policies",
        }),
      ).toBeNull();
      expect(calls.some((call) => call.path.includes("g-old/policy"))).toBe(
        false,
      );
    } finally {
      window.removeEventListener("aomi:open-settings", listen);
    }
  });

  it("files Instant as a policy change when the wallet's admin must sign it, and says where to review it", async () => {
    const pending = {
      id: "ch-9",
      agent_wallet_id: "g-trading",
      wallet_name: "Trading",
      lines: [{ text: "Claude Code: signs without asking", loosens: true }],
      state: "awaiting_admin",
      proposed_by: "portal",
      expires_at: Math.floor(Date.now() / 1000) + 86_000,
      signer: { kind: "wallet", family: "evm", address: EVM },
      sign_message: "Aomi rule change ch-9",
    };
    respond = (method, path) => {
      if (path.endsWith("/policy"))
        return method === "POST"
          ? Response.json({
              status: "waiting",
              rules: walletPolicies({ pending }),
            })
          : Response.json(walletPolicies());
      if (method === "PUT" && path.endsWith("/wallets"))
        return Response.json(
          { error: "rules_signature_required" },
          { status: 403 },
        );
      return undefined;
    };
    const opened: string[] = [];
    const listen = (event: Event) =>
      opened.push((event as CustomEvent<string>).detail);
    window.addEventListener("aomi:open-settings", listen);
    await renderSection();
    const sheet = await manage("Trading");
    await within(sheet).findByRole("region", {
      name: "Connections and policies",
    });
    expect(sheet).not.toHaveTextContent("A policy change is waiting");
    fireEvent.click(
      within(sheet).getByRole("combobox", { name: "Trading: Ask on Aomi" }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Instant/ }));
    await act(async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Turn on" })),
    );
    // The change is decided in Settings › Policies; the sheet says so.
    const notice = await within(sheet).findByRole("status");
    expect(notice).toHaveTextContent(
      "A policy change is waiting for approval.",
    );
    expect(writes().slice(-2)).toEqual([
      {
        method: "PUT",
        path: "/v1/account/connections/oauth%3Ac1/wallets",
        body: { wallets: [{ id: "g-trading", ask_mode: "instant" }] },
      },
      {
        method: "POST",
        path: "/v1/account/agent-wallets/g-trading/policy",
        body: { instant: ["oauth:c1"] },
      },
    ]);
    expect(screen.queryByText("Couldn’t save that. Try again.")).toBeNull();
    fireEvent.click(
      within(notice).getByRole("button", { name: "Review in Policies" }),
    );
    expect(opened).toEqual(["policies"]);
    window.removeEventListener("aomi:open-settings", listen);
  });

  it("manages a wallet: who can use it, actions, and Receive with QR, the address and its networks", async () => {
    await renderSection();
    const sheet = await manage("Trading");
    // Who can use it, each with its ask mode on this wallet; the portal is not
    // listed.
    expect(within(sheet).getByText("Who can use it")).toBeInTheDocument();
    expect(await within(sheet).findByText("Claude Code")).toBeInTheDocument();
    const askMode = within(sheet).getByRole("combobox", {
      name: "Trading: Ask on Aomi",
    });
    expect(within(sheet).queryByText("Aomi")).toBeNull();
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
    // Send, Rename and a Pause switch, then Archive alone at the bottom; no
    // Limits while the deployment has Swig off.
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
      within(receive).getByRole("img", { name: `QR code for ${EVM}` }),
    ).toBeInTheDocument();
    expect(receive).toHaveTextContent(EVM);
    expect(
      within(receive).getByRole("link", { name: "View on explorer" }),
    ).toHaveAttribute("href", expect.stringContaining(EVM));
    for (const network of ["Ethereum", "Base", "Robinhood Chain", "Arc"])
      expect(within(receive).getByText(network)).toBeInTheDocument();
    expect(within(receive).queryByText("Sepolia")).toBeNull();
    fireEvent.click(within(receive).getByRole("radio", { name: "SVM" }));
    expect(receive).toHaveTextContent(SVM);
    expect(within(receive).queryByText("Base")).toBeNull();
  });

  it("receives at the operating address, and leaves putting policies on chain to Settings › Policies", async () => {
    const SWIG = "Swig111111111111111111111111111111111Vault";
    list.wallets = [
      {
        ...trading,
        addresses: [
          { family: "evm", address: EVM, wallet_id: "w_12" },
          {
            family: "svm",
            address: SVM,
            wallet_id: "w_13",
            operating_address: SWIG,
          },
        ],
      },
      world,
    ];
    respond = (_method, path) =>
      path.endsWith("/policy")
        ? Response.json(
            walletPolicies({
              enforcement: [
                {
                  rule: "solana:mainnet-beta/native@any",
                  provider: "swig",
                  name: "Swig",
                  network: "solana:mainnet-beta",
                  state: "off",
                  ready: true,
                  left: null,
                  expires_at: null,
                  account: null,
                  deployment_tx: null,
                  note: null,
                  signer: { family: "svm", address: null },
                },
              ],
            }),
          )
        : undefined;
    await renderSection();
    const sheet = await manage("Trading");
    // The policy holds the Solana funds, so deposits go there, not the key.
    expect(sheet).toHaveTextContent(shortAddress(SWIG));
    expect(sheet).not.toHaveTextContent(shortAddress(SVM));
    // The sheet has no Limits step and no on-chain control of its own.
    await within(sheet).findByRole("region", {
      name: "Connections and policies",
    });
    expect(
      within(sheet).queryByRole("button", {
        name: /^(\+|Update|Remove from) Swig/,
      }),
    ).toBeNull();
    expect(
      within(sheet).queryByRole("button", { name: "Sign to deploy" }),
    ).toBeNull();
    expect(within(sheet).queryByRole("button", { name: /^Limits/ })).toBeNull();
    expect(calls.some((call) => call.path.includes("/policies/"))).toBe(false);
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /Receive/,
      }),
    );
    const receive = await screen.findByRole("dialog");
    fireEvent.click(within(receive).getByRole("radio", { name: "SVM" }));
    expect(receive).toHaveTextContent(SWIG);
    expect(
      within(receive).getByRole("img", { name: `QR code for ${SWIG}` }),
    ).toBeInTheDocument();
    await act(async () => seedAccountOverview(null));
  });

  it("shows no family tabs on Receive for a one-address wallet, and Restore alone when archived", async () => {
    const solo = wallet("g-solo", "Solo", {
      addresses: [{ family: "evm", address: SOLO, wallet_id: "w_14" }],
    });
    list.wallets = [trading, solo, old];
    await renderSection([...rows, agentRow(SOLO, "14", false, "Solo")]);
    fireEvent.click(
      within(menuOf(`Solo ${shortAddress(SOLO)}`)).getByText("Manage"),
    );
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: /Receive/ }));
    const receive = await screen.findByRole("dialog");
    expect(receive).toHaveTextContent(SOLO);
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
          ? Response.json({ ref: "c_1" })
          : undefined;
    await act(async () => {
      render(<AgentWalletsSection rows={[...rows, own]} pending={null} />, {
        wrapper: AccountOverviewFixture,
      });
    });
    await screen.findByRole("button", { name: "Actions for Trading" });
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
    expect(sheet).toHaveTextContent("Max keeps enough of the native token");
    fireEvent.click(within(sheet).getByRole("button", { name: "Next" }));
    expect(
      within(sheet).getByRole("radio", { name: /MetaMask/ }),
    ).toHaveAttribute("aria-checked", "true");
    expect(sheet).toHaveTextContent("2 transfers on Base");
    commit.second = "submitted";
    await act(async () =>
      fireEvent.click(within(sheet).getByRole("button", { name: "Send" })),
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
    // The USDC transfer confirmed, the ETH one is still on its way.
    expect(
      await screen.findByRole("heading", { name: "Sending…" }),
    ).toBeInTheDocument();
    act(() => {
      commit.second = "confirmed";
      commit.listeners.forEach((listener) => listener());
    });
    expect(await screen.findByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("View transfer 2 on explorer")).toBeInTheDocument();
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
      fireEvent.click(within(sheet).getByRole("button", { name: "Send" })),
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
        "The send is waiting for your approval. Try again to approve it.",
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
    expect(await screen.findByText("Sent")).toBeInTheDocument();
  });
});
