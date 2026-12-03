import type { Display, DisplayChip } from "@aomi-labs/client";
import type { DisplayToolPart } from "@/thread/trace-burst";

type Part = DisplayToolPart | { type: "text"; text: string };

/**
 * Host-shaped `display` objects for tests: the playground's six scenarios
 * (EVM and Solana) as the host sends them.
 */

type Chip<K extends DisplayChip["kind"]> = Extract<DisplayChip, { kind: K }>;

export const chain = (caip2: string, label: string): Chip<"chain"> => ({
  kind: "chain",
  chain: caip2,
  label,
  icon: `chain:${caip2}`,
});
export const BASE = chain("eip155:8453", "Base");
export const ARBITRUM = chain("eip155:42161", "Arbitrum");
export const ETHEREUM = chain("eip155:1", "Ethereum");
export const SOLANA = chain("solana:mainnet-beta", "Solana");

export const amount = (
  on: Chip<"chain">,
  value: string,
  symbol: string,
): Chip<"amount"> => ({
  kind: "amount",
  chain: on.chain,
  amount: value,
  label: `${value} ${symbol}`,
  icon: `token:${symbol.toLowerCase()}`,
  vouched: true,
});

export const token = (
  on: Chip<"chain">,
  symbol: string,
  address: string,
): Chip<"token"> => ({
  kind: "token",
  chain: on.chain,
  address,
  label: symbol,
  name: symbol,
  icon: `token:${symbol.toLowerCase()}`,
});

export const wallet = (brand: string, label: string): Chip<"wallet"> => ({
  kind: "wallet",
  label,
  icon: `wallet:${brand}`,
});

export const contract = (
  on: Chip<"chain">,
  pkg: string,
  label: string,
  address: string,
): Chip<"contract"> => ({
  kind: "contract",
  chain: on.chain,
  address,
  label,
  icon: `package:${pkg}`,
});

export const text = (icon: string, label: string): Chip<"text"> => ({
  kind: "text",
  icon,
  label,
});

export const count = (n: number, of: string): Chip<"count"> => ({
  kind: "count",
  n,
  of,
  label: `${n} ${of}`,
});

const STATUS_ICON: Record<string, string> = {
  failed: "glyph:x",
  awaiting_signature: "glyph:pending",
  awaiting_approval: "glyph:pending",
  pending: "glyph:pending",
};
export const status = (
  value: Chip<"status">["status"],
  label: string,
): Chip<"status"> => ({
  kind: "status",
  status: value,
  label,
  icon: STATUS_ICON[value] ?? "glyph:success",
});
export const STAGED = status("staged", "Staged");
export const PASSED = status("passed", "Simulated");

/** One step's display: its done title, header phrase, tier and chips. */
export function shown(
  title: string,
  phrase: Display["phrase"],
  tier: number,
  icon: string,
  chips: DisplayChip[],
  extra: Partial<Display> = {},
): Display {
  return {
    icon,
    title: { running: `${title}…`, done: title, source: "host" },
    phrase,
    tier,
    chips,
    ...extra,
  };
}

const moved = (chip: DisplayChip) =>
  ({ result: { kind: "moved", chip } }) as const;
const answer = (chip: DisplayChip) =>
  ({ result: { kind: "answer", chip } }) as const;

const balance = (
  on: Chip<"chain">,
  value: string,
  symbol: string,
  brand: string,
  name: string,
  group?: Display["group"],
) =>
  shown(
    `Checked ${symbol} balance`,
    { verb: "Checked", noun: `${symbol} balance` },
    3,
    `token:${symbol.toLowerCase()}`,
    [on, amount(on, value, symbol), wallet(brand, name)],
    { ...answer(amount(on, value, symbol)), ...(group && { group }) },
  );

const activated = (names: string, on: Chip<"chain">) =>
  shown(
    `Activated ${names}`,
    { verb: "Activated", noun: names },
    4,
    "package:aomi/swap",
    [on],
    { quiet: true },
  );

const simulated = (n: number, on: Chip<"chain">) =>
  shown(
    `Simulated ${n} transactions`,
    { verb: "Simulated", noun: `${n} transactions` },
    1,
    "glyph:simulate",
    [on, count(n, "transactions"), PASSED],
    { absorb: "simulate" },
  );

const askedToSign = (
  n: number,
  brand: string,
  name: string,
  on: Chip<"chain">,
) =>
  shown(
    `Asked you to sign ${n} transactions`,
    { verb: "Asked you to sign", noun: `${n} transactions` },
    0,
    `wallet:${brand}`,
    [
      wallet(brand, name),
      on,
      status("awaiting_signature", "Awaiting signature"),
    ],
  );

const read = (
  title: string,
  owner: string,
  noun: string,
  pkg: string,
  chips: DisplayChip[],
) => shown(title, { verb: "Checked", noun, owner }, 2, `package:${pkg}`, chips);

const prepared = (
  title: string,
  phrase: Display["phrase"],
  icon: string,
  chips: DisplayChip[],
  result?: DisplayChip,
) => shown(title, phrase, 1, icon, chips, result ? moved(result) : {});

export const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

/** A burst of steps, or the agent's words between bursts. */
export type ScenarioPart = { steps: Display[] } | { note: string };

export type Scenario = {
  name: string;
  parts: ScenarioPart[];
  /** Per burst: its folded line (null: a one-step burst, no line). */
  lines: (string | null)[];
  /** Per burst: the Result chip's label (undefined: none). */
  results: (string | undefined)[];
};

const USDT_GROUP: Display["group"] = {
  key: "balance:usdt",
  running: "Checking USDT in {n} wallets",
  done: "Checked USDT in {n} wallets",
};

export const SCENARIOS: Scenario[] = [
  {
    name: "1 · Swap USDT → USDC on Base",
    parts: [
      {
        steps: [
          activated("Swap", BASE),
          balance(BASE, "0.4593", "USDT", "rabby", "Rabby"),
          balance(BASE, "0.00014", "ETH", "rabby", "Rabby"),
          shown(
            "Found USDC",
            { verb: "Found", noun: "USDC" },
            3,
            "glyph:search",
            [BASE, token(BASE, "USDC", USDC_BASE)],
          ),
          shown(
            "Approve USDT for Uniswap router",
            { verb: "Prepared", noun: "USDT approval" },
            1,
            "glyph:approve",
            [
              BASE,
              amount(BASE, "0.4593", "USDT"),
              contract(BASE, "aomi/uniswap", "Uniswap router", "0x2626…e481"),
            ],
            { absorb: "approve" },
          ),
          prepared(
            "Prepared USDT → USDC swap",
            { verb: "Prepared", noun: "USDT → USDC swap" },
            "package:aomi/swap",
            [BASE, amount(BASE, "0.4593", "USDT"), STAGED],
            amount(BASE, "0.4593", "USDT"),
          ),
        ],
      },
      { note: "I staged the approval and the swap." },
      { steps: [askedToSign(2, "rabby", "Rabby", BASE)] },
    ],
    lines: ["Prepared USDT → USDC swap", null],
    results: ["0.4593 USDT", undefined],
  },
  {
    name: "2 · Withdraw from Morpho, Aave, Spark",
    parts: [
      {
        steps: [
          read("Checked vault asset", "Morpho", "vault asset", "aomi/morpho", [
            BASE,
            token(BASE, "USDC", USDC_BASE),
          ]),
          read("Checked exit limit", "Morpho", "exit limit", "aomi/morpho", [
            BASE,
            amount(BASE, "1204.5", "USDC"),
          ]),
          read("Checked USDC position", "Aave", "USDC position", "aomi/aave", [
            BASE,
            amount(BASE, "850", "USDC"),
          ]),
          read(
            "Checked collateral and debt",
            "Aave",
            "collateral and debt",
            "aomi/aave",
            [BASE, wallet("rabby", "Rabby")],
          ),
          read(
            "Checked USDC liquidity",
            "Aave",
            "USDC liquidity",
            "aomi/aave",
            [BASE, amount(BASE, "4120388", "USDC")],
          ),
          read("Checked USDC reserve", "Aave", "USDC reserve", "aomi/aave", [
            BASE,
            token(BASE, "USDC", USDC_BASE),
          ]),
          shown(
            "Checked withdrawal status",
            { verb: "Checked", noun: "withdrawal status" },
            3,
            "glyph:contract-read",
            [BASE, token(BASE, "USDC", USDC_BASE)],
            {
              title: {
                running: "Checking withdrawal status",
                done: "Checked withdrawal status",
                source: "model",
              },
            },
          ),
        ],
      },
      { note: "Both positions can exit in full." },
      {
        steps: [
          prepared(
            "Prepared Morpho withdrawal",
            { verb: "Prepared", noun: "withdrawal", owner: "Morpho" },
            "package:aomi/morpho",
            [BASE, amount(BASE, "1204.5", "USDC"), STAGED],
            amount(BASE, "1204.5", "USDC"),
          ),
          prepared(
            "Prepared Aave withdrawal",
            { verb: "Prepared", noun: "withdrawal", owner: "Aave" },
            "package:aomi/aave",
            [BASE, amount(BASE, "850", "USDC"), STAGED],
            amount(BASE, "850", "USDC"),
          ),
          prepared(
            "Prepared Spark withdrawal",
            { verb: "Prepared", noun: "withdrawal", owner: "Spark" },
            "glyph:arrow-up-right",
            [BASE, amount(BASE, "312.08", "USDC"), STAGED],
            amount(BASE, "312.08", "USDC"),
          ),
          simulated(3, BASE),
        ],
      },
    ],
    lines: [
      "Checked Morpho vault asset +5",
      "Prepared Morpho, Aave and Spark withdrawals",
    ],
    results: [undefined, "2366.58 USDC"],
  },
  {
    name: "3 · Find USDT across 9 wallets",
    parts: [
      {
        steps: [
          balance(BASE, "0.4593", "USDT", "rabby", "Rabby", USDT_GROUP),
          balance(BASE, "0", "USDT", "metamask", "Main wallet", USDT_GROUP),
          balance(
            ARBITRUM,
            "0",
            "USDT",
            "metamask",
            "Hoodit wallet",
            USDT_GROUP,
          ),
          balance(BASE, "0", "USDT", "rabby", "Trading wallet", USDT_GROUP),
          balance(
            ETHEREUM,
            "0",
            "USDT",
            "metamask",
            "first Wallet",
            USDT_GROUP,
          ),
          balance(ARBITRUM, "0", "USDT", "phantom", "Hot wallet", USDT_GROUP),
          balance(BASE, "0", "USDT", "rabby", "other Wallet", USDT_GROUP),
          balance(BASE, "0", "USDT", "privy", "Privy wallet", USDT_GROUP),
          balance(ETHEREUM, "0", "USDT", "para", "Para wallet", USDT_GROUP),
          shown(
            "Checked Solana cluster",
            { verb: "Checked", noun: "Solana cluster" },
            4,
            "glyph:network",
            [SOLANA],
            { quiet: true },
          ),
        ],
      },
    ],
    lines: ["Checked USDT in 9 wallets"],
    results: ["0.4593 USDT"],
  },
  {
    name: "4 · Bridge WETH Arbitrum → Base (LI.FI)",
    parts: [
      {
        steps: [
          read("Checked WETH position", "Aave", "WETH position", "aomi/aave", [
            ARBITRUM,
            amount(ARBITRUM, "0.0002", "WETH"),
          ]),
          read("Checked debt", "Aave", "debt", "aomi/aave", [
            ARBITRUM,
            wallet("rabby", "Rabby"),
          ]),
          read("Checked WETH reserve", "Aave", "WETH reserve", "aomi/aave", [
            ARBITRUM,
            token(ARBITRUM, "WETH", "0x82af…bab1"),
          ]),
          read(
            "Checked WETH liquidity",
            "Aave",
            "WETH liquidity",
            "aomi/aave",
            [ARBITRUM, amount(ARBITRUM, "1842.6", "WETH")],
          ),
        ],
      },
      { note: "Your WETH can leave Aave in full." },
      {
        steps: [
          prepared(
            "Prepared Aave withdrawal",
            { verb: "Prepared", noun: "withdrawal", owner: "Aave" },
            "package:aomi/aave",
            [ARBITRUM, amount(ARBITRUM, "0.0002", "WETH"), STAGED],
          ),
          shown(
            "Quoted WETH → USDC bridge",
            { verb: "Quoted", noun: "WETH → USDC bridge" },
            2,
            "package:aomi/bridge",
            [
              ARBITRUM,
              amount(ARBITRUM, "0.0002", "WETH"),
              amount(BASE, "0.2848", "USDC"),
            ],
          ),
          shown(
            "Approve WETH for LI.FI Diamond",
            { verb: "Prepared", noun: "WETH approval" },
            1,
            "glyph:approve",
            [
              ARBITRUM,
              amount(ARBITRUM, "0.0002", "WETH"),
              contract(ARBITRUM, "aomi/bridge", "LI.FI Diamond", "0x1231…4EaE"),
            ],
            { absorb: "approve" },
          ),
          prepared(
            "Prepared WETH → USDC bridge",
            { verb: "Prepared", noun: "WETH → USDC bridge" },
            "package:aomi/bridge",
            [ARBITRUM, amount(ARBITRUM, "0.0002", "WETH"), STAGED],
            amount(ARBITRUM, "0.0002", "WETH"),
          ),
          simulated(3, ARBITRUM),
        ],
      },
    ],
    lines: [
      "Checked Aave WETH position, debt, WETH reserve +1",
      "Prepared Aave withdrawal and WETH → USDC bridge",
    ],
    results: [undefined, "0.0002 WETH"],
  },
  {
    name: "5 · Solana: Jupiter swap + Marinade",
    parts: [
      {
        steps: [
          activated("Jupiter and Marinade", SOLANA),
          shown(
            "Checked Solana cluster",
            { verb: "Checked", noun: "Solana cluster" },
            4,
            "glyph:network",
            [SOLANA],
            { quiet: true },
          ),
          balance(SOLANA, "4.21", "SOL", "phantom", "Phantom"),
          shown(
            "Quoted SOL → USDC swap",
            { verb: "Quoted", noun: "swap", owner: "Jupiter" },
            2,
            "package:aomi/jupiter",
            [
              SOLANA,
              amount(SOLANA, "1.5", "SOL"),
              amount(SOLANA, "212.4", "USDC"),
            ],
          ),
          prepared(
            "Prepared SOL → USDC swap",
            { verb: "Prepared", noun: "swap", owner: "Jupiter" },
            "package:aomi/jupiter",
            [SOLANA, amount(SOLANA, "1.5", "SOL"), STAGED],
            amount(SOLANA, "1.5", "SOL"),
          ),
          prepared(
            "Prepared SOL stake",
            { verb: "Prepared", noun: "stake", owner: "Marinade" },
            "package:aomi/marinade",
            [SOLANA, amount(SOLANA, "2", "SOL"), STAGED],
            amount(SOLANA, "2", "SOL"),
          ),
          simulated(2, SOLANA),
        ],
      },
      { note: "I staged the swap and the Marinade stake." },
      { steps: [askedToSign(2, "phantom", "Phantom", SOLANA)] },
    ],
    lines: ["Prepared Jupiter swap and Marinade stake", null],
    results: ["3.5 SOL", undefined],
  },
  {
    name: "6 · Mixed burst (joining rules)",
    parts: [
      {
        steps: [
          shown(
            "Checked holdings",
            { verb: "Checked", noun: "holdings" },
            3,
            "glyph:coins",
            [BASE, count(4, "tokens"), wallet("rabby", "Rabby")],
            answer(count(4, "tokens")),
          ),
          shown(
            "Checked holdings",
            { verb: "Checked", noun: "holdings" },
            3,
            "glyph:coins",
            [SOLANA, count(6, "tokens"), wallet("phantom", "Phantom")],
            answer(count(6, "tokens")),
          ),
          shown(
            "Found JUP",
            { verb: "Found", noun: "JUP" },
            3,
            "glyph:search",
            [
              SOLANA,
              token(
                SOLANA,
                "JUP",
                "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              ),
            ],
          ),
          shown(
            "Searched the web for “Aave USDC rate”",
            { verb: "Searched", noun: "the web" },
            3,
            "glyph:globe",
            [text("glyph:globe", "off-chain")],
          ),
        ],
      },
      { note: "You owe 120 USDC on Aave (Base)." },
      {
        steps: [
          read("Checked USDC debt", "Aave", "USDC debt", "aomi/aave", [
            BASE,
            amount(BASE, "120", "USDC"),
          ]),
          shown(
            "Approve USDC",
            { verb: "Prepared", noun: "USDC approval" },
            1,
            "glyph:approve",
            [BASE, token(BASE, "USDC", USDC_BASE), STAGED],
            { absorb: "approve" },
          ),
          prepared(
            "Prepared Aave repayment",
            { verb: "Prepared", noun: "repayment", owner: "Aave" },
            "package:aomi/aave",
            [BASE, amount(BASE, "120", "USDC"), STAGED],
            amount(BASE, "120", "USDC"),
          ),
          prepared(
            "Prepared USDC transfer",
            { verb: "Prepared", noun: "USDC transfer" },
            "glyph:send",
            [BASE, amount(BASE, "5", "USDC"), STAGED],
            amount(BASE, "5", "USDC"),
          ),
          prepared(
            "Prepared USDC → ETH swap",
            { verb: "Prepared", noun: "ETH swap" },
            "package:aomi/swap",
            [BASE, amount(BASE, "10", "USDC"), STAGED],
            amount(BASE, "10", "USDC"),
          ),
          simulated(4, BASE),
        ],
      },
    ],
    lines: [
      "Checked holdings and found JUP",
      "Prepared Aave repayment, USDC transfer and ETH swap",
    ],
    results: ["10 tokens", "135 USDC"],
  },
];

/** A scenario's turn as transcript parts, every step finished. */
export function scenarioParts(scenario: Scenario): Part[] {
  let n = 0;
  return scenario.parts.flatMap<Part>((part) =>
    "note" in part
      ? [{ type: "text", text: part.note }]
      : part.steps.map((display) => {
          n += 1;
          return {
            type: "tool-call" as const,
            toolCallId: `call-${n}`,
            toolName: `tool_${n}`,
            args: {},
            argsText: "{}",
            result: { ok: true },
            display,
          };
        }),
  );
}
