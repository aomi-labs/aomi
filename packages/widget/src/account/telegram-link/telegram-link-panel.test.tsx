import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AomiClient } from "@aomi-labs/client";
import { TelegramLinkPanel } from "./telegram-link-panel";

const code = "Ab0_-".repeat(8) + "xyz";

const preview = {
  provider: "telegram",
  identity: {
    username: "arixon",
    atomic_wallet_choices: true,
    enable_alerts: false,
    wallets: [],
    bots: [{ bot_id: "7712345678", label: "@HooditBot" }],
    linked_from: { bot_id: "7712345678", label: "@HooditBot" },
  },
  account: { label: "arixon.ethereum@gmail.com" },
  survivor: "this_account",
  moves: {
    agent_wallets: [
      {
        id: "w_31",
        family: "evm",
        address: "0x7a3f…c41e",
        label: "Agent wallet",
      },
    ],
    chats_in_bots: 3,
    scheduled_jobs: 1,
    pending_trades: { cancel: 1, wait: 0 },
  },
  expires_at: 1_760_401_000,
};

const linked = {
  linked: true,
  provider: "telegram",
  identity: {
    username: "arixon",
    atomic_wallet_choices: true,
    enable_alerts: false,
  },
  wallets: [
    { id: "w_12", address: "0x91c0…" },
    { id: "w_31", address: "0x7a3f…" },
  ],
  cancelled: 1,
  moved: { chats: 3, wallets: 2 },
};

const agentWallet = {
  id: "g-trading",
  name: "Trading",
  paused: false,
  archived_at: null,
  agent: null,
  last_used_at: null,
  created_at: 1,
  addresses: [
    {
      family: "evm",
      address: "0xae86000000000000000000000000000000009738",
      wallet_id: "w_12",
    },
  ],
  connections: [],
};

type Route = () => Response | Promise<Response>;

/** The bot's wallet view reads the account's wallets; none by default. */
const walletRoutes: Record<string, Route> = {
  "agent-wallets": () => Response.json({ pause_all: false, wallets: [] }),
  wallets: () => Response.json({ wallets: [] }),
};

/** The link flow's own requests, without the wallet view's. */
const linkCalls = (calls: { path: string; body: unknown }[]) =>
  calls.filter((call) => call.path.startsWith("/v1/account/link/"));

function backend(routes: Record<string, Route | Route[]>) {
  routes = { ...walletRoutes, ...routes };
  const calls: { path: string; body: unknown }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const route = routes[url.pathname.split("/").pop()!];
    const handler = Array.isArray(route) ? route.shift() : route;
    return handler
      ? handler()
      : Response.json({ error: "unexpected" }, { status: 500 });
  }) as typeof globalThis.fetch;
  const client = new AomiClient({
    baseUrl: "https://portal.test",
    guest: false,
    fetch,
  });
  return { client, calls };
}

const onClose = vi.fn();
const refuse = (status: number, body: Record<string, unknown>) => () =>
  Response.json(body, { status });

async function renderPanel(
  routes: Record<string, Route | Route[]>,
  panelCode: string | null = code,
) {
  const { client, calls } = backend(routes);
  await act(async () => {
    render(
      <TelegramLinkPanel client={client} code={panelCode} onClose={onClose} />,
    );
  });
  return calls;
}

/** Click once the button is live: Link waits for the bot's wallet view. */
const click = async (name: string) => {
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name })));
};

afterEach(() => vi.useRealTimers());

describe("TelegramLinkPanel", () => {
  it("asks to link with the account and what linking changes", async () => {
    const calls = await renderPanel({ preview: () => Response.json(preview) });
    expect(linkCalls(calls)).toEqual([
      { path: "/v1/account/link/telegram/preview", body: { code } },
    ]);
    // The bot's wallet view reads every wallet of the account.
    expect(calls.map((call) => call.path)).toEqual(
      expect.arrayContaining([
        "/v1/account/agent-wallets",
        "/v1/account/wallets",
      ]),
    );
    expect(
      screen.getByRole("heading", { name: "Connect Telegram @arixon?" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Aomi bots will use this account and its agent wallet."),
    ).toBeTruthy();
    expect(screen.getByText("arixon.ethereum@gmail.com")).toBeTruthy();
    for (const line of [
      "The Telegram agent wallet joins this account",
      "Chats stay in the bot; 1 scheduled task moves here",
      "1 trade waiting for approval will be cancelled. Nothing was signed.",
    ])
      expect(screen.getByText(line)).toBeTruthy();
    expect(screen.getByText("Only continue if @arixon is you.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
  });

  const withWallet = {
    ...preview,
    identity: {
      ...preview.identity,
      wallets: [{ id: agentWallet.id, ask_mode: "ask_aomi" }],
    },
  };
  const alertsPreview = {
    ...preview,
    identity: {
      ...preview.identity,
      enable_alerts: true,
      wallets: [{ id: agentWallet.id, ask_mode: "ask_client" }],
    },
  };
  const alertsRoutes = {
    preview: () => Response.json(alertsPreview),
    confirm: () =>
      Response.json({
        ...linked,
        identity: { ...linked.identity, enable_alerts: true },
      }),
    "agent-wallets": () =>
      Response.json({ pause_all: false, wallets: [agentWallet] }),
  };

  it.each([
    { atomic_wallet_choices: undefined },
    { enable_alerts: undefined },
    { enable_alerts: "true" },
    { wallets: null },
  ])("blocks incomplete previews %j", async (invalid) => {
    const calls = await renderPanel({
      preview: () =>
        Response.json({
          ...preview,
          identity: { ...preview.identity, ...invalid },
        }),
    });
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(linkCalls(calls)).toHaveLength(1);
  });

  it("leaves no approval override when alerts turn off", async () => {
    const { client, calls } = backend({
      ...alertsRoutes,
      alerts: () =>
        Response.json({ available: true, connected: true, level: "off" }),
    });
    render(<TelegramLinkPanel client={client} code={code} onClose={onClose} />);
    expect(
      await screen.findByRole("button", { name: "Trading: Ask in Telegram" }),
    ).toBeTruthy();
    await click("Connect");
    expect(screen.getByText("Telegram alerts are on.")).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({
      link_code: code,
      enable_alerts: true,
      wallet_choices: [],
    });
    await client.account.alerts.setLevel("off");
    expect(calls.at(-1)?.body).toEqual({ level: "off" });
    expect(calls.some(({ path }) => path.includes("/connections"))).toBe(false);
  });

  it("previews activation on an existing connection and never replays a concurrently revoked Instant", async () => {
    const key = "telegram:7712345678";
    const calls = await renderPanel({
      ...alertsRoutes,
      preview: () =>
        Response.json({
          ...alertsPreview,
          identity: {
            ...alertsPreview.identity,
            wallets: [
              ...alertsPreview.identity.wallets,
              { id: "other", ask_mode: "instant" },
              { id: "saved", ask_mode: "ask_aomi" },
            ],
          },
        }),
      "agent-wallets": () =>
        Response.json({
          pause_all: false,
          wallets: [
            { ...agentWallet, connections: [{ key, ask_mode: "ask_aomi" }] },
            {
              ...agentWallet,
              id: "other",
              name: "Other",
              connections: [{ key, ask_mode: "instant" }],
            },
            {
              ...agentWallet,
              id: "saved",
              name: "Savings",
              connections: [{ key, ask_mode: "ask_aomi" }],
            },
          ],
        }),
    });
    expect(
      await screen.findByRole("button", { name: "Other: Instant" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Savings: Ask" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Trading: Ask in Telegram" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /You approve each action in Aomi/ }),
    );
    await click("Connect");
    expect(calls.at(-1)?.body).toEqual({
      link_code: code,
      enable_alerts: true,
      wallet_choices: [{ id: "g-trading", ask_mode: "ask_aomi" }],
    });
    expect(calls.some(({ path }) => path.includes("/connections"))).toBe(false);
  });

  it.each([
    ["network failure", () => Promise.reject(new Error("lost reply"))],
    [
      "legacy response",
      () => Response.json({ ...linked, identity: { username: "arixon" } }),
    ],
  ] as const)(
    "requires review after %s without a second write",
    async (_, confirm) => {
      const calls = await renderPanel({ ...alertsRoutes, confirm });
      fireEvent.click(
        await screen.findByRole("button", { name: "Trading: Ask in Telegram" }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: /You approve each action in Aomi/ }),
      );
      await click("Connect");
      expect(calls.at(-1)?.body).toMatchObject({
        wallet_choices: [{ id: "g-trading", ask_mode: "ask_aomi" }],
      });
      expect(screen.queryByText("Connected")).toBeNull();
      await click("Try again");
      expect(linkCalls(calls).map(({ path }) => path.split("/").pop())).toEqual(
        ["preview", "confirm", "preview"],
      );
      expect(calls.some(({ path }) => path.includes("/connections"))).toBe(
        false,
      );
    },
  );

  it("reviews a fresh preview and discards stale choices when alerts switch off", async () => {
    const calls = await renderPanel({
      ...alertsRoutes,
      preview: [alertsRoutes.preview, () => Response.json(withWallet)],
      confirm: [
        refuse(409, { error: "link_choices_changed" }),
        () => Response.json(linked),
      ],
    });
    await click("Trading: Ask in Telegram");
    fireEvent.click(
      screen.getByRole("button", { name: /You approve each action in Aomi/ }),
    );
    await click("Connect");
    expect(
      screen.getByText("Review the latest wallet settings before connecting."),
    ).toBeTruthy();
    expect(screen.queryByText("Connected")).toBeNull();
    await click("Try again");
    expect(
      await screen.findByRole("button", { name: "Trading: Ask" }),
    ).toBeTruthy();
    expect(linkCalls(calls).map(({ path }) => path.split("/").pop())).toEqual([
      "preview",
      "confirm",
      "preview",
    ]);
    await click("Connect");
    expect(
      linkCalls(calls)
        .filter(({ path }) => path.endsWith("/confirm"))
        .map(({ body }) => body),
    ).toEqual([
      {
        link_code: code,
        enable_alerts: true,
        wallet_choices: [{ id: "g-trading", ask_mode: "ask_aomi" }],
      },
      { link_code: code, enable_alerts: false, wallet_choices: [] },
    ]);
    expect(calls.some(({ path }) => path.includes("/connections"))).toBe(false);
    expect(screen.getByText("Connected")).toBeTruthy();
  });

  it("blocks confirmation if the active wallet list changed", async () => {
    await renderPanel({
      ...alertsRoutes,
      preview: () => Response.json(preview),
    });
    expect(await screen.findByText(/Wallets changed/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
  });

  it("leaves out lines that change nothing", async () => {
    await renderPanel({
      preview: () =>
        Response.json({
          ...preview,
          moves: {
            agent_wallets: [],
            chats_in_bots: 0,
            scheduled_jobs: 0,
            pending_trades: { cancel: 0, wait: 0 },
          },
        }),
    });
    expect(screen.getByText("Chats stay in the bot")).toBeTruthy();
    expect(screen.queryByText(/agent wallet joins/)).toBeNull();
    expect(screen.queryByText(/will be cancelled/)).toBeNull();
  });

  it("keeps an ordinary bot on Ask and allows explicit bot approval but no new Instant", async () => {
    const calls = await renderPanel({
      ...alertsRoutes,
      preview: () => Response.json(withWallet),
      confirm: () => Response.json(linked),
      alerts: () =>
        Response.json({ available: true, bot_username: "hooditbot" }),
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Trading: Ask" }),
    );
    expect(screen.queryByRole("button", { name: /^Instant/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Ask in @HooditBot/ }));
    await click("Connect");
    expect(calls.at(-1)).toEqual({
      path: "/v1/account/link/telegram/confirm",
      body: {
        link_code: code,
        enable_alerts: false,
        wallet_choices: [{ id: "g-trading", ask_mode: "ask_client" }],
      },
    });
    expect(screen.getByRole("heading", { name: "Connected" })).toBeTruthy();
    expect(screen.getByText("@HooditBot now uses this account.")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Back to @HooditBot" })
        .getAttribute("href"),
    ).toBe("https://t.me/HooditBot");
  });

  it("says it is finishing trades when linking takes a while", async () => {
    let finish: (response: Response) => void = () => undefined;
    await renderPanel({
      preview: () => Response.json(preview),
      confirm: () => new Promise<Response>((resolve) => (finish = resolve)),
    });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    vi.useFakeTimers();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Connect" })),
    );
    expect(
      (screen.getByRole("button", { name: "Connecting…" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await act(async () => vi.advanceTimersByTime(3_000));
    expect(screen.getByText("Finishing trades in progress…")).toBeTruthy();
    vi.useRealTimers();
    await act(async () => finish(Response.json(linked)));
    expect(
      await screen.findByRole("heading", { name: "Connected" }),
    ).toBeTruthy();
  });

  it("cancels the code and says nothing was linked", async () => {
    const calls = await renderPanel({
      preview: () => Response.json(preview),
      cancel: () => Response.json({ cancelled: true }),
    });
    await click("Cancel");
    expect(calls.at(-1)).toEqual({
      path: "/v1/account/link/telegram/cancel",
      body: { code },
    });
    expect(screen.getByRole("heading", { name: "Not connected" })).toBeTruthy();
  });

  it.each([
    [
      410,
      { error: "link_code_expired" },
      "This link expired. Send /link in the bot again.",
    ],
    [
      410,
      { error: "link_code_used" },
      "This link was already used or isn't valid.",
    ],
    [
      410,
      { error: "link_code_invalid" },
      "This link was already used or isn't valid.",
    ],
    [
      409,
      { error: "identity_already_linked" },
      "This Telegram is already connected.",
    ],
    [
      409,
      { error: "identity_already_linked", same_account: true },
      "This Telegram is already connected to this account.",
    ],
    [
      409,
      { error: "account_has_other_identity" },
      "This account already has a different Telegram connected.",
    ],
    [409, { error: "link_in_progress" }, "Already connecting."],
    [409, { error: "account_merge_in_progress" }, "Already connecting."],
  ] as const)("explains a %i %j from preview", async (status, body, copy) => {
    await renderPanel({ preview: refuse(status, body) });
    expect(screen.getByRole("heading", { name: copy })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("explains a busy link with the trades in flight, and tries again", async () => {
    const calls = await renderPanel({
      preview: () => Response.json(preview),
      confirm: [
        refuse(409, {
          error: "account_link_busy",
          in_flight: [
            {
              id: "c-1",
              state: "submitted",
              chain: "8453",
              transaction_url: null,
            },
          ],
        }),
        () => Response.json(linked),
      ],
    });
    await click("Connect");
    expect(
      screen.getByRole("heading", {
        name: "A trade from your Telegram account is still being sent. Try again in a minute.",
      }),
    ).toBeTruthy();
    expect(screen.getByText("1 trade still being sent.")).toBeTruthy();
    await click("Try again");
    await click("Connect");
    expect(linkCalls(calls).map((call) => call.path.split("/").pop())).toEqual([
      "preview",
      "confirm",
      "preview",
      "confirm",
    ]);
    expect(screen.getByRole("heading", { name: "Connected" })).toBeTruthy();
  });

  it("reloads the preview after a failure to reach Aomi", async () => {
    const calls = await renderPanel({
      preview: [
        () => Promise.reject(new TypeError("network down")),
        () => Response.json(preview),
      ],
    });
    expect(screen.getByText("Couldn’t reach Aomi. Try again.")).toBeTruthy();
    await click("Try again");
    expect(linkCalls(calls)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
  });

  it("shows a malformed code as invalid without asking the server", async () => {
    const calls = await renderPanel({}, null);
    expect(calls).toEqual([]);
    expect(
      screen.getByText("This link was already used or isn't valid."),
    ).toBeTruthy();
  });
});
