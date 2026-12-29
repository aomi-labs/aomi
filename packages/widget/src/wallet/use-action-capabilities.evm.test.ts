import type { CommitView } from "@aomi-labs/client";
import { renderHook } from "@testing-library/react";
import { base, mainnet } from "viem/chains";
import { expect, it, vi } from "vitest";
import { useCommitCapabilities } from "./use-action-capabilities";

const signer = "0x1111111111111111111111111111111111111111";
const kit = vi.hoisted(() => ({ identity: {}, wallets: [] }));
vi.mock("./context", () => ({ useAomiWalletKit: () => kit }));
vi.mock("@/lib/widget-storage", () => ({ useWidgetStorage: () => ({}) }));

/** The embedded Privy wallet: plain typed-data signing, no connector. */
function setup() {
  const switchChain = vi.fn(async () => undefined);
  const signTypedData = vi.fn(async () => ({ signature: "0xsigned" }));
  const signEvmTransaction = vi.fn(async () => "0xsigned");
  Object.assign(kit, {
    identity: { address: signer, chainId: mainnet.id },
    supportedNetworks: { evm: [mainnet, base], solana: [] },
    switchChain,
    signTypedData,
    signEvmTransaction,
  });
  const { result } = renderHook(useCommitCapabilities);
  return {
    sign: result.current.sign!,
    switchChain,
    signTypedData,
    signEvmTransaction,
  };
}

const commit = (chainId: number) =>
  ({
    chain_family: "evm",
    chain_ref: String(chainId),
    signer,
  }) as CommitView;

function typedMessage(chainId: number) {
  const typed_data = {
    domain: { name: "Exchange", version: "1", chainId },
    types: { Agent: [{ name: "source", type: "string" }] },
    primaryType: "Agent",
    message: { source: "a" },
  };
  return {
    kind: "evm_message" as const,
    chain_id: chainId,
    signer,
    digest: "0xdigest",
    message: { format: "typed_data" as const, typed_data },
  };
}

it("signs typed data for a chain the app doesn't list without switching", async () => {
  const { sign, switchChain, signTypedData } = setup();
  const payload = typedMessage(1337);
  await expect(sign(commit(1337), payload)).resolves.toEqual(["0xsigned"]);
  expect(switchChain).not.toHaveBeenCalled();
  expect(signTypedData).toHaveBeenCalledWith({
    typed_data: payload.message.typed_data,
    signer,
    chainId: 1337,
  });
});

it("switches to a listed chain before signing typed data", async () => {
  const { sign, switchChain, signTypedData } = setup();
  await sign(commit(base.id), typedMessage(base.id));
  expect(switchChain).toHaveBeenCalledWith(base.id);
  expect(switchChain.mock.invocationCallOrder[0]).toBeLessThan(
    signTypedData.mock.invocationCallOrder[0]!,
  );
});

it("refuses a transaction on a chain the app doesn't list", async () => {
  const { sign, switchChain, signEvmTransaction } = setup();
  await expect(
    sign(commit(1337), {
      kind: "evm_transaction",
      chain_id: 1337,
      signer,
      nonce: 0,
      transaction: {
        to: "0x2222222222222222222222222222222222222222",
        value: "0",
        data: "0x",
        gas_limit: 21_000,
        max_fee_per_gas: "2",
        max_priority_fee_per_gas: "1",
      },
    }),
  ).rejects.toThrow("The active wallet cannot switch to network 1337");
  expect(switchChain).not.toHaveBeenCalled();
  expect(signEvmTransaction).not.toHaveBeenCalled();
});
