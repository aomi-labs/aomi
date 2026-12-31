import type { WalletTransaction } from "@aomi-labs/client";

const wallet = "0x1111111111111111111111111111111111111111";
const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const hash = (digit: string) => "0x" + digit.repeat(64);
const base = {
  chain: "eip155:8453",
  wallet,
  block: 40_118_226,
  signed: true,
  status: "confirmed",
  fee: { amount: "0.00000107", symbol: "ETH", usd: 0.0032, by_wallet: true },
} satisfies Partial<WalletTransaction>;

export const swap: WalletTransaction = {
  ...base,
  hash: hash("1"),
  time: 1_798_700_000,
  kind: "swap",
  title: "Swapped on Uniswap",
  app: { name: "Uniswap", package: "aomi/uniswap" },
  to: "0x6ff5693b99212da76ad316178a184ab56d299b43",
  call: { selector: "0x3593564c", function: "execute(bytes,bytes[],uint256)" },
  moves: [
    {
      direction: "out",
      amount: "100",
      token: usdc,
      symbol: "USDC",
      name: "USD Coin",
      icon: "token:usdc",
      usd: 99.98,
    },
    {
      direction: "in",
      amount: "0.033412345678901234",
      symbol: "ETH",
      name: "Ether",
      icon: "token:eth",
      usd: 100.1,
    },
  ],
  url: "https://basescan.org/tx/" + hash("1"),
  aomi: {
    thread_id: "t1",
    chat: "Rebalance to ETH",
    reviewed: [
      { direction: "out", amount: "100", token: usdc, symbol: "USDC" },
      { direction: "in", amount: "0.0334", symbol: "ETH" },
    ],
  },
};

export const deposit: WalletTransaction = {
  ...base,
  hash: hash("2"),
  time: 1_798_690_000,
  kind: "deposit",
  title: "Deposited to Aave",
  app: { name: "Aave", package: "aomi/aave" },
  moves: [
    { direction: "out", amount: "250", token: usdc, symbol: "USDC" },
    {
      direction: "in",
      amount: "250",
      token: "0x4e65fe4dba92790696d040ac24aa414708f5c0ab",
      symbol: "aBasUSDC",
    },
  ],
};

export const received: WalletTransaction = {
  ...base,
  hash: hash("3"),
  time: 1_798_500_000,
  kind: "receive",
  title: "Received ETH",
  signed: false,
  fee: { amount: "0.000001", symbol: "ETH", by_wallet: false },
  moves: [
    {
      direction: "in",
      amount: "0.5",
      symbol: "ETH",
      icon: "token:eth",
      counterparty: "0x91be000000000000000000000000000000000042",
    },
  ],
};

export const failed: WalletTransaction = {
  ...base,
  hash: hash("4"),
  time: 1_798_490_000,
  kind: "swap",
  title: "Swap failed on Uniswap",
  status: "failed",
  app: { name: "Uniswap", package: "aomi/uniswap" },
  error: "V3TooLittleReceived",
};
