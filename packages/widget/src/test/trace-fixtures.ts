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
/** A Solana step whose cluster was not recorded, as the host labels it. */
export const SOLANA_UNKNOWN = chain("solana:unknown", "Solana (unknown)");

const NATIVE = new Set(["ETH", "SOL"]);

/** A vouched amount the host knows exactly (`whole`); natives have no address. */
export const amount = (
  on: Chip<"chain">,
  value: string,
  symbol: string,
  extra: Partial<Chip<"amount">> = {},
): Chip<"amount"> => ({
  kind: "amount",
  chain: on.chain,
  ...(!NATIVE.has(symbol) && {
    address: `${symbol.toLowerCase()}@${on.chain}`,
  }),
  amount: value,
  ...(/^\d+(\.\d+)?$/.test(value) && { whole: value }),
  label: `${value} ${symbol}`,
  icon: `token:${symbol.toLowerCase()}`,
  vouched: true,
  symbol,
  ...extra,
});

/** An approval's allowance chip as the host labels it: the largest uint is
 * `all <ticker>`, never a number. */
export const allowance = (
  on: Chip<"chain">,
  symbol: string,
  value = "all",
): Chip<"amount"> =>
  value === "all"
    ? amount(on, "all", symbol, {
        all: true,
        units: (BigInt(2) ** BigInt(256) - BigInt(1)).toString(),
        decimals: 6,
      })
    : amount(on, value, symbol);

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

/** A wallet chip; its address is the label's, so each name is one holder. */
export const wallet = (
  brand: string,
  label: string,
  address = `0x${label.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
): Chip<"wallet"> => ({
  kind: "wallet",
  label,
  icon: `wallet:${brand}`,
  address,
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

/** A token the host does not vouch for: its short address, the generic coin. */
export const address = (
  on: Chip<"chain">,
  full: string,
  label: string,
): Chip<"address"> => ({
  kind: "address",
  chain: on.chain,
  address: full,
  label,
  icon: "token:generic",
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

type StepOptions = Partial<Omit<Display, "title" | "phrase">> & {
  owner?: string;
  /** The done title, when it is not `verb noun`. */
  title?: string;
  source?: Display["title"]["source"];
};

/** One step's display: `verb noun` is its header phrase and, unless `title`
 * says otherwise, its done title. A host read on Base by default. */
export function step(
  verb: string,
  noun: string,
  {
    owner,
    title,
    source = "host",
    tier = 3,
    icon = "glyph:tool",
    chips = [BASE],
    ...extra
  }: StepOptions = {},
): Display {
  const done = title ?? [verb, noun].filter(Boolean).join(" ");
  return {
    icon,
    title: { running: `${done}…`, done, source },
    phrase: { verb, noun, ...(owner && { owner }) },
    tier,
    chips,
    ...extra,
  };
}

export const moved = (chip: DisplayChip) =>
  ({ result: { kind: "moved", chip } }) as const;
export const answer = (chip: DisplayChip) =>
  ({ result: { kind: "answer", chip } }) as const;
export const problem = (label: string) =>
  ({ result: { kind: "problem", chip: status("failed", label) } }) as const;

/** A wallet's balance read; its amount is the read's answer. */
export const balance = (
  on: Chip<"chain">,
  value: string,
  symbol: string,
  name = "Rabby",
  extra: StepOptions = {},
) =>
  step("Checked", `${symbol} balance`, {
    icon: `token:${symbol.toLowerCase()}`,
    chips: [on, amount(on, value, symbol), wallet("rabby", name)],
    ...answer(amount(on, value, symbol)),
    ...extra,
  });

/** A context step: greyed, never leads. */
export const quiet = (verb: string, noun: string, on = BASE) =>
  step(verb, noun, {
    tier: 4,
    icon: "glyph:network",
    chips: [on],
    quiet: true,
  });

/** A passed simulation of the staged calls `into` names. */
const simulated = (n: number, on: Chip<"chain">, into: string[]) =>
  step("Simulated", `${n} transactions`, {
    tier: 1,
    icon: "glyph:simulate",
    chips: [on, count(n, "transactions"), PASSED],
    absorb: { kind: "simulate", into },
  });

/** An approval folding into the staged call to its spender. */
const approval = (
  title: string,
  symbol: string,
  chips: DisplayChip[],
  spender: string,
) =>
  step("Prepared", `${symbol} approval`, {
    title,
    tier: 1,
    icon: "glyph:approve",
    chips,
    absorb: { kind: "approve", into: [spender] },
  });

const askedToSign = (
  n: number,
  brand: string,
  name: string,
  on: Chip<"chain">,
) =>
  step("Asked you to sign", `${n} transactions`, {
    tier: 0,
    icon: `wallet:${brand}`,
    chips: [
      wallet(brand, name),
      on,
      status("awaiting_signature", "Awaiting signature"),
    ],
  });

/** A package read. */
const read = (noun: string, owner: string, pkg: string, chips: DisplayChip[]) =>
  step("Checked", noun, { owner, tier: 2, icon: `package:${pkg}`, chips });

/** A staged package write: its amount moves, `refs` name its call. */
const prepared = (
  noun: string,
  owner: string | undefined,
  icon: string,
  value: Chip<"amount">,
  refs: string[],
  title?: string,
) =>
  step("Prepared", noun, {
    owner,
    title: title ?? `Prepared ${[owner, noun].filter(Boolean).join(" ")}`,
    tier: 1,
    icon,
    chips: [
      [BASE, SOLANA].find((on) => on.chain === value.chain)!,
      value,
      STAGED,
    ],
    ...moved(value),
    refs,
  });

export const USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

/** A burst of steps, or the agent's words between bursts. */
export type ScenarioPart = { steps: Display[] } | { note: string };

export type Scenario = {
  name: string;
  parts: ScenarioPart[];
  /** Per burst: its folded line. */
  lines: string[];
  /** Per burst: the Result chip's label (undefined: none). */
  results: (string | undefined)[];
};

const USDT_GROUP: Display["group"] = {
  key: "balance:usdt",
  running: "Checking USDT balance ×{n}",
  done: "Checked USDT balance ×{n}",
};

const UNISWAP = "eip155:8453:0x2626";

export const SCENARIOS: Scenario[] = [
  {
    name: "1 · Swap USDT → USDC on Base",
    parts: [
      {
        steps: [
          { ...quiet("Activated", "Swap"), icon: "package:aomi/swap" },
          balance(BASE, "0.4593", "USDT"),
          balance(BASE, "0.00014", "ETH"),
          step("Found", "USDC", {
            icon: "glyph:search",
            chips: [BASE, token(BASE, "USDC", USDC_BASE)],
          }),
          approval(
            "Approve USDT for Uniswap router",
            "USDT",
            [
              BASE,
              amount(BASE, "0.4593", "USDT"),
              contract(BASE, "aomi/uniswap", "Uniswap router", "0x2626…e481"),
            ],
            UNISWAP,
          ),
          prepared(
            "USDT → USDC swap",
            undefined,
            "package:aomi/swap",
            amount(BASE, "0.4593", "USDT"),
            ["call:2", UNISWAP],
          ),
        ],
      },
      { note: "I staged the approval and the swap." },
      { steps: [askedToSign(2, "rabby", "Rabby", BASE)] },
    ],
    lines: ["Prepared USDT → USDC swap", "Asked you to sign 2 transactions"],
    results: ["0.4593 USDT", undefined],
  },
  {
    name: "2 · Withdraw from Morpho, Aave, Spark",
    parts: [
      {
        steps: [
          read("vault asset", "Morpho", "aomi/morpho", [
            BASE,
            token(BASE, "USDC", USDC_BASE),
          ]),
          read("exit limit", "Morpho", "aomi/morpho", [
            BASE,
            amount(BASE, "1204.5", "USDC"),
          ]),
          read("USDC position", "Aave", "aomi/aave", [
            BASE,
            amount(BASE, "850", "USDC"),
          ]),
          read("collateral and debt", "Aave", "aomi/aave", [
            BASE,
            wallet("rabby", "Rabby"),
          ]),
          read("USDC liquidity", "Aave", "aomi/aave", [
            BASE,
            amount(BASE, "4120388", "USDC"),
          ]),
          read("USDC reserve", "Aave", "aomi/aave", [
            BASE,
            token(BASE, "USDC", USDC_BASE),
          ]),
          step("Checked", "withdrawal status", {
            source: "model",
            icon: "glyph:contract-read",
            chips: [BASE, token(BASE, "USDC", USDC_BASE)],
          }),
        ],
      },
      { note: "Both positions can exit in full." },
      {
        steps: [
          prepared(
            "withdrawal",
            "Morpho",
            "package:aomi/morpho",
            amount(BASE, "1204.5", "USDC"),
            ["call:1"],
          ),
          prepared(
            "withdrawal",
            "Aave",
            "package:aomi/aave",
            amount(BASE, "850", "USDC"),
            ["call:2"],
          ),
          prepared(
            "withdrawal",
            "Spark",
            "glyph:arrow-up-right",
            amount(BASE, "312.08", "USDC"),
            ["call:3"],
          ),
          simulated(3, BASE, ["call:1", "call:2", "call:3"]),
        ],
      },
    ],
    lines: [
      "Checked Morpho vault asset +5",
      "Prepared Morpho, Aave and Spark withdrawals",
    ],
    results: [undefined, "2,367 USDC"],
  },
  {
    name: "3 · Find USDT across 9 wallets",
    parts: [
      {
        steps: [
          balance(BASE, "0.4593", "USDT", "Rabby", { group: USDT_GROUP }),
          ...(
            [
              [BASE, "Main wallet"],
              [ARBITRUM, "Hoodit wallet"],
              [BASE, "Trading wallet"],
              [ETHEREUM, "first Wallet"],
              [ARBITRUM, "Hot wallet"],
              [BASE, "other Wallet"],
              [BASE, "Privy wallet"],
              [ETHEREUM, "Para wallet"],
            ] as const
          ).map(([on, name]) =>
            balance(on, "0", "USDT", name, { group: USDT_GROUP }),
          ),
          quiet("Checked", "Solana cluster", SOLANA),
        ],
      },
    ],
    lines: ["Checked USDT balance ×9"],
    results: ["0.4593 USDT"],
  },
  {
    name: "4 · Solana: Jupiter swap + Marinade",
    parts: [
      {
        steps: [
          {
            ...quiet("Activated", "Jupiter and Marinade", SOLANA),
            icon: "package:aomi/swap",
          },
          quiet("Checked", "Solana cluster", SOLANA),
          balance(SOLANA, "4.21", "SOL", "Phantom"),
          step("Quoted", "swap", {
            owner: "Jupiter",
            title: "Quoted SOL → USDC swap",
            tier: 2,
            icon: "package:aomi/jupiter",
            chips: [
              SOLANA,
              amount(SOLANA, "1.5", "SOL"),
              amount(SOLANA, "212.4", "USDC"),
            ],
          }),
          prepared(
            "swap",
            "Jupiter",
            "package:aomi/jupiter",
            amount(SOLANA, "1.5", "SOL"),
            ["ix:1"],
            "Prepared SOL → USDC swap",
          ),
          prepared(
            "stake",
            "Marinade",
            "package:aomi/marinade",
            amount(SOLANA, "2", "SOL"),
            ["ix:2"],
            "Prepared SOL stake",
          ),
          simulated(2, SOLANA, ["ix:1", "ix:2"]),
        ],
      },
      { note: "I staged the swap and the Marinade stake." },
      { steps: [askedToSign(2, "phantom", "Phantom", SOLANA)] },
    ],
    lines: [
      "Prepared Jupiter swap and Marinade stake",
      "Asked you to sign 2 transactions",
    ],
    results: ["3.5 SOL", undefined],
  },
  {
    name: "5 · Mixed burst (joining rules)",
    parts: [
      {
        steps: [
          step("Checked", "holdings", {
            icon: "glyph:coins",
            chips: [BASE, count(4, "tokens"), wallet("rabby", "Rabby")],
            ...answer(count(4, "tokens")),
          }),
          step("Checked", "holdings", {
            icon: "glyph:coins",
            chips: [SOLANA, count(6, "tokens"), wallet("phantom", "Phantom")],
            ...answer(count(6, "tokens")),
          }),
          step("Found", "JUP", {
            icon: "glyph:search",
            chips: [
              SOLANA,
              token(
                SOLANA,
                "JUP",
                "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
              ),
            ],
          }),
          step("Searched", "the web", {
            title: "Searched the web for “Aave USDC rate”",
            icon: "glyph:globe",
            chips: [text("glyph:globe", "off-chain")],
          }),
        ],
      },
      { note: "You owe 120 USDC on Aave (Base)." },
      {
        steps: [
          read("USDC debt", "Aave", "aomi/aave", [
            BASE,
            amount(BASE, "120", "USDC"),
          ]),
          approval(
            "Approve USDC",
            "USDC",
            [BASE, allowance(BASE, "USDC"), STAGED],
            "eip155:8453:0xaave",
          ),
          prepared(
            "repayment",
            "Aave",
            "package:aomi/aave",
            amount(BASE, "120", "USDC"),
            ["call:2", "eip155:8453:0xaave"],
          ),
          prepared(
            "USDC transfer",
            undefined,
            "glyph:send",
            amount(BASE, "5", "USDC"),
            ["call:3"],
          ),
          prepared(
            "ETH swap",
            undefined,
            "package:aomi/swap",
            amount(BASE, "10", "USDC"),
            ["call:4"],
            "Prepared USDC → ETH swap",
          ),
          simulated(4, BASE, ["call:1", "call:2", "call:3", "call:4"]),
        ],
      },
    ],
    lines: [
      "Checked holdings and found JUP",
      "Prepared Aave repayment, USDC transfer and ETH swap",
    ],
    results: [undefined, "135 USDC"],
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
