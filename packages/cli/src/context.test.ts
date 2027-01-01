// @vitest-environment node
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import bs58 from "bs58";
import { HttpRequestError, keccak256, RpcRequestError } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { beforeEach, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => {
  const path = `${process.env.TMPDIR ?? "/tmp"}/aomi-cli-context-test-${process.pid}`;
  process.env.AOMI_STATE_DIR = path;
  return path;
});

const SIGNED = "0x02f8abcdef";

// No node is reached: only the account each transaction is sent from is kept.
const sentFrom = vi.hoisted(() => [] as string[]);
const send = vi.hoisted(() => ({
  transaction: async (): Promise<string> => "0xhash",
}));
const chainLookup = vi.hoisted(() => ({
  answer: async (): Promise<number> => 8453,
}));
const receipt = vi.hoisted(() => ({
  wait: async (): Promise<{ status: string }> => ({ status: "success" }),
}));
// A local Solana key signs for real; only its broadcast is replaced.
const solanaSend = vi.hoisted(() => ({
  transaction: async (): Promise<string> => "signature",
}));
vi.mock("@aomi-labs/client/solana", async (original) => {
  const real = await original<typeof import("@aomi-labs/client/solana")>();
  return {
    ...real,
    solanaSigner: (...args: Parameters<typeof real.solanaSigner>) => ({
      ...real.solanaSigner(...args),
      broadcastTransaction: () => solanaSend.transaction(),
    }),
  };
});
vi.mock("viem", async (original) => {
  const real = await original<typeof import("viem")>();
  return {
    ...real,
    createWalletClient: (
      config: Parameters<typeof real.createWalletClient>[0],
    ) =>
      Object.assign(real.createWalletClient(config), {
        getChainId: () => chainLookup.answer(),
        prepareTransactionRequest: async (request: object) => request,
        signTransaction: async () => SIGNED,
        sendRawTransaction: async () => {
          sentFrom.push((config.account as { address: string }).address);
          return send.transaction();
        },
      }),
    createPublicClient: () => ({
      waitForTransactionReceipt: () => receipt.wait(),
    }),
  };
});

import { PACKAGE_EVM_CHAINS, type CommitRefView } from "@aomi-labs/client";
import { connect, endWithReader, rpcReady, turnOptions } from "./context";

const CHECKED =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const SAVED_LATER =
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba";
const TX = {
  chainId: 8453,
  to: "0xdb9b1e94b5b69df7e401ddbede43491141047db3",
  data: "0x",
  value: "0x0",
};
const save = (evmKey: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "cli.json"), JSON.stringify({ evmKey }));
};

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  sentFrom.length = 0;
  delete process.env.AOMI_PRIVATE_KEY;
});

it("prefers saved OAuth only for code mode and keeps the signer", async () => {
  const backendUrl = "https://aomi.chat";
  mkdirSync(dir, { recursive: true });
  const grant = {
    issuer: backendUrl + "/api/auth",
    resource: backendUrl + "/v1",
  };
  writeFileSync(join(dir, "grants.json"), JSON.stringify([grant]));
  const flags = { backendUrl, privateKey: CHECKED };
  const client = await connect({ ...flags, codeMode: true });
  expect(client.auth.mode).toBe("oauth");
  expect(client.wallet?.evm?.address).toBe(
    privateKeyToAccount(CHECKED).address,
  );
  expect((await connect(flags)).auth.mode).toBe("wallet");
});

it("tells the backend a local Solana key signs v1, so a large move fits one transaction", async () => {
  mkdirSync(dir, { recursive: true });
  // A throwaway keypair: the 64-byte secret as a JSON byte array.
  const { Keypair } = await import("@solana/web3.js");
  const svmKey = JSON.stringify(Array.from(Keypair.generate().secretKey));
  writeFileSync(join(dir, "cli.json"), JSON.stringify({ svmKey }));
  const aomi = await connect({ backendUrl: "https://chat.example" });
  const { svm } = turnOptions(aomi, { svmKey }).userState as {
    svm: { capabilities?: string[] };
  };
  expect(svm.capabilities).toEqual(["can_sign_v1_transaction"]);
});

/** A wallet-broadcast commit on `chain_family`/`chain_ref`, as far as
 * `rpcReady` reads it. */
const walletCommit = (chain_family: string, chain_ref: string) =>
  ({ broadcaster: "wallet", chain_family, chain_ref }) as CommitRefView;

it("reports a failed chain lookup before an EVM commit's broadcast as not sent, and any failed send as outcome unknown", async () => {
  save(CHECKED);
  const aomi = await connect({ backendUrl: "https://aomi.chat" });
  await rpcReady(aomi, {}, walletCommit("evm", "8453"));
  const held = chainLookup.answer;
  const sendHeld = send.transaction;
  try {
    chainLookup.answer = async () => {
      throw new Error("fetch failed");
    };
    await expect(
      aomi.wallet!.evm!.broadcastTransaction!(SIGNED, 8453),
    ).rejects.toThrow(/^Not sent: /);
    chainLookup.answer = async () => 1;
    await expect(
      aomi.wallet!.evm!.broadcastTransaction!(SIGNED, 8453),
    ).rejects.toThrow(/^Not sent: /);
    expect(sentFrom).toEqual([]);
    chainLookup.answer = held;
    expect(await aomi.wallet!.evm!.broadcastTransaction!(SIGNED, 8453)).toBe(
      "0xhash",
    );
    send.transaction = async () => {
      throw new RpcRequestError({
        body: {},
        error: { code: -32000, message: "insufficient funds" },
        url: "https://base.example",
      });
    };
    await expect(
      aomi.wallet!.evm!.broadcastTransaction!(SIGNED, 8453),
    ).rejects.toThrow(
      `Broadcast outcome unknown: RpcRequestError -32000. Look up ${keccak256(SIGNED)} before retrying`,
    );
  } finally {
    chainLookup.answer = held;
    send.transaction = sendHeld;
  }
});

it("checks a custom Solana RPC knows a v1 transaction's block before broadcasting it", async () => {
  const { Keypair } = await import("@solana/web3.js");
  const owner = Keypair.generate();
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "cli.json"),
    JSON.stringify({ svmKey: JSON.stringify(Array.from(owner.secretKey)) }),
  );
  const blockhash = Keypair.generate().publicKey.toBytes();
  // v1: 0x81, header (one signer), config mask, blockhash, no instructions,
  // one address, then the signer's signature.
  const signed = Buffer.concat([
    Buffer.from([0x81, 1, 0, 0, 0, 0, 0, 0]),
    blockhash,
    Buffer.from([0, 1]),
    owner.publicKey.toBytes(),
    Buffer.alloc(64, 7),
  ]).toString("base64");
  const asked: unknown[] = [];
  let known = false;
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
    asked.push(JSON.parse(init.body).params[0]);
    return { json: async () => ({ result: { value: known } }) };
  });
  const broadcasts: number[] = [];
  const held = solanaSend.transaction;
  try {
    solanaSend.transaction = async () => {
      broadcasts.push(1);
      return "signature";
    };
    const aomi = await connect({ backendUrl: "https://aomi.chat" });
    await rpcReady(
      aomi,
      { rpcUrl: "https://solana.example/key" },
      walletCommit("svm", "mainnet-beta"),
    );
    const broadcast = () =>
      aomi.wallet!.svm!.broadcastTransaction!(signed, "mainnet-beta");
    await expect(broadcast()).rejects.toThrow(
      /^Not sent: the RPC doesn't know the block/,
    );
    expect(asked).toEqual([bs58.encode(blockhash)]);
    expect(broadcasts).toEqual([]);
    known = true;
    expect(await broadcast()).toBe("signature");
    const { SendTransactionError } = await import("@solana/web3.js");
    solanaSend.transaction = async () => {
      throw new SendTransactionError({
        action: "simulate",
        signature: "",
        transactionMessage:
          "Transaction simulation failed: Blockhash not found",
      });
    };
    await expect(broadcast()).rejects.toThrow(
      `Broadcast outcome unknown: SendTransactionError. Look up ${bs58.encode(Buffer.alloc(64, 7))} before retrying`,
    );
  } finally {
    solanaSend.transaction = held;
    vi.unstubAllGlobals();
  }
});

it("pins the package vocabulary's EVM words to their chain IDs", () => {
  expect(Object.fromEntries(PACKAGE_EVM_CHAINS)).toEqual({
    ethereum: 1,
    sepolia: 11155111,
    arbitrum: 42161,
    "arbitrum-sepolia": 421614,
    optimism: 10,
    polygon: 137,
    base: 8453,
    "base-sepolia": 84532,
    megaeth: 4326,
    robinhood: 4663,
    "robinhood-testnet": 46630,
    monad: 143,
    "monad-testnet": 10143,
    arc: 5042,
    "arc-testnet": 5042002,
    "unifi-testnet": 2092151908,
    bsc: 56,
    gnosis: 100,
    unichain: 130,
    "zksync-era": 324,
    worldchain: 480,
    stable: 988,
    hyperevm: 999,
    plasma: 9745,
    tempo: 4217,
    avalanche: 43114,
    katana: 747474,
  });
});

it("ends quietly when the reader of its output goes away", () => {
  const output = new EventEmitter();
  const exit = vi.fn();
  endWithReader(output, exit);
  output.emit("error", Object.assign(new Error("write"), { code: "EPIPE" }));
  expect(exit).toHaveBeenCalledWith(0);
  const full = Object.assign(new Error("full"), { code: "ENOSPC" });
  expect(() => output.emit("error", full)).toThrow("full");
});
