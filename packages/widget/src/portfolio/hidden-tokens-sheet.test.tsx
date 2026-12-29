import { describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import type { PortfolioInventoryQuery } from "@aomi-labs/client";
import { holdings as response } from "@/test/holdings";
import { tokenGroups, type TokenRow } from "./model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import { HiddenTokensSheet } from "./hidden-tokens-sheet";

const wallet = response.wallets[0]!;
const base = {
  wallet: FIXTURE_WALLETS[0]!,
  address: wallet.wallet,
  token: wallet.tokens.unverified[0]!,
};
const many: TokenRow[] = Array.from({ length: 12_000 }, (_, i) => ({
  ...base,
  token: { ...base.token, address: `0x${i}`, symbol: `U${i}` },
}));

const sheet = (props: Partial<Parameters<typeof HiddenTokensSheet>[0]>) =>
  render(
    <HiddenTokensSheet
      initialTab="unverified"
      inventory={{
        wallets: FIXTURE_WALLETS,
        chain: "all",
        counts: { hidden: 0, unverified: many.length, spam: 17 },
        inventory: async ({ offset, limit }) => ({
          total: many.length,
          rows: many
            .slice(offset, offset + limit)
            .map(({ address, token }) => ({
              wallet: address,
              token,
              choice: null,
            })),
        }),
        chooseToken: null,
      }}
      dustTokens={[]}
      dustPositions={[]}
      names={new Map()}
      onClose={vi.fn()}
      {...props}
    />,
  );

describe("hidden tokens sheet", () => {
  it("draws the first rows of a long list and counts all of them", async () => {
    sheet({});
    const body = screen.getByTestId("portfolio-hidden-sheet");
    await within(body).findByText("U0");
    expect(screen.getByText("12,017 not listed on the page")).toBeTruthy();
    expect(
      within(body).getAllByRole("button", { expanded: false }),
    ).toHaveLength(60);
    expect(body).toHaveAccessibleName("Unverified: 12,000");
  });

  it("pages only the selected wallet and searches beyond the loaded rows, with undo", async () => {
    const owner = FIXTURE_WALLETS[0]!;
    const chooseToken = vi.fn(async () => {});
    const inventory = vi.fn(
      async ({ q, offset, limit }: PortfolioInventoryQuery) => {
        const match = q ? many.filter(({ token }) => token.symbol === q) : many;
        return {
          rows: match.slice(offset, offset + limit).map(({ token }) => ({
            wallet: owner.addresses[0]!,
            token,
            choice: null,
          })),
          total: match.length,
        };
      },
    );
    sheet({
      initialTab: "spam",
      inventory: {
        wallets: [owner],
        chain: "eip155:1",
        // The dashboard was read one stage before the inventory.
        counts: { hidden: 0, spam: many.length - 2, unverified: 0 },
        inventory,
        chooseToken,
      },
    });
    const body = screen.getByTestId("portfolio-hidden-sheet");
    await within(body).findByText("U0");
    expect(within(body).getByRole("radio", { name: /Spam/ })).toHaveTextContent(
      "12,000",
    );
    expect(inventory.mock.calls[0]?.[0]).toMatchObject({
      kind: "suspected_spam",
      chain: "eip155:1",
      wallets: owner.addresses,
      offset: 0,
      limit: 60,
    });
    expect(within(body).queryByText("U60")).toBeNull();
    // The popup's own body scrolls. The list has no scroller inside it.
    const region = body;
    expect(within(body).queryByRole("region")).toBeNull();
    Object.defineProperty(region, "clientHeight", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(region, "scrollHeight", { value: 1000 });
    fireEvent.scroll(region, { target: { scrollTop: 0 } });
    expect(within(body).queryByText("Loading tokens…")).toBeNull();
    Object.defineProperty(region, "clientHeight", { value: 300 });
    fireEvent.scroll(region, { target: { scrollTop: 640 } });
    await within(body).findByText("U60");
    expect(inventory.mock.calls[1]?.[0].offset).toBe(60);
    fireEvent.change(within(body).getByRole("textbox"), {
      target: { value: "U11999" },
    });
    fireEvent.click(await within(body).findByText("U11999"));
    expect(inventory.mock.calls.at(-1)?.[0]).toMatchObject({
      q: "U11999",
      offset: 0,
    });
    expect(within(body).getByText("1 of 12,000 match")).toBeVisible();
    fireEvent.change(within(body).getByRole("textbox"), {
      target: { value: "" },
    });
    await within(body).findByText("U0");
    expect(inventory.mock.calls.at(-1)?.[0].offset).toBe(0);
    fireEvent.change(within(body).getByRole("textbox"), {
      target: { value: "U11999" },
    });
    fireEvent.click(await within(body).findByText("U11999"));
    fireEvent.click(within(body).getByRole("button", { name: "Not spam" }));
    expect(chooseToken).toHaveBeenCalledWith(many.at(-1)!.token, "not_spam");
    fireEvent.click(await within(body).findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(chooseToken).toHaveBeenLastCalledWith(many.at(-1)!.token, null),
    );
  });

  it("leaves a hidden row recoverable when restoring the account preference fails", async () => {
    const item = many[1]!;
    const chooseToken = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined);
    sheet({
      initialTab: "hidden",
      inventory: {
        wallets: FIXTURE_WALLETS,
        chain: "all",
        counts: { hidden: 1, unverified: 0, spam: 0 },
        inventory: async () => ({
          total: 1,
          rows: [{ token: item.token, wallet: item.address, choice: "hidden" }],
        }),
        chooseToken,
      },
    });
    const body = screen.getByTestId("portfolio-hidden-sheet");
    fireEvent.click(await within(body).findByText("U1"));
    const restore = within(body).getByRole("button", { name: "Restore" });
    fireEvent.click(restore);
    await within(body).findByRole("alert");
    expect(restore).toBeEnabled();
    fireEvent.click(restore);
    await within(body).findByRole("button", { name: "Undo" });
    expect(chooseToken).toHaveBeenCalledWith(item.token, null);
  });

  it("draws more dust as the popup scrolls", () => {
    const dust = tokenGroups(
      Array.from({ length: 70 }, (_, i) => ({
        ...base,
        token: {
          ...base.token,
          address: `0x${i}`,
          group: `d${i}`,
          symbol: `D${i}`,
          usd: 0.001,
          amount: 1,
        },
      })),
    );
    sheet({ initialTab: "dust", dustTokens: dust });
    const body = screen.getByTestId("portfolio-hidden-sheet");
    expect(within(body).getAllByText(/^D\d+$/)).toHaveLength(60);
    Object.defineProperty(body, "clientHeight", { value: 300 });
    Object.defineProperty(body, "scrollHeight", { value: 1000 });
    fireEvent.scroll(body, { target: { scrollTop: 200 } });
    expect(within(body).getAllByText(/^D\d+$/)).toHaveLength(60);
    fireEvent.scroll(body, { target: { scrollTop: 640 } });
    expect(within(body).getAllByText(/^D\d+$/)).toHaveLength(70);
  });

  it("lists dust with its value and no search", () => {
    const dust = tokenGroups([
      {
        ...base,
        token: { ...base.token, symbol: "ALI", usd: 0.0064, amount: 7 },
      },
    ]);
    sheet({ initialTab: "dust", dustTokens: dust });
    const body = screen.getByTestId("portfolio-hidden-sheet");
    expect(within(body).queryByRole("textbox")).toBeNull();
    expect(within(body).getByText("ALI")).toBeTruthy();
    expect(within(body).getByText("$0.0064")).toBeTruthy();
    expect(within(body).getByText(/Counted in the total/)).toBeTruthy();
  });
});
