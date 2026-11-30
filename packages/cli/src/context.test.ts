// @vitest-environment node
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RpcRequestError } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { beforeEach, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => {
  const path = `${process.env.TMPDIR ?? "/tmp"}/aomi-cli-context-test-${process.pid}`;
  process.env.AOMI_STATE_DIR = path;
  return path;
});

// No node is reached: only the account each transaction is sent from is kept.
const sentFrom = vi.hoisted(() => [] as string[]);
const send = vi.hoisted(() => ({
  transaction: async (): Promise<string> => "0xhash",
}));
const receipt = vi.hoisted(() => ({
  wait: async (): Promise<{ status: string }> => ({ status: "success" }),
}));
vi.mock("viem", async (original) => {
  const real = await original<typeof import("viem")>();
  return {
    ...real,
    createWalletClient: (
      config: Parameters<typeof real.createWalletClient>[0],
    ) =>
      Object.assign(real.createWalletClient(config), {
        prepareTransactionRequest: async (request: object) => request,
        signTransaction: async () => "0x02signed",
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

import { connect, policySigner, turnOptions } from "./context";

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

it("sends a policy transaction with the key the client was connected with, not one saved since", async () => {
  save(CHECKED);
  const aomi = await connect({ backendUrl: "https://aomi.chat" });
  const checked = privateKeyToAccount(CHECKED).address;
  expect(aomi.wallet?.evm?.address).toBe(checked);
  // `aomi wallets signer set` in another terminal, while the owner is asked.
  save(SAVED_LATER);
  const signer = policySigner(aomi, {});
  expect(signer.evmAddress).toBe(checked);
  expect(await signer.sendEvmTransaction!(TX)).toBe("0xhash");
  expect(sentFrom).toEqual([checked]);
});

it("answers the hash of a sent transaction whose receipt does not come, and refuses a reverted one by its hash", async () => {
  save(CHECKED);
  const signer = policySigner(
    await connect({ backendUrl: "https://aomi.chat" }),
    {},
  );
  const send = () => signer.sendEvmTransaction!(TX);
  const held = receipt.wait;
  try {
    receipt.wait = async () => {
      throw new Error("Timed out while waiting for transaction");
    };
    expect(await send()).toBe("0xhash");
    receipt.wait = async () => ({ status: "reverted" });
    // The SDK's error for a sent transaction, so `--json` names the hash.
    await expect(send()).rejects.toMatchObject({
      name: "AomiPolicySentError",
      transaction: "0xhash",
      message: "The transaction reverted: 0xhash",
    });
  } finally {
    receipt.wait = held;
  }
});

it("sends no policy transaction for an Aomi that is not production", async () => {
  save(CHECKED);
  const signer = policySigner(
    await connect({ backendUrl: "https://chat.example" }),
    {},
  );
  await expect(signer.sendEvmTransaction!(TX)).rejects.toThrow(
    "This Aomi is not production",
  );
  expect(sentFrom).toEqual([]);
});

it("keeps the RPC URL out of a failed policy send's error, and says a lost broadcast may have landed", async () => {
  save(CHECKED);
  const rpcUrl = "https://base.example/v2/secret-api-key";
  vi.stubGlobal("fetch", async () => ({
    json: async () => ({ result: "0x2105" }),
  }));
  const held = send.transaction;
  try {
    const signer = policySigner(
      await connect({ backendUrl: "https://aomi.chat" }),
      { rpcUrl },
    );
    const failed = async () => {
      const failure = await signer.sendEvmTransaction!(TX).catch(
        (error: Error) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      const { message } = failure as Error;
      expect(message).not.toContain("base.example");
      expect(message).not.toContain("secret-api-key");
      return message;
    };
    // viem names the URL it failed to reach; the bytes may have arrived.
    send.transaction = async () => {
      throw Object.assign(new Error(`HTTP request failed.\n\nURL: ${rpcUrl}`), {
        details: `fetch failed at ${rpcUrl}`,
      });
    };
    expect(await failed()).toMatch(
      /^Broadcast outcome unknown: .*Check the account before retrying$/su,
    );
    // The RPC answered with an error: it refused the transaction.
    send.transaction = async () => {
      throw new RpcRequestError({
        body: {},
        error: { code: -32000, message: "nonce too low" },
        url: rpcUrl,
      });
    };
    expect(await failed()).toMatch(/^Not sent: /);
  } finally {
    send.transaction = held;
    vi.unstubAllGlobals();
  }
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
