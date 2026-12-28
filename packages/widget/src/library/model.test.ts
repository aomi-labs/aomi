import { describe, expect, it } from "vitest";
import { AomiApiError } from "@aomi-labs/client";
import {
  chainItem,
  explainMutationError,
  groupPackages,
  matches,
  networkItems,
  packageAction,
  tagItems,
  walletLines,
} from "./model";
import {
  AGENT_LISTED,
  NEEDS_KEY,
  NOT_VERIFIED,
  VERIFIED,
  packageRow,
} from "@/test/package-fixtures";

describe("library model", () => {
  it("names each 409 refusal of a package switch", () => {
    const refused = (code: string) =>
      explainMutationError(new AomiApiError(409, code, code), "Aomi");
    expect(refused("agent_listed")).toBe(
      "Aomi uses this package, so it stays on.",
    );
    expect(refused("not_listed_by_agent")).toBe(
      "Aomi doesn’t include this package, so it can’t be turned on here.",
    );
  });

  it("groups agent-listed, private, verified, then the rest, one row per package", () => {
    const verifiedAndListed = { ...AGENT_LISTED, verified: true };
    const groups = groupPackages([
      NOT_VERIFIED,
      VERIFIED,
      verifiedAndListed,
      { ...verifiedAndListed },
      { ...VERIFIED, package_id: 9100, id: "acme/secret", listed: false },
    ]);
    expect(
      groups.map(({ group, rows }) => [group, rows.map((row) => row.id)]),
    ).toEqual([
      ["agent", ["aomi/aave"]],
      ["private", ["acme/secret"]],
      ["verified", ["aomi/jupiter"]],
      ["other", ["arixoneth/hoodit-trade"]],
    ]);
  });

  it("filters by section, network, tag and search", () => {
    const rows = [AGENT_LISTED, VERIFIED, NOT_VERIFIED, NEEDS_KEY];
    const ids = (filter: Parameters<typeof matches>[1]) =>
      rows.filter((row) => matches(row, filter)).map((row) => row.package_id);
    const base = { chain: null, tag: null, query: "" };
    expect(ids({ ...base, view: "on" })).toEqual([9001, 9003, 9020]);
    expect(ids({ ...base, view: "not_verified" })).toEqual([9010]);
    expect(ids({ ...base, view: "connect" })).toEqual([9020]);
    expect(ids({ ...base, view: "all", chain: "solana" })).toEqual([9003]);
    expect(ids({ ...base, view: "all", chain: "base" })).toEqual([9001]);
    expect(ids({ ...base, view: "all", tag: "lending" })).toEqual([9001]);
    expect(
      ids({ ...base, view: "all", chain: "solana", tag: "lending" }),
    ).toEqual([]);
    // Search looks across every section, including package skills.
    expect(ids({ ...base, view: "connect", query: "JUPITER" })).toEqual([9003]);
  });

  it("lists the networks and tags the rows carry, in the Library's order", () => {
    const rows = [VERIFIED, AGENT_LISTED, NOT_VERIFIED, NEEDS_KEY];
    expect(networkItems(rows).map((item) => item.label)).toEqual([
      "Ethereum",
      "Base",
      "Arbitrum",
      "Polygon",
      "Robinhood Chain",
      "Solana",
    ]);
    expect(tagItems(rows).map((item) => item.label)).toEqual([
      "Lending",
      "DEX",
      "Prediction",
    ]);
    expect(networkItems([]).length + tagItems([]).length).toBe(0);
  });

  it("says what the package asks of the wallet in plain words", () => {
    const APPROVAL =
      "You approve each one. Agent wallets on Instant follow their rules.";
    const lines = (row: Parameters<typeof walletLines>[0]) =>
      walletLines(row).map(({ title, detail }) => [title, detail]);
    expect(lines(NOT_VERIFIED)).toEqual([
      ["Prepares EVM transactions", APPROVAL],
      [
        'Asks you to sign "Order" for any name on Base at "0xabc" (any version)',
        APPROVAL,
      ],
    ]);
    expect(
      lines(
        packageRow({
          prepares: ["evm", "svm"],
          checked: { actions: [], contracts: 0, evaluator: "svm/jupiter" },
          envelope: {
            ...VERIFIED.envelope,
            signatures: [
              { kind: "svm-message", domains: [], primary_types: [] },
            ],
          },
        }),
      ),
    ).toEqual([
      ["Prepares EVM and Solana transactions", APPROVAL],
      ["Asks you to sign a Solana message", APPROVAL],
      [
        "Checked before signing",
        "Aomi’s built-in check covers some of its calls. Other calls may be checked only in part.",
      ],
    ]);
    expect(walletLines(packageRow({ prepares: [] }))).toEqual([]);
    // A text-only package stages through the host's tools.
    expect(
      lines(
        packageRow({
          prepares: ["evm"],
          envelope: { ...VERIFIED.envelope, transactions: [] },
        }),
      ),
    ).toEqual([["Prepares EVM transactions", APPROVAL]]);
  });

  it("says what is checked, not that all is, and only for a verified package", () => {
    const REST = "Other calls may be checked only in part.";
    const detail = (
      actions: string[],
      contracts: number,
      row: Partial<Parameters<typeof walletLines>[0]> = {},
    ) =>
      walletLines(
        packageRow({
          prepares: ["evm"],
          checked: { actions, contracts },
          ...row,
        }),
      ).find((line) => line.kind === "guard")?.detail;
    expect(
      detail(
        ["borrow", "repay", "set using as collateral", "supply", "withdraw"],
        13,
      ),
    ).toBe(
      `Borrow, repay, set collateral, supply and withdraw, on 13 contracts in total. ${REST}`,
    );
    expect(
      detail(
        [
          "borrow",
          "borrow eth",
          "deposit eth",
          "repay",
          "repay with a tokens",
          "set user use reserve as collateral",
          "supply",
          "withdraw",
        ],
        1,
      ),
    ).toBe(
      `Borrow, deposit ETH, repay, set collateral, supply and withdraw, on 1 contract. ${REST}`,
    );
    expect(
      detail(["a", "b", "c", "d", "e", "f", "g"], 2, { prepares: ["svm"] }),
    ).toBe(`A, b, c, d, e and 2 more calls, on 2 programs in total. ${REST}`);
    expect(
      detail(
        ["request withdrawals wst eth", "swap exact eth for tokens", "method"],
        1,
      ),
    ).toBe(
      `Request withdrawals wstETH, swap exact ETH for tokens and method, on 1 contract. ${REST}`,
    );
    expect(detail(["supply"], 1, { verified: false })).toBeUndefined();
  });

  it("offers one first action per state", () => {
    const missing = NEEDS_KEY.slots;
    expect(
      [
        VERIFIED,
        AGENT_LISTED,
        NOT_VERIFIED,
        NEEDS_KEY,
        packageRow({ enabled: false, slots: missing }),
        packageRow({ available: false, enabled: false }),
        // On, but waiting for the person to accept the warning.
        packageRow({
          verified: false,
          choice: true,
          needs_consent: true,
          running: { release: null, version: null, why: "needs_consent" },
        }),
      ].map(packageAction),
    ).toEqual([
      "use",
      "use",
      "turn_on",
      "connect",
      "connect",
      "unavailable",
      "turn_on",
    ]);
  });

  it("names the chains the backend resolved, guessing nothing", () => {
    expect(AGENT_LISTED.chains.map((name) => chainItem(name).label)).toEqual([
      "Ethereum",
      "Base",
      "Arbitrum",
    ]);
    expect(chainItem("solana").icon).toBeDefined();
    expect(chainItem("unifi-testnet")).toEqual({
      id: "unifi-testnet",
      label: "Unifi Testnet",
    });
    expect(chainItem("zksync-era").label).toBe("Zksync Era");
  });

  it.each([
    ["evm:*", "All EVM chains", "katana", "solana"],
    ["evm", "All EVM chains", "base", "solana"],
    ["svm:*", "All Solana chains", "solana", "base"],
    ["svm", "All Solana chains", "solana", "katana"],
  ])(
    "labels %s and offers its networks",
    (wildcard, label, included, excluded) => {
      const row = packageRow({ chains: [wildcard] });
      expect(chainItem(wildcard)).toMatchObject({
        label,
        icon: expect.anything(),
      });
      const filter = { view: "all" as const, query: "", tag: null };
      expect(matches(row, { ...filter, chain: included })).toBe(true);
      expect(matches(row, { ...filter, chain: excluded })).toBe(false);
      expect(matches(row, { ...filter, chain: "unknown" })).toBe(false);
      // A wildcard adds no filter row: it counts under the served chains.
      expect(networkItems([row]).map((item) => item.id)).toEqual(
        included === "solana" ? ["solana:mainnet"] : [],
      );
    },
  );

  it("filters by the chains the host serves only, with their names", () => {
    // The host keeps only served chains in `chains`: here Base and Solana.
    const rows = [
      packageRow({ chains: ["base"] }),
      packageRow({ chains: ["evm:*", "svm:*"] }),
    ];
    expect(networkItems(rows).map((item) => item.label)).toEqual([
      "Base",
      "Solana",
    ]);
    const filter = { view: "all" as const, query: "", tag: null };
    expect(
      rows.filter((row) => matches(row, { ...filter, chain: "base" })),
    ).toHaveLength(2);
  });

  it("keeps testnets out of the network filter", () => {
    const chains = [
      "ethereum",
      "sepolia",
      "base-sepolia",
      "robinhood-testnet",
      "monad-testnet",
      "arc-testnet",
      "unifi-testnet",
      "solana:devnet",
      "solana:testnet",
    ];
    expect(
      networkItems([packageRow({ chains })]).map((item) => item.label),
    ).toEqual(["Ethereum"]);
    // A host that serves nothing else still has networks to filter by.
    expect(
      networkItems([packageRow({ chains: ["sepolia"] })]).map(({ id }) => id),
    ).toEqual(["sepolia"]);
  });

  it("shows the host's exact Solana networks by name and mark, and filters by them", () => {
    const rows = [
      packageRow({ chains: ["solana:mainnet"] }),
      packageRow({ chains: ["solana:devnet", "base"] }),
      packageRow({ chains: ["svm:*"] }),
      // An older row naming mainnet the bare way is the same network.
      packageRow({ chains: ["solana"] }),
    ];
    expect(chainItem("solana:mainnet")).toMatchObject({
      id: "solana:mainnet",
      label: "Solana",
      icon: chainItem("svm:*").icon,
    });
    expect(chainItem("solana:devnet")).toMatchObject({
      label: "Solana Devnet",
      icon: chainItem("svm:*").icon,
    });
    expect(networkItems(rows).map(({ id, label }) => [id, label])).toEqual([
      ["base", "Base"],
      ["solana:mainnet", "Solana"],
    ]);
    const filter = { view: "all" as const, query: "", tag: null };
    const on = (chain: string) =>
      rows.filter((row) => matches(row, { ...filter, chain })).length;
    expect(on("solana:mainnet")).toBe(3);
    expect(on("solana:devnet")).toBe(2);
  });
});
