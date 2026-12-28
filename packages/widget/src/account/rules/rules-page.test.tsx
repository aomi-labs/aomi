import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AomiRule } from "@aomi-labs/client";
import { ScheduledContext } from "@/scheduled/frame";
import { RulesPage } from "./rules-page";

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

const APPS: AomiRule = { id: "apps", place: { kind: "any_app" } };
const AAVE: AomiRule = {
  id: "aave",
  action: "spend",
  token: "usdc",
  symbol: "USDC",
  limit: { amount: "5", per: "day" },
  place: { kind: "app", id: "aave" },
};
const wallet = (id: string, name: string) => ({
  id,
  name,
  archived_at: null,
  addresses: [
    {
      family: "evm",
      address: "0x1111111111111111111111111111111111111111",
      wallet_id: id,
    },
  ],
  connections: [],
});
const rulesOf = (id: string, rules: AomiRule[]) => ({
  agent_wallet_id: id,
  wallet_name: id,
  revision: 7,
  rules: rules.map((rule) => ({
    rule,
    label: "label",
    sentence: "sentence",
    used: "4",
    held: "0",
  })),
  stopped_until: null,
  pending: null,
});

let held: Record<string, AomiRule[]>;
let writes: { path: string; body: { rules: AomiRule[]; revision: number } }[];
beforeEach(() => {
  held = { test: [APPS, AAVE], fresh: [APPS] };
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input), "https://portal.test");
      const id = /agent-wallets\/([^/]+)\/rules$/.exec(pathname)?.[1];
      if (id && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        writes.push({ path: pathname, body });
        held[id] = body.rules;
        return Response.json({
          status: "applied",
          rules: rulesOf(id, held[id]!),
        });
      }
      if (id) return Response.json(rulesOf(id, held[id]!));
      if (pathname.endsWith("/agent-wallets"))
        return Response.json({
          pause_all: false,
          wallets: [wallet("test", "Test"), wallet("fresh", "Fresh")],
        });
      if (pathname.endsWith("/rules/catalog"))
        return Response.json({
          apps: [
            { id: "aave", label: "Aave", chains: [], actions: ["take_out"] },
          ],
          tokens: [],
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

describe("the Rules page", () => {
  it("lists the wallets that have rules, and what happens without one", async () => {
    page();
    const row = await screen.findByRole("button", { name: /Aave/ });
    expect(row).toHaveTextContent("5 USDC a day");
    expect(row).toHaveTextContent("4 / 5");
    expect(screen.getByText("Test")).toBeVisible();
    // A wallet as it came has nothing to say.
    expect(screen.queryByText("Fresh")).toBeNull();
    expect(screen.getByRole("button", { name: /Otherwise/ })).toHaveTextContent(
      "Otherwise: apps go ahead, sends ask",
    );
  });

  it("shows one wallet when it is picked, even without rules", async () => {
    page({ wallet: "fresh" });
    expect(await screen.findByText("No rules for this wallet.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Aave/ })).toBeNull();
  });

  it("offers rules to start from while there are none", async () => {
    held.test = [APPS];
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Cap an app/ }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(screen.getByDisplayValue("50")).toBeVisible();
  });

  it("deletes a rule over the ones it read", async () => {
    page();
    fireEvent.click(await screen.findByRole("button", { name: /Aave/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete/ }));
    await waitFor(() =>
      expect(writes).toEqual([
        {
          path: "/v1/account/agent-wallets/test/rules",
          body: { rules: [APPS], revision: 7 },
        },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks a signed-out visitor to sign in", () => {
    page({}, null);
    expect(screen.getByText("Your rules are private")).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});
