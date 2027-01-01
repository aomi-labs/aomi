import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AomiRules, AomiRulesDraft } from "@aomi-labs/client";
import { ScheduledContext } from "@/scheduled/frame";
import { RulesPage } from "./rules-page";
import {
  CATALOG,
  changeOf,
  entry,
  FRIEND,
  limit,
  rulesOf,
} from "./test-fixtures";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/frame/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/frame/navigation")>()),
  useFrameNavigation: () => ({ page: { name: "rules" }, navigate }),
}));
vi.mock("@/wallet/context", () => ({
  useAomiWalletKit: () => ({ wallets: [], supportedChains: [] }),
}));
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker: vi.fn() }),
}));

const wallet = (
  id: string,
  name: string,
  archived_at: number | null = null,
) => ({
  id,
  name,
  archived_at,
  addresses: [
    {
      family: "evm",
      address: "0x1111111111111111111111111111111111111111",
      wallet_id: id,
    },
  ],
  connections: portal,
});

/** The ask mode of Aomi itself; a wallet without one has the default, Ask. */
let portal: { key: string; label: string; ask_mode: string }[];

let held: AomiRules;
let writes: AomiRulesDraft[];
let notes: string[];
let changes: ReturnType<typeof changeOf>[];
let respond: (method: string, path: string) => Response | undefined;
beforeEach(() => {
  portal = [];
  held = rulesOf(
    {
      everywhere: [limit("all", { amount: "200" })],
      apps: [entry("aave", { limits: [limit("aave-usdc")] })],
    },
    { all: "85", "aave-usdc": "40" },
  );
  writes = [];
  notes = [];
  changes = [];
  respond = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input), "https://portal.test");
      const method = init?.method ?? "GET";
      const given = respond(method, pathname);
      if (given) return given;
      if (pathname.endsWith("/rules/catalog")) return Response.json(CATALOG);
      if (pathname.endsWith("/rules/changes"))
        return Response.json({ changes, next: null });
      if (pathname.endsWith("/rules/preview"))
        return Response.json({ direction: "both", lines: [], notes, sign: [] });
      if (pathname.endsWith("/rules")) {
        if (method === "GET") return Response.json(held);
        writes.push(JSON.parse(String(init?.body)));
        return Response.json({ status: "applied", rules: held, sign: [] });
      }
      if (pathname.endsWith("wallets"))
        return Response.json({
          wallets: [
            wallet("w-1", "Trading"),
            wallet("w-2", "Second"),
            wallet("w-old", "Old", 1),
          ],
        });
      return new Response(null, { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  navigate.mockReset();
});

const page = (props: { wallet?: string } = {}, viewer: string | null = "u1") =>
  render(
    <ScheduledContext.Provider value={{ viewer, restoring: false } as never}>
      <RulesPage {...props} />
    </ScheduledContext.Provider>,
  );
const section = (name: string) => screen.findByRole("region", { name });
const type = (value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), {
    target: { value },
  });
const save = () => {
  const button = screen.getByRole("button", { name: "Save" });
  expect(button).toBeEnabled();
  fireEvent.click(button);
};

describe("the Rules page", () => {
  it("says for every place what runs, its limit and what is used", async () => {
    page();
    expect(await section("Everywhere")).toHaveTextContent(/85.*200/);
    const apps = within(await section("Apps")).getAllByRole("button", {
      name: /apps|Aave/,
    });
    // The other apps always come first.
    expect(apps[0]).toHaveTextContent("Other supported apps");
    expect(apps[1]).toHaveTextContent("Aave");
    expect(apps[1]).toHaveTextContent("Runs without asking");
    expect(apps[1]).toHaveTextContent("Spend 100 USDC a week");
    const addresses = await section("Addresses");
    expect(addresses).toHaveTextContent("New addresses");
    expect(addresses).toHaveTextContent("Asks you first");
  });

  it("never shows rules that could not be read as no rules", async () => {
    let fail = true;
    respond = (_method, path) =>
      fail && path.endsWith("/rules")
        ? Response.json({ error: "unavailable" }, { status: 503 })
        : undefined;
    page();
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("No limit")).toBeNull();
    expect(screen.queryByText("Everywhere")).toBeNull();
    fail = false;
    fireEvent.click(again);
    expect(await section("Everywhere")).toBeVisible();
  });

  it("reads first and edits on the second click", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    expect(await screen.findByDisplayValue("100")).toBeVisible();
    type("150");
    save();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      revision: 7,
      rules: {
        everywhere: [{ id: "all", amount: "200" }],
        apps: [{ who: "aave", limits: [{ id: "aave-usdc", amount: "150" }] }],
      },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks every time and keeps the limits", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(
      await screen.findByRole("switch", { name: "Ask me every time" }),
    );
    save();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.rules.apps[0]).toMatchObject({
      access: "ask",
      limits: [{ id: "aave-usdc" }],
    });
  });

  it("starts a wallet without rules with one question", async () => {
    held = rulesOf();
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Set a limit" }));
    await screen.findByRole("textbox", { name: "Amount" });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    type("200");
    save();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.rules.everywhere).toEqual([
      { action: "spend", token: "usdc", amount: "200", per: "week" },
    ]);
  });

  it("offers to keep asking when a removed app would run without a limit", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(
      await screen.findByText("Aave would still run, now without a limit."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Ask me every time" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.rules.apps).toMatchObject([
      { who: "aave", access: "ask", limits: [{ id: "aave-usdc" }] },
    ]);
  });

  it("removes an app with its limits", async () => {
    held.rules.other_apps = "ask";
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await screen.findByText("Remove Aave?");
    expect(
      screen.queryByRole("button", { name: "Ask me every time" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(writes[0]?.rules.apps).toEqual([]));
  });

  it("takes an address only with a chain it can be on", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Add address" }));
    const address = await screen.findByLabelText("Address");
    fireEvent.change(address, { target: { value: "0x12" } });
    expect(screen.getByText("That isn’t a valid address.")).toBeVisible();
    fireEvent.change(address, { target: { value: FRIEND } });
    save();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.rules.addresses).toEqual([
      {
        who: FRIEND,
        chains: ["eip155:8453", "eip155:42161"],
        access: "run",
        limits: [],
      },
    ]);
  });

  it("knows an address it already has in any case", async () => {
    held = rulesOf({ addresses: [entry(FRIEND)] });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Add address" }));
    fireEvent.change(await screen.findByLabelText("Address"), {
      target: { value: `0x${FRIEND.slice(2).toUpperCase()}` },
    });
    expect(screen.getByText("That address is already there.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("says what the server notes about an edit before it is saved", async () => {
    notes = ["Aave already used 40 USDC this week."];
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    type("30");
    expect(await screen.findByText(notes[0]!)).toBeVisible();
    expect(writes).toEqual([]);
  });

  it("reads again when the rules moved under a form", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    type("150");
    respond = (method, path) =>
      method === "POST" && path.endsWith("/rules")
        ? Response.json({ error: "rules_changed" }, { status: 409 })
        : undefined;
    held = rulesOf({ everywhere: [limit("all", { amount: "50" })] });
    save();
    expect(
      await screen.findByText("The rules changed. Check them again."),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Aave/ })).toBeNull(),
    );
  });

  it("only reads the rules of an archived wallet", async () => {
    held.wallet = { id: "w-old", name: "Old", standing: "archived" };
    page({ wallet: "w-old" });
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    expect(
      screen.getByText("This wallet is archived. Its rules can’t be changed."),
    ).toBeVisible();
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add / })).toBeNull();
  });

  it("says that a paused wallet runs nothing, and still edits its rules", async () => {
    held.wallet = { ...held.wallet, standing: "paused" };
    page();
    await section("Everywhere");
    expect(
      screen.getByText(
        "This wallet is paused. Nothing runs until you resume it.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Add app" })).toBeEnabled();
  });

  it("says that no rule runs a trade while Aomi asks every time", async () => {
    const asks = /^Aomi asks you before every trade\. Turn on Instant/;
    const opened = vi.fn();
    window.addEventListener("aomi:open-settings", opened);
    page();
    expect(await screen.findByText(asks)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open connections" }));
    expect(opened.mock.calls[0][0].detail).toBe("connections");
    window.removeEventListener("aomi:open-settings", opened);
    cleanup();
    // Another connection's setting says nothing about Aomi's own.
    portal = [
      { key: "cli", label: "Aomi CLI", ask_mode: "ask_client" },
      { key: "portal", label: "Aomi", ask_mode: "instant" },
    ];
    page();
    await section("Everywhere");
    expect(screen.queryByText(asks)).toBeNull();
    cleanup();
    // Paused says more: nothing runs at all.
    portal = [];
    held.wallet = { ...held.wallet, standing: "paused" };
    page();
    await section("Everywhere");
    expect(screen.queryByText(asks)).toBeNull();
  });

  it("lists the changes, and opens the one that waits", async () => {
    changes = [
      changeOf(),
      changeOf({
        id: "ch-0",
        state: "applied",
        by: { kind: "owner", name: "You" },
        lines: [
          {
            text: "Uniswap on Base: added",
            looser: true,
            title: "Uniswap",
            place: "Base",
            from: null,
            to: "Added",
            mark: { app: "uniswap" },
          },
        ],
      }),
      changeOf({
        id: "ch-off",
        state: "applied",
        by: { kind: "owner", name: "You" },
        lines: [
          {
            text: "On-chain protection: Off, Base",
            looser: true,
            title: "On-chain protection",
            place: "Base",
            from: null,
            to: "Off",
            mark: { protection: true },
          },
        ],
      }),
    ];
    held.waiting = changes[0]!;
    respond = (_method, path) =>
      path.endsWith("/rule-changes/ch-1")
        ? Response.json(changes[0])
        : undefined;
    page();
    await section("Everywhere");
    fireEvent.click(screen.getByRole("button", { name: /^Changes/ }));
    expect(
      await screen.findByRole("button", { name: /Uniswap/ }),
    ).toHaveTextContent("Added");
    // Protection itself has a shield, and no other change does.
    const shields = document.querySelectorAll("[data-protection]");
    expect([...shields].map((mark) => mark.closest("button"))).toEqual([
      screen.getByRole("button", { name: /On-chain protection/ }),
    ]);
    const waiting = screen.getByRole("button", { name: /Aave limit/ });
    expect(waiting).toHaveTextContent("Base");
    expect(waiting).toHaveTextContent("100 → 150 USDC a week");
    expect(waiting).toHaveTextContent("Waiting for you");
    fireEvent.click(waiting);
    expect(
      await screen.findByRole("region", { name: "Rule change for Trading" }),
    ).toBeVisible();
  });

  it("asks a signed-out visitor to sign in", () => {
    page({}, null);
    expect(screen.getByText("Your rules are private")).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});
