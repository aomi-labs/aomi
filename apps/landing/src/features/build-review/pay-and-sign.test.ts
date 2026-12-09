import { describe, expect, it, vi } from "vitest";
import type { BuildPreview, BuildsApi, UnsignedTx } from "./build-review-api";
import { payAndSign, senderMismatch, walletReady, type ReviewWallet } from "./pay-and-sign";

const BUILD: BuildPreview = {
  id: "bld_0123456789abcdef0123456789abcdef",
  chain: "evm:8453",
  digest: "cd".repeat(32),
  state: "ready",
  expires_at: 2_000_000_000,
  txs: [
    { summary: "Approve" },
    { summary: "Swap" },
  ],
  effects: null,
  fees: null,
  price: { asset: "USDC", amount_atomic: "12000" },
  policy: null,
  review_url: "https://aomi.dev/b/x#y",
};

const A1 = "0x00000000000000000000000000000000000000a1";
const A2 = "0x00000000000000000000000000000000000000a2";
const EVM_TXS: UnsignedTx[] = [
  { to: A1, data: "0x01" },
  { to: A2, value: "5", data: "0x02" },
];

function api(txs: UnsignedTx[]): BuildsApi {
  return {
    link: { id: "bld_1", cap: "rcap_1" },
    read: vi.fn(),
    retrieve: vi.fn(async () => ({ txs, receipt: null })),
  };
}

function evmWallet(
  overrides: Partial<ReviewWallet> = {},
): ReviewWallet & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    identity: {
      status: "connected",
      isConnected: true,
      address: "0x00000000000000000000000000000000000000b0",
      chainId: 1,
    },
    switchChain: vi.fn(async () => undefined),
    sendTransaction: vi.fn(async (payload) => {
      sent.push(payload.to!);
      return { txHash: `0xhash${sent.length}` };
    }),
    waitForEvmReceipt: vi.fn(async () => ({ status: "success" })),
    ...overrides,
  };
}

function run(
  wallet: ReviewWallet,
  txs: UnsignedTx[],
  alreadySent: { index: number; hash: string }[] = [],
) {
  const onSent = vi.fn();
  const onPhase = vi.fn();
  const promise = payAndSign({
    api: api(txs),
    build: BUILD,
    wallet,
    clientRequestId: "req",
    pay: vi.fn(),
    alreadySent,
    explorer: (hash) => `https://basescan.org/tx/${hash}`,
    onSent,
    onPhase,
  });
  return { promise, onSent, onPhase };
}

describe("payAndSign", () => {
  it("refuses before paying when the connected wallet is not the simulated sender", async () => {
    const wallet = evmWallet();
    const retrieve = vi.fn();
    await expect(
      payAndSign({
        api: { ...api([]), retrieve },
        build: { ...BUILD, sender: "0x00000000000000000000000000000000000000c0" },
        wallet,
        clientRequestId: "req",
        pay: vi.fn(),
        alreadySent: [],
        explorer: () => undefined,
        onSent: vi.fn(),
        onPhase: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: "wrong_wallet" });
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("matches the simulated EVM sender case-insensitively", () => {
    const wallet = evmWallet();
    const sender = wallet.identity.address!.toUpperCase().replace("0X", "0x");
    expect(senderMismatch({ ...BUILD, sender }, wallet)).toBeNull();
    expect(senderMismatch(BUILD, wallet)).toBeNull();
  });

  it("switches to the Build's chain and sends each transaction in order", async () => {
    const wallet = evmWallet();
    const { promise, onSent, onPhase } = run(wallet, EVM_TXS);
    await promise;

    expect(wallet.switchChain).toHaveBeenCalledWith(8453);
    expect(wallet.sent).toEqual([A1, A2]);
    expect(wallet.sendTransaction).toHaveBeenLastCalledWith(
      {
        to: A2,
        value: "5",
        data: "0x02",
        chainId: 8453,
        aaPreference: "none",
      },
      { chainIdAlreadySelected: 8453 },
    );
    expect(onSent.mock.calls.map(([tx]) => tx)).toEqual([
      { index: 0, hash: "0xhash1", href: "https://basescan.org/tx/0xhash1" },
      { index: 1, hash: "0xhash2", href: "https://basescan.org/tx/0xhash2" },
    ]);
    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual([
      { kind: "paying" },
      { kind: "signing", index: 0, total: 2 },
      { kind: "signing", index: 1, total: 2 },
    ]);
  });

  it("never sends a transaction this browser already sent", async () => {
    const wallet = evmWallet();
    await run(wallet, EVM_TXS, [{ index: 0, hash: "0xold" }]).promise;
    expect(wallet.sendTransaction).toHaveBeenCalledTimes(1);
    expect(wallet.sent).toEqual([A2]);
  });

  it("stops after a reverted transaction", async () => {
    const wallet = evmWallet({
      waitForEvmReceipt: vi.fn(async () => ({ status: "reverted" })),
    });
    await expect(run(wallet, EVM_TXS).promise).rejects.toMatchObject({
      code: "tx_reverted",
    });
    expect(wallet.sendTransaction).toHaveBeenCalledTimes(1);
  });

  it("reads a declined wallet prompt as a rejection", async () => {
    const wallet = evmWallet({
      sendTransaction: vi.fn(async () => {
        throw new Error("User rejected the request.");
      }),
    });
    await expect(run(wallet, EVM_TXS).promise).rejects.toMatchObject({
      code: "signature_rejected",
    });
  });

  it("refuses transactions for another chain family", async () => {
    await expect(
      run(evmWallet(), [{ transaction: "AQID" }]).promise,
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("signs and sends Solana transactions with the Solana wallet", async () => {
    const send = vi.fn(async () => ({ signature: "5igSig" }));
    const wallet: ReviewWallet = {
      identity: {
        status: "connected",
        isConnected: true,
        svmAddress: "So1anaAddress",
      },
      signAndSendSolanaTransaction: send,
    };
    const build = { ...BUILD, chain: "solana", txs: [BUILD.txs[0]] };
    expect(walletReady(build, wallet)).toBe(true);
    const onSent = vi.fn();
    await payAndSign({
      api: api([{ transaction: "AQID" }]),
      build,
      wallet,
      clientRequestId: "req",
      pay: vi.fn(),
      alreadySent: [],
      explorer: (hash) => `https://solscan.io/tx/${hash}`,
      onSent,
      onPhase: vi.fn(),
    });
    expect(send).toHaveBeenCalledWith({
      unsignedTx: "AQID",
      cluster: "solana:mainnet",
      description: "Approve",
    });
    expect(onSent).toHaveBeenCalledWith({
      index: 0,
      hash: "5igSig",
      href: "https://solscan.io/tx/5igSig",
    });
  });
});
