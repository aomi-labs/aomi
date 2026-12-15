import { AomiClient, Session } from "@aomi-labs/client";
import { PublicKey } from "@solana/web3.js";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useCommitCapabilities } from "./use-action-capabilities";
import {
  buildSvmTransactionMethods,
  encodeBase64,
  extractPayerSignature,
} from "./runtime/svm/transactions";
import type { SafeSvmWalletState } from "./runtime/svm/wallet-runtime";

const kit = vi.hoisted(() => ({
  identity: { svmAddress: "payer" },
  wallets: [],
}));
vi.mock("./context", () => ({ useAomiWalletKit: () => kit }));
vi.mock("@/lib/widget-storage", () => ({ useWidgetStorage: () => ({}) }));

// Synthetic v1 wire with a mock signature. Phantom can add a read-only
// Lighthouse key and instruction before the trailing signature slots.
function envelope(hash: number, marker = 0, guarded = false) {
  const keys: Uint8Array[] = Array.from({ length: 47 }, (_, i) =>
    new Uint8Array(32).fill(i + 1),
  );
  if (guarded)
    keys.push(
      new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95").toBytes(),
    );
  const headers = [44, 45, 46].flatMap((program) => [program, 1, 51, 0]);
  return Uint8Array.from([
    0x81,
    1,
    0,
    guarded ? 4 : 3,
    0,
    0,
    0,
    0,
    ...new Uint8Array(32).fill(hash),
    guarded ? 4 : 3,
    keys.length,
    ...keys.flatMap((key) => [...key]),
    ...headers,
    ...(guarded ? [47, 1, 1, 0] : []),
    ...new Uint8Array(3 * 52),
    ...(guarded ? [0, 9] : []),
    ...new Uint8Array(64).fill(marker),
  ]);
}

function setup(sign: () => Promise<Uint8Array[]>) {
  const network = { id: "mainnet", cluster: "solana:mainnet" };
  const wallet = {
    signTransaction: vi.fn(),
    signV1Transactions: vi.fn(sign),
    sendTransaction: vi.fn(),
  };
  Object.assign(kit, {
    supportedNetworks: { solana: [network] },
    selectedSolanaNetwork: network,
    ...buildSvmTransactionMethods(wallet as unknown as SafeSvmWalletState, {
      rpcHttpUrl: "https://rpc.invalid",
      preferDirectSend: false,
    }),
  });
  const { result } = renderHook(useCommitCapabilities);
  const view = (version: number) => ({
    commit_id: "one",
    thread_id: "thread",
    version,
    chain_family: "svm",
    chain_ref: "mainnet-beta",
    signer: "payer",
    broadcaster: "wallet",
    state: "needs_signature",
    action: {
      kind: "sign",
      payload: {
        kind: "svm_transaction",
        signer: "payer",
        transaction_base64: encodeBase64(envelope(version)),
      },
    },
  });
  const writes: unknown[] = [];
  const client = new AomiClient({
    baseUrl: "https://api.invalid",
    guest: false,
    fetch: vi.fn(),
  });
  vi.spyOn(client, "request").mockImplementation(async (method, _, options) => {
    if (method === "GET") return view(5);
    writes.push(options?.body);
    return writes.length === 1
      ? view(6)
      : { ...view(7), state: "submitted", action: null };
  });
  const session = new Session(client, {
    sessionId: "thread",
    commits: result.current,
  });
  return { session, wallet, writes };
}

it("hands off the exact renewed v1 response once, even with a stale view during signing", async () => {
  const { session, wallet, writes } = setup(async () => {
    await session.commits.refresh("one");
    return [envelope(6, 9)];
  });
  try {
    await session.commits.execute("one");
    expect(wallet.signV1Transactions).toHaveBeenCalledOnce();
    expect(wallet.signV1Transactions).toHaveBeenCalledWith([envelope(6)]);
    expect(writes).toEqual([
      { kind: "renew", version: 5 },
      { kind: "signed", payloads: [encodeBase64(envelope(6, 9))] },
    ]);
    expect(wallet.sendTransaction).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

it("passes the complete guarded v1 wire to Commit Service only", async () => {
  const guarded = envelope(6, 9, true);
  const { session, wallet, writes } = setup(async () => [guarded]);
  try {
    await session.commits.execute("one");
    expect(wallet.signV1Transactions).toHaveBeenCalledOnce();
    expect(writes).toEqual([
      { kind: "renew", version: 5 },
      { kind: "signed", payloads: [encodeBase64(guarded)] },
    ]);
    expect(wallet.sendTransaction).not.toHaveBeenCalled();
    const response = encodeBase64(guarded);
    const request = encodeBase64(envelope(6));
    expect(extractPayerSignature(response, request, "commit")).toBe(
      encodeBase64(new Uint8Array(64).fill(9)),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => extractPayerSignature(response, request, "action")).toThrow(
      "exact signature",
    );
  } finally {
    session.close();
  }
});

it.each([
  [
    "wallet",
    async () => {
      throw {
        name: "WalletSignTransactionError",
        message: "Unexpected error",
        error: { cause: { name: "Error", code: -32603, message: "secret" } },
      };
    },
  ],
  ["signature", async () => []],
  ["serialize", async () => [undefined as unknown as Uint8Array]],
  ["blockhash", async () => [envelope(5, 9, true)]],
  ["signers", async () => [envelope(6, 9, true).fill(5, 42, 74)]],
  ["signature", async () => [envelope(6, 0, true)]],
  ["signature", async () => [envelope(6)]],
] as const)(
  "stops at %s without retry, signed write or broadcast",
  async (stage, sign) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { session, wallet, writes } = setup(sign);
    try {
      await expect(session.commits.execute("one")).rejects.toThrow(
        "Nothing was submitted",
      );
      expect(warn).toHaveBeenCalledWith(
        "[Aomi] Solana signing failed",
        expect.objectContaining({ stage }),
      );
      if (stage === "wallet") {
        const log = JSON.stringify(warn.mock.calls);
        expect(log).toContain("WalletSignTransactionError");
        expect(log).toContain("-32603");
        expect(log).not.toMatch(/secret|Unexpected error/);
      }
      expect(writes).toEqual([{ kind: "renew", version: 5 }]);
      expect(wallet.signV1Transactions).toHaveBeenCalledOnce();
      expect(wallet.sendTransaction).not.toHaveBeenCalled();
    } finally {
      session.close();
    }
  },
);
