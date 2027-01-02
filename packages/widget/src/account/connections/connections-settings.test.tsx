import type { AomiAccountConnection } from "@aomi-labs/client";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountOverviewFixture } from "@/test/account-overview-fixture";
import { ApprovalAuthorityContext } from "@/commit/approval-authority";
import { Notifications } from "../notifications";
import { TellsYou } from "./alerts-row";
import { ConnectAppSheet } from "./connect-app-sheet";
import { ConnectionsSettings } from "./connections-settings";

const NOW = Date.parse("2026-10-16T12:00:00Z");
const connections: AomiAccountConnection[] = [
  {
    key: "portal",
    kind: "portal",
    name: "Aomi",
    detail: null,
    telegram: null,
    agent: null,
    ask_only: false,
    wallets: [],
    last_used_at: null,
    connected_at: null,
    removable: false,
  },
  {
    key: "telegram:77",
    kind: "telegram",
    name: "@HooditBot",
    detail: "Telegram @arixon",
    telegram: { user: "@arixon", bot: "@HooditBot" },
    agent: { id: 86, name: "hoodit", label: "Hoodit" },
    ask_only: false,
    wallets: [
      { id: "g-hoodit", name: "Hoodit", ask_mode: "instant", archived: false },
      // Archived: kept on every replace, never counted or shown.
      { id: "g-old", name: "Old", ask_mode: "instant", archived: true },
    ],
    last_used_at: NOW / 1000 - 2 * 3600,
    connected_at: null,
    removable: true,
  },
  {
    // Renamed by the user, open to any agent.
    key: "telegram:78",
    kind: "telegram",
    name: "Markets",
    detail: "Telegram @arixon",
    telegram: { user: "@arixon", bot: "@MarketsBot" },
    agent: null,
    ask_only: false,
    wallets: [
      {
        id: "g-trading",
        name: "Trading",
        ask_mode: "ask_client",
        archived: false,
      },
    ],
    last_used_at: null,
    connected_at: null,
    removable: true,
  },
  {
    key: "oauth:c1",
    kind: "ai",
    name: "Claude",
    detail: null,
    telegram: null,
    agent: null,
    ask_only: true,
    wallets: [
      {
        id: "g-trading",
        name: "Trading",
        ask_mode: "ask_aomi",
        archived: false,
      },
    ],
    last_used_at: NOW / 1000 - 30 * 3600,
    connected_at: 1,
    removable: true,
  },
];

const agentWallet = (
  id: string,
  name: string,
  connections: { key: string; label: string; ask_mode: string }[] = [],
) => ({
  id,
  name,
  paused: false,
  archived_at: null,
  agent: null,
  last_used_at: null,
  created_at: 1,
  addresses: [
    {
      family: "evm",
      address: "0xae86000000000000000000000000000000009738",
      wallet_id: "w_1",
    },
  ],
  connections,
});
// The server judges every connection's ask mode on every wallet: a bot with no
// row is `ask_client`, an Ask-only client `ask_aomi`.
const agentWallets = [
  agentWallet("g-trading", "Trading", [
    { key: "oauth:c1", label: "Claude", ask_mode: "ask_aomi" },
    { key: "portal", label: "Aomi", ask_mode: "ask_client" },
    { key: "telegram:77", label: "Hoodit", ask_mode: "ask_client" },
    { key: "telegram:78", label: "Markets", ask_mode: "ask_client" },
  ]),
  agentWallet("g-hoodit", "Hoodit", [
    { key: "oauth:c1", label: "Claude", ask_mode: "ask_aomi" },
    { key: "portal", label: "Aomi", ask_mode: "ask_client" },
    { key: "telegram:77", label: "Hoodit", ask_mode: "instant" },
    { key: "telegram:78", label: "Markets", ask_mode: "ask_client" },
  ]),
];

const channel = {
  connection_key: "telegram:42",
  bot_username: "aomi_bot",
  label: null,
  official: true,
  reachable: true,
  default_level: "all",
};
const markets = {
  ...channel,
  connection_key: "telegram:78",
  bot_username: "MarketsBot",
  label: "Markets",
  official: false,
  default_level: "off",
};
const subscription = (bot: typeof channel | typeof markets, level: string) => ({
  connection_key: bot.connection_key,
  workflow_id: "w",
  level,
});
let notifications: (patch?: unknown) => Response | Promise<Response>;
let listConnections: () => Response;
let alerts: Record<string, unknown> | undefined;
let calls: { method: string; path: string; body: unknown }[] = [];
beforeEach(() => {
  notifications = () =>
    Response.json({
      channels: [markets],
      subscriptions: [subscription(markets, "approvals")],
    });
  calls = [];
  listConnections = () => Response.json({ connections });
  alerts = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), "https://portal.test").pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({
        method: init?.method ?? "GET",
        path,
        body,
      });
      if (path === "/v1/account/notifications") {
        if (body)
          expect(new Headers(init?.headers).get("X-Aomi-CSRF")).toBe("1");
        return notifications(body);
      }
      if (path === "/v1/account/workflows")
        return Response.json({
          workflows: [
            { id: "report", name: "Report" },
            { id: "w", name: "Watch" },
          ],
          runs: [],
        });
      if (path === "/v1/account/alerts") {
        if (!alerts) return Response.json({}, { status: 404 });
        if (init?.method === "PATCH") alerts = { ...alerts, ...body };
        return Response.json(alerts);
      }
      if (path === "/v1/account/connections") return listConnections();
      return Response.json(
        path === "/v1/account/agent-wallets"
          ? { pause_all: false, wallets: agentWallets }
          : path === "/v1/account/wallets"
            ? { wallets: [] }
            : {},
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function renderTab(onNotifications?: (key: string) => void) {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  await act(async () => {
    render(<ConnectionsSettings active onNotifications={onNotifications} />, {
      wrapper: AccountOverviewFixture,
    });
  });
  await screen.findByText("Claude");
}
const rowOf = (key: string) =>
  document.querySelector(`[data-connection="${key}"]`) as HTMLElement;
const menuOf = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` }));
  return screen.getByRole("menu", { name: `Actions for ${name}` });
};
const writes = () => calls.filter((call) => call.method !== "GET");

describe("Connections tab", () => {
  it.each([
    [
      "ChatGPT",
      "https://staging.aomi.chat",
      "https://mcp-staging.aomi.dev/",
      /refresh outdated tools/,
    ],
    [
      "Claude",
      "https://aomi.chat",
      "https://mcp.aomi.dev/",
      /Customize → Connectors/,
    ],
    [
      "Claude",
      "http://localhost:3000",
      "http://localhost:3000/v1/mcp",
      /Customize → Connectors/,
    ],
  ] as const)("shows %s setup for %s", (host, origin, url, instructions) => {
    vi.stubGlobal("location", { ...window.location, origin });
    render(<ConnectAppSheet onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(host));
    expect(screen.getByText(url)).toBeInTheDocument();
    expect(screen.getByText(instructions)).toBeInTheDocument();
  });

  it("lists each connection quietly: mark, name, Instant ask modes and last use", async () => {
    await renderTab();
    expect(rowOf("portal")).toHaveTextContent(
      "AomiThis website · all agent wallets",
    );
    // No Instant ask mode: no wallet count, just the last use.
    expect(rowOf("oauth:c1")).toHaveTextContent(
      "ClaudeAI client · used 1 day ago",
    );
    expect(rowOf("oauth:c1")).not.toHaveTextContent("wallet");
    expect(within(rowOf("oauth:c1")).queryByText("Instant")).toBeNull();
  });

  it("bands connections by kind and leaves out an empty band", async () => {
    await renderTab();
    const bands = [...document.querySelectorAll("[data-connection-band]")];
    expect(
      bands.map((band) => band.getAttribute("data-connection-band")),
    ).toEqual(["Websites", "Chat bots", "AI assistants"]);
    expect(bands[2]).toHaveTextContent("ChatGPT, Claude and other MCP clients");
    expect(within(bands[2] as HTMLElement).getByText("Claude")).toBeTruthy();
    // Only the card's first band drops its top line (the card border is it).
    expect(bands.map((band) => band.className.includes("border-t-0"))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("groups Telegram bots under one Telegram row, each titled by its agent or your name", async () => {
    await renderTab();
    const telegram = rowOf("telegram");
    expect(telegram).toHaveTextContent(
      "Telegram@arixon · 2 bots · Instant on 1 wallet",
    );
    const toggle = within(telegram).getByRole("button", {
      name: "Hide Telegram bots",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    // The bot is titled by its agent, its @handle below; no Instant pill.
    expect(rowOf("telegram:77")).toHaveTextContent(
      "Hoodit@HooditBot · Instant on 1 wallet · used 2 h ago",
    );
    expect(within(rowOf("telegram:77")).queryByText("Instant")).toBeNull();
    expect(within(rowOf("telegram:77")).getAllByText("Hoodit")).toHaveLength(1);
    // A bot you renamed keeps your name.
    expect(rowOf("telegram:78")).toHaveTextContent("Markets@MarketsBot");
    expect(rowOf("telegram:78")).not.toHaveTextContent("Instant");
    fireEvent.click(toggle);
    expect(rowOf("telegram:77")).toBeNull();
    expect(
      within(telegram).getByRole("button", { name: "Show Telegram bots" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("offers Manage, Rename and Disconnect in the ⋯ menu, never Ask/Instant", async () => {
    await renderTab();
    const names = (menu: HTMLElement) =>
      Array.from(menu.querySelectorAll('[role^="menuitem"]')).map(
        (item) => item.textContent,
      );
    const close = () =>
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: "Escape",
      });
    expect(names(menuOf("Aomi"))).toEqual(["Manage"]);
    close();
    const claude = menuOf("Claude");
    expect(names(claude)).toEqual(["Manage", "Rename", "Disconnect"]);
    // Disconnect is destructive: last, after a separator.
    expect(
      within(claude).getByRole("separator").nextElementSibling,
    ).toHaveTextContent("Disconnect");
    close();
    // A bot is disconnected with Telegram as a whole.
    expect(names(menuOf("@HooditBot"))).toEqual(["Manage", "Rename"]);
    close();
    expect(names(menuOf("Telegram"))).toEqual([
      "Manage",
      "Disconnect Telegram",
    ]);
  });

  it("edits one connection's ask modes in its Manage sheet", async () => {
    await renderTab();
    fireEvent.click(within(menuOf("@HooditBot")).getByText("Manage"));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Hoodit@HooditBot · Telegram bot");
    expect(
      await within(sheet).findByText("Wallets it can use"),
    ).toBeInTheDocument();
    // No Approvals switch: the ask mode is the whole choice.
    expect(within(sheet).queryByRole("switch")).toBeNull();
    expect(
      within(sheet).getByRole("button", { name: "Hoodit: Instant" }),
    ).toBeInTheDocument();
    // A wallet the bot has no row on: the server says Ask in the bot.
    const trading = within(sheet).getByRole("button", {
      name: "Trading: Ask in Telegram",
    });
    fireEvent.click(trading);
    expect(
      screen.getByRole("button", { name: /^Ask in Telegram/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: /^Ask in Aomi/ })),
    );
    expect(writes().at(-1)).toEqual({
      method: "PUT",
      path: "/v1/account/connections/telegram%3A77/wallets",
      body: {
        wallets: [
          { id: "g-hoodit", ask_mode: "instant" },
          { id: "g-old", ask_mode: "instant" },
          { id: "g-trading", ask_mode: "ask_aomi" },
        ],
      },
    });

    // Instant asks first.
    await waitFor(() => expect(trading).not.toBeDisabled());
    fireEvent.click(trading);
    fireEvent.click(screen.getByRole("button", { name: /^Instant/ }));
    const confirm = await screen.findByRole("alertdialog", {
      name: "Sign without asking?",
    });
    await act(async () =>
      fireEvent.click(within(confirm).getByRole("button", { name: "Turn on" })),
    );
    expect(writes().at(-1)).toMatchObject({
      method: "PUT",
      body: {
        wallets: [
          { id: "g-hoodit", ask_mode: "instant" },
          { id: "g-old", ask_mode: "instant" },
          { id: "g-trading", ask_mode: "instant" },
        ],
      },
    });
  });

  it("locks an Ask-only connection at Ask", async () => {
    await renderTab();
    fireEvent.click(within(menuOf("Claude")).getByText("Manage"));
    const sheet = await screen.findByRole("dialog");
    expect(
      await within(sheet).findByText(/Asks before every trade/),
    ).toBeInTheDocument();
    expect(await within(sheet).findAllByText("Ask")).toHaveLength(2);
    expect(within(sheet).queryByRole("button", { name: /: Ask/ })).toBeNull();
  });

  it("renames in a dialog and disconnects an OAuth client after a confirm", async () => {
    await renderTab();
    fireEvent.click(within(menuOf("Claude")).getByText("Rename"));
    const rename = await screen.findByRole("dialog", {
      name: "Rename connection",
    });
    const input = within(rename).getByRole("textbox", { name: "Name" });
    expect(input).toHaveValue("Claude");
    fireEvent.change(input, { target: { value: "  Laptop  " } });
    await act(async () => fireEvent.submit(input));
    expect(writes().at(-1)).toMatchObject({ body: { label: "Laptop" } });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename connection" }),
      ).toBeNull(),
    );

    fireEvent.click(within(menuOf("Claude")).getByText("Disconnect"));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Disconnect Claude?",
    });
    expect(dialog).toHaveTextContent("has to connect again");
    await act(async () =>
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Disconnect" }),
      ),
    );
    expect(writes().at(-1)).toMatchObject({
      method: "DELETE",
      path: "/v1/account/connections/oauth/c1",
    });
  });

  it("offers Rename and Disconnect as rows in the Manage sheet", async () => {
    await renderTab();
    fireEvent.click(within(menuOf("Claude")).getByText("Manage"));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Rename" }));
    expect(
      screen.getByRole("dialog", { name: "Rename connection" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(within(menuOf("Claude")).getByText("Manage"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect",
      }),
    );
    expect(
      await screen.findByRole("alertdialog", { name: "Disconnect Claude?" }),
    ).toBeInTheDocument();
  });

  const openTelegram = async (
    name = "Telegram",
    onNotifications?: (key: string) => void,
  ) => {
    await renderTab(onNotifications);
    fireEvent.click(within(menuOf(name)).getByText("Manage"));
    return within(await screen.findByRole("dialog"));
  };
  const official = {
    available: true,
    bot_username: "aomi_bot",
    connected: true,
    reachable: true,
    level: "all",
  };

  it("opens the matching notification channel from a renamed bot's Manage sheet", async () => {
    const open = vi.fn();
    const sheet = await openTelegram("Markets", open);
    fireEvent.click(
      await sheet.findByRole("button", { name: /Notifications.*1 workflow/ }),
    );
    expect(open).toHaveBeenCalledWith("telegram:78");
    expect(writes()).toEqual([]);
  });

  const unconnected = {
    ...official,
    connection_key: channel.connection_key,
    connected: false,
    wallets: [{ id: "w", name: "Trading", approve_in: "telegram" }],
  };

  it.each(["http://localhost:3001/channels", undefined])(
    "keeps /link with Builder %s",
    async (url) => {
      alerts = url ? unconnected : undefined;
      const bots = connections.filter((row) => row.kind === "telegram");
      render(
        <ConnectAppSheet
          buildChannelsUrl={url}
          bots={bots}
          onClose={vi.fn()}
        />,
        { wrapper: AccountOverviewFixture },
      );
      fireEvent.click(screen.getByText("Telegram"));
      await screen.findByText(/Send \/link/);
      if (url) {
        await screen.findByText("Official");
        screen.getByText(/You approve Trading in Telegram/);
        screen.getByText("Markets");
      }
      expect(
        screen.queryByRole("link", { name: /Builder/ })?.getAttribute("href"),
      ).toBe(url);
      expect(writes()).toEqual([]);
    },
  );

  it("offers the official bot even before a first Telegram connection", async () => {
    listConnections = () =>
      Response.json({
        connections: connections.filter((row) => row.kind !== "telegram"),
      });
    alerts = unconnected;
    await renderTab();
    expect(
      within(rowOf("telegram")).getByRole("link", { name: "Connect" }),
    ).toBeVisible();
    expect(screen.queryByLabelText("Actions for Telegram")).toBeNull();
  });

  it("does not retry an unavailable connections list in a loop", async () => {
    listConnections = () => new Response(null, { status: 503 });
    alerts = { ...official, connection_key: "telegram:99" };
    render(<ConnectionsSettings active />, { wrapper: AccountOverviewFixture });
    await screen.findByText("Couldn’t load your connections.");
    expect(
      calls.filter((c) => c.path === "/v1/account/connections"),
    ).toHaveLength(1);
  });

  it("merges a Telegram edit with choices confirmed in another tab", async () => {
    const sheet = await openTelegram("Markets");
    const trading = await sheet.findByRole("button", {
      name: "Trading: Ask in Telegram",
    });
    const updated = structuredClone(connections);
    const bot = updated.find((c) => c.key === markets.connection_key)!;
    bot.wallets.push({
      id: "g-hoodit",
      name: "Hoodit",
      ask_mode: "ask_aomi",
      archived: false,
    });
    listConnections = () => Response.json({ connections: updated });
    fireEvent.click(trading);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: /^Ask in Aomi/ })),
    );
    expect(writes().at(-1)?.body).toEqual({
      wallets: [
        { id: "g-hoodit", ask_mode: "ask_aomi" },
        { id: "g-trading", ask_mode: "ask_aomi" },
      ],
    });
  });

  it("offers Aomi first without counting it or identifying a bot by handle", async () => {
    alerts = { ...unconnected, bot_username: "HooditBot" };
    const sheet = await openTelegram();
    const group = rowOf("telegram");
    expect(group).toHaveTextContent("2 bots");
    expect(group).toHaveTextContent(/Aomi\s*Official.*Hoodit.*Markets/);
    expect(group).toHaveTextContent("You approve Trading in Telegram.");
    expect(
      within(group).getByRole("link", { name: "Connect" }),
    ).toHaveAttribute("href", "https://t.me/HooditBot?start=alerts");
    expect(sheet.queryByText("Official bot default")).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("keeps alerts on Telegram if a refresh still omits the official bot", async () => {
    alerts = { ...official, connection_key: "telegram:99" };
    const sheet = await openTelegram();
    expect(await sheet.findByRole("button", { name: "Alerts" })).toBeVisible();
    expect(
      calls.filter(({ path }) => path === "/v1/account/connections"),
    ).toHaveLength(2);
    expect(screen.queryByText("Official")).toBeNull();
  });

  async function chooseDefault(
    sheet: ReturnType<typeof within>,
    label: string,
    level: string,
  ) {
    calls = [];
    fireEvent.click(sheet.getByRole("button", { name: "Alerts" }));
    fireEvent.click(await screen.findByText(label));
    await sheet.findByText(label);
    expect(writes()).toEqual([
      { method: "PATCH", path: "/v1/account/alerts", body: { level } },
    ]);
    expect(sheet.queryByText("Can’t reach you")).toBeNull();
  }

  it("saves only the default and refreshes both wallet lists for a bot named Aomi", async () => {
    alerts = { ...official, connection_key: markets.connection_key };
    const renamed = structuredClone(connections);
    renamed.find((c) => c.key === markets.connection_key)!.name = "Aomi";
    listConnections = () => Response.json({ connections: renamed });
    await renderTab();
    fireEvent.click(
      within(rowOf(markets.connection_key)).getByLabelText("Actions for Aomi"),
    );
    fireEvent.click(within(screen.getByRole("menu")).getByText("Manage"));
    const sheet = within(await screen.findByRole("dialog"));
    await sheet.findByRole("button", { name: "Trading: Ask in Telegram" });
    await chooseDefault(sheet, "Off", "off");
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining([
        "/v1/account/connections",
        "/v1/account/agent-wallets",
      ]),
    );
  });

  it("says when the bot can't reach you and opens it again", async () => {
    alerts = { ...official, connection_key: "telegram:77", reachable: false };
    const sheet = await openTelegram("@HooditBot");
    expect(await sheet.findByText("Can’t reach you")).toBeVisible();
    const link = sheet.getByRole("link", { name: "Open Telegram" });
    expect(link).toHaveAttribute("href", "https://t.me/aomi_bot?start=alerts");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  async function startTelegram(link: HTMLElement) {
    vi.useFakeTimers();
    try {
      await act(async () => fireEvent.click(link));
      alerts = { ...alerts, connected: true, level: "all" };
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_100)));
    } finally {
      vi.useRealTimers();
    }
  }

  it("shows what Telegram can approve before connecting, then waits for Start", async () => {
    alerts = {
      ...official,
      connected: false,
      level: "off",
      wallets: [
        { id: "w1", name: "Trading", approve_in: "telegram" },
        { id: "w2", name: "Browser wallet", approve_in: "aomi" },
      ],
    };
    const sheet = await openTelegram();
    const line = "You approve Trading in Telegram and other wallets in Aomi.";
    expect(await sheet.findByText(line)).toBeVisible();
    await startTelegram(sheet.getByText("Connect"));
    expect(await sheet.findByRole("button", { name: "Alerts" })).toBeVisible();
    expect(sheet.queryByText(line)).toBeNull();
    await chooseDefault(sheet, "Approvals only", "approvals");
    await chooseDefault(sheet, "Off", "off");
    await chooseDefault(sheet, "All", "all");
  });

  it.each([
    [
      "invalid username",
      { ...official, connected: false, bot_username: "evil?start=other" },
    ],
    ["no official bot", { ...official, available: false }],
    ["an older server", undefined],
  ])("says nothing of alerts with %s", async (_, state) => {
    alerts = state;
    const sheet = await openTelegram();
    expect(sheet.queryByText("Official bot default")).toBeNull();
  });

  it("never fetches alerts or destinations without approval authority", async () => {
    render(
      <ApprovalAuthorityContext.Provider value={false}>
        <ConnectionsSettings active />
        <Notifications />
        <TellsYou workflowId="w" />
      </ApprovalAuthorityContext.Provider>,
    );
    await screen.findByText("Claude");
    expect(calls.map((c) => c.path)).toEqual(["/v1/account/connections"]);
  });

  const renderReview = () =>
    render(<TellsYou workflowId="w" />, { wrapper: AccountOverviewFixture });
  it.each([
    ["off", true, "In Aomi"],
    ["all", true, "@aomi_bot"],
    ["all", false, "In Aomi"],
  ] as const)(
    "reviews %s with reachability %s",
    async (level, reachable, expected) => {
      alerts = official;
      notifications = () =>
        Response.json({
          channels: [{ ...channel, reachable }],
          subscriptions: [subscription(channel, level)],
        });
      renderReview();
      await screen.findByText(expected);
      expect(calls.some((c) => c.path === "/v1/account/workflows")).toBe(false);
    },
  );

  it("refreshes review destinations after the first Telegram Start", async () => {
    alerts = { ...unconnected, level: "off" };
    notifications = () =>
      Response.json({
        channels: alerts?.connected ? [channel] : [],
        subscriptions: [],
      });
    renderReview();
    expect(
      await screen.findByText("You approve Trading in Telegram."),
    ).toBeVisible();
    await startTelegram(screen.getByText("Add Telegram"));
    expect(await screen.findByText("@aomi_bot")).toBeVisible();
    expect(screen.queryByText("Add Telegram")).toBeNull();
  });

  it("shows the selected private bot when the official default is off", async () => {
    alerts = { ...official, level: "off" };
    renderReview();
    expect(await screen.findByText("@MarketsBot")).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it("does not promise Telegram delivery on a failed preferences read", async () => {
    alerts = official;
    notifications = () => new Response(null, { status: 503 });
    renderReview();
    expect(
      await screen.findByText(/Telegram status unavailable/),
    ).toBeVisible();
  });

  it("keeps a renamed official bot first and refreshes inherited levels after Off", async () => {
    alerts = {
      ...official,
      connection_key: markets.connection_key,
      level: "off",
    };
    notifications = () =>
      Response.json({
        channels: [
          {
            ...channel,
            connection_key: markets.connection_key,
            default_level: alerts?.level,
          },
        ],
        subscriptions: [],
      });
    const sheet = await openTelegram("Markets", vi.fn());
    expect(rowOf("telegram")).toHaveTextContent(/MarketsOfficial.*Hoodit/);
    expect(within(rowOf("telegram")).getAllByText("Markets")).toHaveLength(1);
    expect(sheet.getByRole("button", { name: "Alerts" })).toHaveTextContent(
      "Off",
    );
    expect(await sheet.findByText("Wallets it can use")).toBeVisible();
    expect(writes()).toEqual([]);
    expect(
      await sheet.findByRole("button", { name: /Notifications.*0 workflows/ }),
    ).toBeVisible();
    expect(sheet.getByText(/move wallet approvals/)).toBeVisible();
    await chooseDefault(sheet, "All", "all");
    expect(
      await sheet.findByRole("button", { name: /Notifications.*2 workflows/ }),
    ).toBeVisible();
  });

  it.each([
    ["Telegram", official, false],
    [
      "In Aomi · Add Telegram",
      { ...official, connected: false, level: "off" },
      true,
    ],
    ["In Aomi", { ...official, level: "off" }, false],
    ["In Aomi · Reconnect Telegram", { ...official, reachable: false }, true],
  ])("Review schedule says %s", async (text, state, offered) => {
    alerts = state;
    notifications = () => new Response(null, { status: 404 });
    renderReview();
    expect(
      (await screen.findByText("Tells you")).parentElement,
    ).toHaveTextContent(new RegExp(`^Tells you\\s*${text}$`));
    expect(!!screen.queryByRole("link")).toBe(offered);
  });

  it.each([undefined, official])(
    "disconnects Telegram after a confirm (%j)",
    async (state) => {
      alerts = state;
      await renderTab();
      fireEvent.click(
        within(menuOf("Telegram")).getByText("Disconnect Telegram"),
      );
      const dialog = await screen.findByRole("alertdialog", {
        name: "Disconnect Telegram?",
      });
      if (state)
        expect(dialog).toHaveTextContent(
          "Alerts stop, and every bot stops using this account. Your workflows keep running.",
        );
      await act(async () =>
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Disconnect" }),
        ),
      );
      expect(writes().at(-1)).toMatchObject({
        method: "DELETE",
        path: "/v1/account/connections/telegram",
      });
    },
  );
});

describe("Workflow notifications", () => {
  const open = async (name: string) =>
    fireEvent.click(
      await screen.findByRole("button", { name: "Show " + name }),
    );
  const choice = (bot: string, name: string) =>
    within(
      screen.getByRole("radiogroup", { name: "Watch · @" + bot }),
    ).getByRole("radio", { name });
  const selected = (bot: string, name: string) =>
    expect(choice(bot, name)).toHaveAttribute("aria-checked", "true");

  it("isolates same-name bots across views and ignores an older save response", async () => {
    const first = Promise.withResolvers<void>();
    const subscriptions: unknown[] = [];
    notifications = async (patch) => {
      if (patch) subscriptions.push(patch);
      const snapshot = Response.json({
        channels: [markets, { ...channel, label: markets.label }],
        subscriptions,
      });
      if (patch && subscriptions.length === 1) await first.promise;
      return snapshot;
    };
    render(<Notifications />, { wrapper: AccountOverviewFixture });
    await open("Watch");
    selected("aomi_bot", "All");
    selected("MarketsBot", "Off");
    expect(screen.getAllByRole("radiogroup")[1]).toHaveAccessibleName(
      "Watch · @aomi_bot",
    );
    fireEvent.click(choice("aomi_bot", "Off"));
    fireEvent.click(screen.getByRole("radio", { name: "By channel" }));
    await open("Markets · @MarketsBot");
    fireEvent.click(choice("MarketsBot", "Action needed"));
    await waitFor(() => selected("MarketsBot", "Action needed"));
    await act(async () => first.resolve());
    await open("Markets · @aomi_bot");
    await waitFor(() => expect(choice("aomi_bot", "Off")).toBeEnabled());
    selected("aomi_bot", "Off");
    fireEvent.click(screen.getByRole("radio", { name: "By workflow" }));
    await open("Watch");
    selected("MarketsBot", "Action needed");
    selected("aomi_bot", "Off");
    expect(writes().map((c) => c.body)).toEqual([
      subscription(channel, "off"),
      subscription(markets, "approvals"),
    ]);
  });

  it("allows only Off for a blocked channel and refreshes after conflict", async () => {
    const channels = [{ ...channel, reachable: false }];
    notifications = (patch) => {
      if (!patch) return Response.json({ channels, subscriptions: [] });
      channels.length = 0;
      return Response.json(
        { error: "notification_target_unavailable" },
        { status: 409 },
      );
    };
    render(<Notifications focus={channel.connection_key} />);
    await screen.findByText("Official");
    expect(choice("aomi_bot", "Action needed")).toBeDisabled();
    expect(screen.getByRole("link", { name: /Open Telegram/ })).toHaveAttribute(
      "href",
      "https://t.me/aomi_bot",
    );
    fireEvent.click(choice("aomi_bot", "Off"));
    await screen.findByText(/No Telegram channels/);
    expect(screen.getByText(/workflow or channel changed/)).toBeVisible();
  });

  it("leaves the server choice active and retryable after a failed save", async () => {
    notifications = (patch) =>
      patch
        ? new Response(null, { status: 503 })
        : Response.json({ channels: [markets], subscriptions: [] });
    render(<Notifications />);
    await open("Watch");
    fireEvent.click(choice("MarketsBot", "All"));
    await screen.findByText(/Couldn’t save/);
    await waitFor(() => expect(choice("MarketsBot", "All")).toBeEnabled());
    selected("MarketsBot", "Off");
  });
});
