import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { testIds } from "@/test-ids";
import { WidgetStorageProvider } from "@/lib/widget-storage";
import type { Action, Display } from "@aomi-labs/client";
import { TransactionReview } from "./transaction-review";
import type { ApprovalChange, Simulation } from "./presentation";

const account = "0x1111111111111111111111111111111111111111";
const spender = "0x2222222222222222222222222222222222222222";
const asset = "0x3333333333333333333333333333333333333333";
const simulation = (): Simulation => ({
  status: "passed",
  balanceChanges: [],
  approvals: [],
  fees: [],
  gas: null,
  guards: [],
  logs: [],
  warnings: [],
});

/** One call on Base, and what its simulation found. */
const baseCall = (
  to: string,
  kind: "call" | "approval",
  found: Partial<Simulation>,
): Action["request"] => ({
  type: "execute_evm",
  transactions: [
    { chain_id: 8453, from: account, to, data: "0x", kind, label: kind },
  ],
  simulation: { ...simulation(), ...found },
});

/** The review card; `backendUrl` is the Aomi origin an embedded widget is
 * configured with ("" on the Portal, which is that origin). */
function review(
  request: Action["request"],
  backendUrl = "",
  details?: Display["details"],
) {
  return render(
    <WidgetStorageProvider scope={{ backendUrl }}>
      <TransactionReview
        review={{
          id: "action",
          revision: 1,
          request,
          details,
        }}
        onApprove={() => undefined}
        onReject={() => undefined}
      />
    </WidgetStorageProvider>,
  );
}

/** A Wallet changes row's title, line and value. */
const rowText = (row: HTMLElement) =>
  [...row.querySelectorAll("p")].map((line) => line.textContent);

describe("sidebar wallet disclosures", () => {
  it("names an unknown token and its amount by the host's on-chain symbol and decimals", () => {
    const aBasUSDC = "0x4e65fe4dba92790696d040ac24aa414708f5c0ab";
    review(
      baseCall(aBasUSDC, "call", {
        balanceChanges: [
          {
            account,
            asset: aBasUSDC,
            amount: "3000424",
            direction: "out",
            standard: "erc20",
            symbol: "aBasUSDC",
            decimals: 6,
            chainId: 8453,
          },
        ],
      }),
    );
    const row = screen.getByTestId("asset-effect");
    expect(row).toHaveTextContent("aBasUSDC");
    expect(row).toHaveTextContent("−3");
    expect(row).not.toHaveTextContent("Amount unavailable");
  });

  it.each([
    ["in", "Debt increased", "+"],
    ["out", "Debt reduced", "−"],
  ] as const)(
    "shows signed %s debt changes without treating them as transfers",
    (direction, verb, sign) => {
      review(
        baseCall(asset, "call", {
          balanceChanges: [
            {
              account,
              asset,
              amount: "500000000000000000",
              direction,
              standard: "erc20",
              symbol: "dBasGHO",
              name: "Aave Base GHO debt",
              debt: true,
              decimals: 18,
              chainId: 8453,
              icon: "token:gho",
              badge: "package:aomi/aave",
            },
          ],
        }),
      );
      const row = screen.getByTestId("asset-effect");
      const value = `${sign}0.5 dBasGHO`;
      expect(rowText(row)).toEqual([
        "Aave Base GHO debt",
        `${verb} · Base`,
        value,
      ]);
      expect(screen.getByLabelText(value)).toHaveClass("text-aomi-fg");
      expect(row.querySelector("[data-token-mark]")).toHaveAttribute(
        "data-token-mark",
        "/api/tokens/gho/icon",
      );
      expect(row.querySelector("[data-token-mark]")).toHaveAttribute(
        "data-token-badge",
        "/api/packages/aomi%2Faave/icon",
      );
    },
  );

  it("keeps a token claiming a debt ticker on the ordinary path without a host verdict", () => {
    review(
      baseCall(asset, "call", {
        balanceChanges: [
          {
            account,
            asset,
            amount: "5",
            direction: "in",
            symbol: "dBasGHO",
            decimals: 1,
          },
        ],
      }),
    );
    const row = screen.getByTestId("asset-effect");
    expect(row).not.toHaveTextContent("Debt increased");
    expect(screen.getByLabelText("+0.5 dBasGHO")).toHaveClass(
      "text-aomi-success",
    );
  });

  it("names an approved spender from the card's details", () => {
    review(
      baseCall(asset, "approval", {
        approvals: [
          {
            account,
            spender,
            asset,
            kind: "allowance",
            standard: "erc20",
            amount: "54790992",
            symbol: "USDT",
            decimals: 6,
            approved: true,
            unlimited: false,
            chainId: 8453,
          },
        ],
      }),
      "",
      [
        {
          label: "Spender",
          chip: {
            kind: "contract",
            chain: "eip155:8453",
            address: spender.toUpperCase().replace("0X", "0x"),
            label: "LI.FI",
            name: "LI.FI Diamond",
            icon: "package:aomi/lifi",
          },
        },
      ],
    );
    // A cap rounds up and keeps its precision's zeros.
    expect(rowText(screen.getByTestId("approval-effect"))).toEqual([
      "USDT",
      "LI.FI can spend · Base",
      "54.80",
    ]);
  });

  it("draws a permission with the Wallet changes row's anatomy (Round 12)", () => {
    const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
    const vault = "0xe9ba4e0b4ff1a7bd1c3a1dc0d3a0bf6c0b2bd3a1";
    review(
      baseCall(vault, "approval", {
        balanceChanges: [
          {
            account,
            asset: vault,
            amount: "178100000000000000",
            direction: "in",
            standard: "erc20",
            // An unknown token, named by what it claims on chain.
            symbol: "gtUSDCp",
            name: "Gauntlet USDC Prime",
            decimals: 18,
            chainId: 8453,
          },
        ],
        approvals: [
          {
            account,
            spender,
            asset: usdc,
            kind: "allowance",
            standard: "erc20",
            amount: "1",
            symbol: "USDC",
            decimals: 6,
            approved: true,
            unlimited: true,
            chainId: 8453,
            icon: "token:usdc",
          },
        ],
      }),
    );
    const change = screen.getByTestId("asset-effect");
    const permission = screen.getByTestId("approval-effect");
    expect(rowText(change)).toEqual([
      "gtUSDCp",
      expect.stringMatching(/^Gauntlet USDC Prime · /),
      "+0.1781 gtUSDCp",
    ]);
    expect(rowText(permission)).toEqual([
      "USDC",
      "0x2222…2222 can spend all of it · Base",
      "No limit",
    ]);
    // One anatomy: the same element and classes, line by line; no limit is amber.
    const [title, line, value] = permission.querySelectorAll("p");
    const [, , amount] = change.querySelectorAll("p");
    expect(permission.className).toBe(change.className);
    expect(title!.className).toBe(change.querySelector("p")!.className);
    expect(line!.className).toBe(
      change
        .querySelectorAll("p")[1]!
        .className.replace("text-aomi-muted", "text-aomi-warning-ink"),
    );
    expect(line).toHaveClass("truncate");
    expect(value!.className).toBe(
      amount!.className.replace("text-aomi-success", "text-aomi-warning-ink"),
    );
    // The token's own mark, a key in its corner; no permission disc.
    const mark = permission.querySelector<HTMLElement>("[data-asset-icon]")!;
    expect(mark.dataset.tokenIcon).toBe("token:usdc");
    expect(mark.querySelector("[data-mark-corner] svg")).not.toBeNull();
    expect(permission).not.toHaveTextContent(/permission/i);
  });

  it("names a plain send's recipient on its outgoing change from the card's details", () => {
    const payee = "0xF977814e90dA44bFA03b6295A0616a897441aceC";
    review(
      baseCall(payee, "call", {
        balanceChanges: [
          {
            account,
            asset: "native",
            amount: "1000000000000000000",
            direction: "out",
            chainId: 8453,
          },
        ],
      }),
      "",
      [
        {
          label: "Recipient",
          chip: {
            kind: "address",
            chain: "eip155:8453",
            address: payee,
            label: "0xF977…aceC",
            icon: "glyph:address",
          },
        },
      ],
    );
    const meta = screen.getByText(/To 0xF977…aceC/);
    expect(meta).toHaveTextContent(/^To 0xF977…aceC · Base$/);
    expect(meta).toHaveAttribute("title", payee);
    expect(meta).toHaveClass("truncate");
  });

  it.each([
    {
      kind: "allowance",
      standard: "erc20",
      amount: "42",
      decimals: 0,
      symbol: "TEST",
      expected: ["TEST", "0x2222…2222 can spend · Ethereum", "42"],
    },
    {
      kind: "token",
      standard: "erc721",
      tokenId: "7",
      symbol: "NFT",
      expected: [
        "NFT #7",
        "0x2222…2222 can move this NFT · Ethereum",
        "Allowed",
      ],
    },
  ] as const)(
    "preserves $kind permissions beside unrelated balance changes",
    (permission) => {
      const approval: ApprovalChange = {
        account,
        spender,
        asset,
        approved: true,
        unlimited: false,
        chainId: 1,
        ...permission,
      };
      review({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 1,
            from: account,
            to: asset,
            data: "0x",
            kind: "approval",
            label: "Approve",
          },
          {
            chain_id: 1,
            from: account,
            to: spender,
            data: "0x",
            value: "1",
            kind: "transfer",
            label: "Transfer",
          },
        ],
        simulation: {
          ...simulation(),
          approvals: [approval],
          balanceChanges: [
            {
              account,
              asset: "native",
              amount: "1",
              direction: "out",
              symbol: "ETH",
              decimals: 18,
              chainId: 1,
            },
          ],
        },
      });
      expect(rowText(screen.getByTestId("approval-effect"))).toEqual(
        permission.expected,
      );
    },
  );

  it.each([
    ["the Portal", "", ""],
    [
      "an embed on a partner page",
      "http://localhost:3000/",
      "http://localhost:3000",
    ],
  ])(
    "draws the host's token logos on vouched balance and permission rows, on %s",
    (_, backendUrl, origin) => {
      const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
      review(
        {
          type: "execute_evm",
          transactions: [
            {
              chain_id: 8453,
              from: account,
              to: usdc,
              data: "0x",
              kind: "swap",
              label: "Swap",
            },
          ],
          simulation: {
            ...simulation(),
            // Shapes as the host serves them (PipelineBalanceChange.icon, TD-HOST4).
            balanceChanges: [
              {
                account,
                asset: usdc,
                amount: "1000000",
                direction: "out",
                standard: "erc20",
                symbol: "USDC",
                decimals: 6,
                chainId: 8453,
                icon: "token:usdc",
              },
              {
                account,
                asset: "0x4444444444444444444444444444444444444444",
                amount: "5",
                direction: "in",
                standard: "erc20",
                symbol: "PEPE",
                decimals: 0,
                chainId: 8453,
              },
              {
                account,
                asset: "0x4e65fe4dba92790696d040ac24aa414708f5c0ab",
                amount: "1000000",
                direction: "in",
                standard: "erc20",
                symbol: "aBasUSDC",
                decimals: 6,
                chainId: 8453,
                icon: "token:usdc",
                // The receipt's protocol, in the corner of the underlying's logo.
                badge: "package:aomi/aave",
              },
            ],
            approvals: [
              {
                account,
                spender,
                asset: usdc,
                kind: "allowance",
                standard: "erc20",
                amount: "1000000",
                symbol: "USDC",
                decimals: 6,
                approved: true,
                unlimited: false,
                chainId: 8453,
                icon: "token:usdc-r0123456789ab",
              },
            ],
          },
        },
        backendUrl,
      );
      const [vouched, unvouched, receipt] =
        screen.getAllByTestId("asset-effect");
      const mark = vouched!.querySelector<HTMLElement>("[data-asset-icon]")!;
      expect(mark.dataset.assetIcon).toBe("token");
      expect(mark.dataset.tokenIcon).toBe("token:usdc");
      // The mark framed as a Library row frames a package's, in neutral ink;
      // the amount carries the direction's colour.
      const logo = mark.querySelector<HTMLElement>("[data-token-mark]")!;
      expect(logo.dataset.tokenMark).toBe(`${origin}/api/tokens/usdc/icon`);
      expect(logo).toHaveClass("size-6");
      expect(logo).not.toHaveClass("rounded-full");
      expect(mark).toHaveClass("text-aomi-fg", "size-6");
      expect(mark.className).not.toMatch(/text-aomi-(danger|success)/);
      // No icon key: the generic disc with the symbol's first characters.
      const generic =
        unvouched!.querySelector<HTMLElement>("[data-asset-icon]")!;
      expect(generic.dataset.assetIcon).toBe("default");
      const disc = generic.querySelector<HTMLElement>("[data-token-mark]")!;
      expect(disc.dataset.tokenMark).toBe("generic");
      expect(disc.dataset.tokenSymbol).toBe("PE");
      // A receipt: the underlying's logo with its protocol in the corner.
      const badged = receipt!.querySelector<HTMLElement>("[data-token-mark]")!;
      expect(badged.dataset.tokenMark).toBe(`${origin}/api/tokens/usdc/icon`);
      expect(badged.dataset.tokenBadge).toBe(
        `${origin}/api/packages/aomi%2Faave/icon`,
      );
      // A permission leads with its token's mark, a key in the corner.
      const permission = screen
        .getByTestId("approval-effect")
        .querySelector<HTMLElement>("[data-asset-icon]")!;
      expect(permission.dataset.tokenIcon).toBe("token:usdc-r0123456789ab");
      expect(
        permission.querySelector<HTMLElement>("[data-token-mark]")!.dataset
          .tokenMark,
      ).toBe(`${origin}/api/tokens/usdc-r0123456789ab/icon`);
      expect(permission.querySelector("[data-mark-corner]")).not.toBeNull();
    },
  );

  it("keeps additional permissions reachable through the existing pager", () => {
    review({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 1,
          from: account,
          to: asset,
          data: "0x",
          kind: "approval",
          label: "Approve",
        },
      ],
      simulation: {
        ...simulation(),
        approvals: [1, 2, 3, 4, 5].map((amount) => ({
          account,
          spender,
          asset,
          kind: "allowance",
          standard: "erc20",
          amount: String(amount),
          symbol: "TEST",
          decimals: 0,
          approved: true,
          unlimited: false,
        })),
      },
    });
    expect(screen.getAllByTestId("approval-effect")).toHaveLength(4);
    fireEvent.click(
      screen.getByRole("button", { name: "Next wallet impact page" }),
    );
    expect(rowText(screen.getByTestId("approval-effect"))[2]).toBe("5");
  });

  it("rounds long amounts like chips, exact on hover, never clipped (G7 s4)", () => {
    const weth = "0x4200000000000000000000000000000000000006";
    review({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: account,
          to: weth,
          data: "0x",
          kind: "bridge",
          label: "Bridge",
        },
      ],
      simulation: {
        ...simulation(),
        balanceChanges: [
          {
            account,
            asset: weth,
            amount: "8628513992210969",
            direction: "out",
            standard: "erc20",
            symbol: "WETH",
            decimals: 18,
            chainId: 8453,
          },
          {
            account,
            asset: "native",
            amount: "6436286795822990",
            direction: "in",
            symbol: "ETH",
            decimals: 18,
            chainId: 8453,
          },
        ],
        approvals: [
          {
            account,
            spender,
            asset: weth,
            kind: "allowance",
            standard: "erc20",
            amount: "8628513992210969",
            symbol: "WETH",
            decimals: 18,
            approved: true,
            unlimited: false,
            chainId: 8453,
          },
        ],
      },
    });
    const [out, into] = screen.getAllByTestId("asset-effect");
    const outAmount = out!.querySelector<HTMLElement>("button[title]")!;
    expect(outAmount).toHaveTextContent(/^−0\.008629$/);
    expect(outAmount).toHaveAttribute("title", "0.008628513992210969");
    expect(outAmount.closest("p")).toHaveClass("truncate", "whitespace-nowrap");
    expect(into).toHaveTextContent("+0.006436");
    expect(into).not.toHaveTextContent("0.0064362");

    // One page: the permission shows with the balance changes.
    const limit = screen
      .getByTestId("approval-effect")
      .querySelector<HTMLElement>("button[title]")!;
    expect(limit).toHaveTextContent(/^0\.008629$/);
    expect(limit).toHaveAttribute("title", "0.008628513992210969");
    expect(limit.closest("p")).toHaveClass("truncate", "whitespace-nowrap");
  });

  it("does not turn missing Solana effect decoding into a no-change assurance", () => {
    review({
      type: "execute_svm",
      transactions: [
        {
          payer: "SolanaSigner",
          cluster: "mainnet-beta",
          version: "legacy",
          instructions: [],
          description: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    expect(screen.getByText("Wallet changes unavailable")).toBeInTheDocument();
    expect(
      screen.queryByText("Assets and permissions stay the same."),
    ).not.toBeInTheDocument();
  });

  it("shows only the signing wallet's changes, not the recipient's", () => {
    const change = (
      account: string,
      direction: "in" | "out",
      amount: string,
    ) => ({
      account,
      asset: "native",
      amount,
      direction,
      symbol: "SOL",
      decimals: 9,
      cluster: "mainnet-beta",
    });
    review({
      type: "execute_svm",
      transactions: [
        {
          payer: "SolanaSigner",
          cluster: "mainnet-beta",
          version: "legacy",
          instructions: [],
          description: "Send SOL",
          kind: "transfer",
        },
      ],
      simulation: {
        ...simulation(),
        balanceChanges: [
          change("SolanaSigner", "out", "100005000"),
          change("SolanaRecipient", "in", "100000000"),
        ],
      },
    });
    const impact = screen.getByLabelText("Simulated wallet impact");
    expect(impact).toHaveAttribute("data-change-count", "1");
    expect(impact).toHaveTextContent("−0.1 SOL");
    expect(impact.querySelector("button[title]")).toHaveAttribute(
      "title",
      "0.100005",
    );
    expect(impact).not.toHaveTextContent("+0.1");
  });

  it("retains the full signing request and every warning in the sole review layout", () => {
    const view = review({
      type: "sign",
      requestId: "sign",
      chainFamily: "evm",
      executionKind: "erc4337",
      signer: account,
      chainId: 1,
      description: "Sign",
      payloads: [{ kind: "evm_personal", message: "0x1234" }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Signing request" }));
    expect(screen.getByTestId(testIds.txReview)).toHaveTextContent("0x1234");
    view.unmount();
    review({
      type: "execute_evm",
      transactions: [],
      simulation: {
        ...simulation(),
        warnings: ["First warning", "Second warning"],
      },
    });
    expect(screen.getByText("First warning")).toBeInTheDocument();
    expect(screen.getByText("Second warning")).toBeInTheDocument();
  });
});

describe("Solana review detail", () => {
  it("shortens a mint without a known symbol, never shows it whole", () => {
    review({
      type: "execute_svm",
      transactions: [
        {
          payer: "So1",
          cluster: "mainnet-beta",
          version: "v0",
          description: "Swap on Jupiter",
          instructions: [],
        } as never,
      ],
      simulation: {
        ...simulation(),
        balanceChanges: [
          {
            account: "So1",
            asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            amount: "18410000",
            direction: "in",
            cluster: "mainnet-beta",
          } as never,
        ],
      },
    });
    expect(screen.getByText("EPjFWd…Dt1v")).toBeTruthy();
  });

  it("shows a scaled-UI token as the wallet does, with what moved underneath", () => {
    review({
      type: "execute_svm",
      transactions: [
        {
          payer: "So1",
          cluster: "mainnet-beta",
          version: "v0",
          description: "Swap SOL to NVDAx",
          instructions: [],
        } as never,
      ],
      simulation: {
        ...simulation(),
        balanceChanges: [
          {
            account: "So1",
            asset: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
            amount: "100000000",
            decimals: 8,
            symbol: "NVDAx",
            direction: "in",
            cluster: "mainnet-beta",
            standard: "spl_token",
            uiMultiplier: "1.0017",
          } as never,
        ],
      },
    });
    const amount = screen.getByText("+1.002");
    expect(amount.getAttribute("title")).toBe(
      "1 raw × 1.0017 display multiplier",
    );
  });
});
