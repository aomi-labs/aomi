import { describe, expect, it, vi } from "vitest";
import { getAddress } from "viem";

import { walletCapabilities } from "./";

const signal = new AbortController().signal;

describe("walletCapabilities", () => {
  it("keeps raw wallet message consent signing available outside execution Actions", async () => {
    const signMessage = vi.fn().mockResolvedValue("0xconsent");
    const capability = walletCapabilities({ evm: {
      address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", chainId: 1, signMessage,
    } }).sign;
    await expect(capability!({
      type: "sign", requestId: "consent", chainFamily: "evm", executionKind: "message",
      signer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", chainId: 1,
      description: "Account consent", payloads: [{ kind: "evm_personal", message: "0x01" }],
    }, signal)).resolves.toEqual({ status: "signed", outputs: [{ id: "payload_1", signature: "0xconsent" }] });
    expect(signMessage).toHaveBeenCalledOnce();
  });

  it.each([[], ["durable-stage"]])(
    "refuses direct sends for durable references %j",
    async (commitStages) => {
      const switchChain = vi.fn();
      const sendCalls = vi.fn();
      const capability = walletCapabilities({
        evm: {
          address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          chainId: 10,
          switchChain,
          sendCalls,
        },
      }).execute_evm;
      await expect(
        capability!(
          { type: "execute_evm", commitStages, transactions: [] },
          signal,
        ),
      ).rejects.toThrow("Commit Service");
      expect(switchChain).not.toHaveBeenCalled();
      expect(sendCalls).not.toHaveBeenCalled();
    },
  );
  it("executes a complete EVM Action through the active wallet", async () => {
    const switchChain = vi.fn().mockResolvedValue(undefined);
    const sendCalls = vi.fn().mockResolvedValue({
      hashes: ["0xfirst", "0xsecond"],
    });
    const capability = walletCapabilities({
      evm: {
        address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        chainId: 10,
        switchChain,
        sendCalls,
      },
    }).execute_evm;

    await expect(
      capability!(
        {
          type: "execute_evm",
          transactions: [
            {
              chain_id: 1,
              from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              data: "0x01",
              value: "1",
              label: "First",
              kind: "call",
            },
            {
              chain_id: 1,
              from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              to: "0xcccccccccccccccccccccccccccccccccccccccc",
              data: "0x02",
              label: "Second",
              kind: "call",
            },
          ],
        },
        signal,
      ),
    ).resolves.toEqual({
      status: "submitted",
      legs: [
        { id: "leg_1", status: "submitted", transactionId: "0xfirst" },
        { id: "leg_2", status: "submitted", transactionId: "0xsecond" },
      ],
    });
    expect(switchChain).toHaveBeenCalledWith(1);
    expect(sendCalls).toHaveBeenCalledWith({
      chainId: 1,
      calls: [
        {
          to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          data: "0x01",
          value: "1",
        },
        {
          to: "0xcccccccccccccccccccccccccccccccccccccccc",
          data: "0x02",
          value: undefined,
        },
      ],
    });
  });

  it("normalizes the same EVM target bytes before invoking a wallet", async () => {
    const mixedCase = "0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa";
    const sendTransaction = vi.fn().mockResolvedValue("0xhash");
    const capability = walletCapabilities({
      evm: {
        address: "0x1111111111111111111111111111111111111111",
        chainId: 8453,
        sendTransaction,
      },
    }).execute_evm!;
    const request = {
      type: "execute_evm" as const,
      transactions: [
        {
          chain_id: 8453,
          from: "0x1111111111111111111111111111111111111111",
          to: mixedCase,
          data: "0x",
          label: "Transfer",
          kind: "call" as const,
        },
      ],
    };
    await capability(request, signal);
    expect(sendTransaction).toHaveBeenCalledWith({
      chainId: 8453,
      to: getAddress(mixedCase.toLowerCase()),
      data: "0x",
      value: undefined,
    });
    expect(request.transactions[0].to).toBe(mixedCase);

    await expect(
      capability(
        {
          ...request,
          transactions: [{ ...request.transactions[0], to: "0xNotAnAddress" }],
        },
        signal,
      ),
    ).rejects.toThrow();
    expect(sendTransaction).toHaveBeenCalledTimes(1);
  });

  it("returns an SVM signature for an operation and signed bytes otherwise", async () => {
    const signTransaction = vi.fn().mockResolvedValue({
      signature: "payer-signature",
      signedTransaction: "signed-transaction",
    });
    const capability = walletCapabilities({
      svm: { address: "payer", cluster: "devnet", signTransaction },
    }).sign;
    const request = {
      type: "sign" as const,
      requestId: "request-1",
      chainFamily: "svm" as const,
      executionKind: "transaction",
      signer: "payer",
      cluster: "devnet",
      description: "Sign transaction",
      payloads: [
        { kind: "svm_transaction" as const, transaction_base64: "unsigned" },
      ],
    };

    await expect(
      capability!({ ...request, operationId: "operation-1" }, signal),
    ).resolves.toEqual({
      status: "signed",
      outputs: [{ id: "payload_1", signature: "payer-signature" }],
    });
    await expect(capability!(request, signal)).resolves.toEqual({
      status: "signed",
      outputs: [
        {
          id: "payload_1",
          signedTransactionBase64: "signed-transaction",
        },
      ],
    });
  });

  describe("typed-data Actions on a chain the wallet has no network for", () => {
    const signer = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const typed = (chainId: number) => ({
      kind: "evm_typed_data" as const,
      typed_data: {
        domain: { name: "Exchange", chainId },
        types: { Agent: [{ name: "source", type: "string" }] },
        primaryType: "Agent",
        message: { source: "a" },
      },
    });
    const personal = { kind: "evm_personal" as const, message: "0x01" };
    const request = (
      chainId: number,
      payloads: (ReturnType<typeof typed> | typeof personal)[],
    ) => ({
      type: "sign" as const,
      requestId: "order",
      chainFamily: "evm" as const,
      executionKind: "message",
      signer,
      chainId,
      description: "Place an order",
      payloads,
    });
    const setup = () => {
      const switchChain = vi.fn(async (chainId: number) => {
        if (chainId !== 10) throw new Error(`cannot switch to ${chainId}`);
      });
      const signTypedData = vi.fn(async () => "0xtyped");
      const signMessage = vi.fn(async () => "0xpersonal");
      const wallet = {
        address: signer,
        chainId: 1,
        supportsChain: (chainId: number) => chainId === 1 || chainId === 10,
        switchChain,
        signTypedData,
        signMessage,
      };
      const { sign } = walletCapabilities({ evm: wallet });
      return { sign: sign!, switchChain, signTypedData, signMessage };
    };

    it("signs without switching", async () => {
      const { sign, switchChain, signTypedData } = setup();
      const payload = typed(1337);
      await expect(sign(request(1337, [payload]), signal)).resolves.toEqual({
        status: "signed",
        outputs: [{ id: "payload_1", signature: "0xtyped" }],
      });
      expect(switchChain).not.toHaveBeenCalled();
      expect(signTypedData).toHaveBeenCalledWith({
        typedData: payload.typed_data,
        chainId: 1337,
      });
    });

    it("still switches to a network the wallet has", async () => {
      const { sign, switchChain } = setup();
      await sign(request(10, [typed(10)]), signal);
      expect(switchChain).toHaveBeenCalledWith(10);
    });

    it.each([
      ["a personal message", [personal]],
      ["a personal message beside typed data", [typed(1337), personal]],
      ["a domain on another chain", [typed(1)]],
    ])("still fails for %s", async (_, payloads) => {
      const { sign, signTypedData, signMessage } = setup();
      await expect(sign(request(1337, payloads), signal)).rejects.toThrow(
        "cannot switch to 1337",
      );
      expect(signTypedData).not.toHaveBeenCalled();
      expect(signMessage).not.toHaveBeenCalled();
    });
  });
});
