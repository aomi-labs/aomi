import { describe, expect, it, vi } from "vitest";
import { getAddress } from "viem";
import { arbitrum } from "viem/chains";
import type { EvmWalletRuntime } from "@/wallet/runtime/evm/wallet-runtime";
import { buildEvmExecutionRuntime } from "./execution-runtime";

describe("buildEvmExecutionRuntime", () => {
  describe("prepared commit bundles", () => {
    const address = "0x2222222222222222222222222222222222222222";
    const bundle = {
      kind: "wallet_calls" as const,
      chain_id: arbitrum.id,
      signer: address,
      calls: [
        {
          to: "0x1111111111111111111111111111111111111111",
          value: "5",
          data: "0x12",
          gas_limit: 50_000,
        },
        {
          to: "0x3333333333333333333333333333333333333333",
          value: "0",
          data: "0x34",
          gas_limit: 60_000,
        },
      ],
    };
    let connectors = 0;
    const runtimeWith = (
      sendCallsSyncAsync: ReturnType<typeof vi.fn>,
      atomic = "supported",
      name = "MetaMask",
    ) => {
      const activeConnector = {
        id: "wallet",
        name,
        uid: `uid-${++connectors}`,
      };
      const switchChainAsync = vi.fn().mockResolvedValue(undefined);
      const sendTransactionAsync = vi.fn().mockResolvedValue("0xsingle");
      const evm = {
        activeConnector,
        activeEvmConnection: { address, chainId: 1 },
        capabilities: {
          [`eip155:${arbitrum.id}`]: { atomic: { status: atomic } },
        },
        chainsById: { [arbitrum.id]: arbitrum },
        getWalletClientFor: vi.fn(),
        sendCallsSyncAsync,
        sendTransactionAsync,
        switchChainAsync,
      } as unknown as EvmWalletRuntime;
      return {
        runtime: buildEvmExecutionRuntime(evm),
        activeConnector,
        switchChainAsync,
        sendTransactionAsync,
      };
    };

    it("sends every call in one atomic bundle and answers its receipt hashes", async () => {
      const sendCallsSyncAsync = vi
        .fn()
        .mockResolvedValue({ receipts: [{ transactionHash: "0xbundle" }] });
      const {
        runtime,
        activeConnector,
        switchChainAsync,
        sendTransactionAsync,
      } = runtimeWith(sendCallsSyncAsync);
      const phases: string[] = [];

      expect(runtime.supportsAtomicEvmBatch?.(arbitrum.id)).toBe(true);
      // A chain the wallet's answer left out gets no bundle.
      expect(runtime.supportsAtomicEvmBatch?.(1)).toBe(false);
      await expect(
        runtime.sendPreparedEvmCalls?.(bundle, (phase) => phases.push(phase)),
      ).resolves.toEqual(["0xbundle"]);

      expect(switchChainAsync).toHaveBeenCalledWith({
        chainId: arbitrum.id,
        connector: activeConnector,
      });
      expect(phases).toEqual(["switching_chain", "awaiting_wallet"]);
      expect(sendCallsSyncAsync).toHaveBeenCalledTimes(1);
      expect(sendCallsSyncAsync.mock.calls[0]![0]).toMatchObject({
        chainId: arbitrum.id,
        // The reviewed signer, not the connector's first account.
        account: bundle.signer,
        connector: activeConnector,
        calls: [
          { to: bundle.calls[0]!.to, value: BigInt(5), data: "0x12" },
          { to: bundle.calls[1]!.to, value: BigInt(0), data: "0x34" },
        ],
      });
      expect(sendTransactionAsync).not.toHaveBeenCalled();
    });

    it("does not offer bundles without atomic support, or to Rabby", () => {
      const { runtime } = runtimeWith(vi.fn(), "unsupported");
      expect(runtime.supportsAtomicEvmBatch?.(arbitrum.id)).toBe(false);
      const rabby = runtimeWith(vi.fn(), "supported", "Rabby Wallet").runtime;
      expect(rabby.supportsAtomicEvmBatch).toBeUndefined();
    });

    it("temporarily stops offering bundles after a clean refusal", async () => {
      const refusal = Object.assign(new Error("Atomicity not supported"), {
        code: 5760,
      });
      const { runtime, sendTransactionAsync } = runtimeWith(
        vi.fn().mockRejectedValue(refusal),
      );
      sendTransactionAsync
        .mockResolvedValueOnce("0xone")
        .mockResolvedValueOnce("0xtwo");
      const legs = { ...bundle, calls: [bundle.calls[0]!] };

      await expect(runtime.sendPreparedEvmCalls?.(legs)).resolves.toEqual([
        "0xone",
      ]);
      expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
      expect(runtime.supportsAtomicEvmBatch?.(arbitrum.id)).toBe(false);
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
      expect(runtime.supportsAtomicEvmBatch?.(arbitrum.id)).toBe(true);
      clock.mockRestore();
    });

    it("keeps the provider rejection code when the user declines the bundle", async () => {
      const declined = Object.assign(new Error("User rejected"), {
        code: 4001,
      });
      const { runtime, sendTransactionAsync } = runtimeWith(
        vi.fn().mockRejectedValue(declined),
      );

      const error = await runtime
        .sendPreparedEvmCalls?.(bundle)
        .catch((caught: unknown) => caught);
      expect((error as Error).cause).toBe(declined);
      expect(sendTransactionAsync).not.toHaveBeenCalled();
    });

    it("only recovers receipts from the selected account and chain", async () => {
      const getCallsStatus = vi
        .fn()
        .mockResolvedValueOnce({
          chainId: arbitrum.id,
          status: "pending",
          receipts: [],
        })
        .mockResolvedValueOnce({
          chainId: 1,
          status: "success",
          receipts: [{ transactionHash: "0xwrong" }],
        })
        .mockResolvedValueOnce({
          chainId: arbitrum.id,
          status: "success",
          receipts: [{ transactionHash: "0xverified" }],
        })
        .mockResolvedValue({
          status: "success",
          receipts: [{ transactionHash: "0xlegacy" }],
        });
      const getWalletClientFor = vi
        .fn()
        .mockResolvedValueOnce({
          account: { address: "0xother" },
          getCallsStatus,
        })
        .mockResolvedValue({ account: { address }, getCallsStatus });
      const runtime = buildEvmExecutionRuntime({
        activeConnector: { id: "io.metamask" },
        activeEvmConnection: { address, chainId: arbitrum.id },
        getWalletClientFor,
      } as unknown as EvmWalletRuntime);
      const check = () => runtime.getEvmCallsStatus!("batch", arbitrum.id);
      await expect(check()).rejects.toThrow(
        "Expected signing wallet is not active",
      );
      expect(getCallsStatus).not.toHaveBeenCalled();
      await expect(check()).resolves.toBeUndefined();
      await expect(check()).resolves.toBeUndefined();
      await expect(check()).resolves.toEqual(["0xverified"]);
      await expect(check()).resolves.toEqual(["0xlegacy"]);
      await expect(
        runtime.getEvmCallsStatus!("batch", 1),
      ).resolves.toBeUndefined();
      expect(getCallsStatus).toHaveBeenCalledWith({ id: "batch" });
    });

    it("deduplicates repeated atomic bundle receipt hashes and maps 400 off-chain failures", async () => {
      const getCallsStatus = vi
        .fn()
        .mockResolvedValueOnce({
          chainId: arbitrum.id,
          status: "success",
          receipts: [
            { transactionHash: "0xAbC" },
            { transactionHash: "0xabc" },
          ],
        })
        .mockResolvedValueOnce({
          chainId: arbitrum.id,
          status: "failure",
          statusCode: 400,
          receipts: [],
        });
      const runtime = buildEvmExecutionRuntime({
        activeConnector: { id: "io.metamask" },
        activeEvmConnection: { address, chainId: arbitrum.id },
        getWalletClientFor: vi
          .fn()
          .mockResolvedValue({ account: { address }, getCallsStatus }),
      } as unknown as EvmWalletRuntime);
      await expect(
        runtime.getEvmCallsStatus!("batch", arbitrum.id),
      ).resolves.toEqual(["0xAbC"]);
      await expect(
        runtime.getEvmCallsStatus!("batch", arbitrum.id),
      ).resolves.toEqual([]);
    });

    it("answers the hashes of a bundle that landed and reverted", async () => {
      const failed = Object.assign(new Error("Call bundle failed"), {
        name: "BundleFailedError",
        result: { receipts: [{ transactionHash: "0xreverted" }] },
      });
      const { runtime } = runtimeWith(vi.fn().mockRejectedValue(failed));
      await expect(runtime.sendPreparedEvmCalls?.(bundle)).resolves.toEqual([
        "0xreverted",
      ]);
    });
  });

  it("requires live MetaMask access before a send and allows the same review after unlocking", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const getAccounts = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["0xother"])
      .mockResolvedValueOnce([address]);
    const runtime = buildEvmExecutionRuntime({
      activeConnector: { id: "io.metamask", getAccounts },
      activeEvmConnection: { address, chainId: arbitrum.id },
      chainsById: { [arbitrum.id]: arbitrum },
      sendTransactionAsync: vi.fn(),
      sendCallsSyncAsync: vi.fn(),
    } as unknown as EvmWalletRuntime);
    const check = () =>
      runtime.preparePreparedEvmTransaction!({
        kind: "evm_transaction",
        signer: address,
        chain_id: arbitrum.id,
        nonce: 0,
        transaction: {
          to: address,
          value: "0",
          data: "0x",
          gas_limit: 21000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      });
    await expect(check()).rejects.toThrow("Unlock MetaMask");
    await expect(check()).rejects.toThrow("selected account");
    await expect(check()).resolves.toBeUndefined();
    vi.useFakeTimers();
    try {
      getAccounts.mockReturnValueOnce(new Promise(() => {}));
      const hung = expect(check()).rejects.toThrow("Unlock MetaMask");
      await vi.advanceTimersByTimeAsync(4000);
      await hung;
    } finally {
      vi.useRealTimers();
    }
  });

  describe("typed-message signing chain", () => {
    const signer = "0x2222222222222222222222222222222222222222";
    const payload = {
      kind: "evm_message" as const,
      chain_id: arbitrum.id,
      signer,
      digest: "reviewed",
      message: {
        format: "typed_data" as const,
        typed_data: {
          primaryType: "Authorization",
          domain: { chainId: arbitrum.id },
          types: {},
          message: {},
        },
      },
    };
    function setup(cached: number = arbitrum.id) {
      const connector = {
        id: "io.metamask",
        getChainId: vi.fn().mockResolvedValue(arbitrum.id),
        getAccounts: vi.fn().mockResolvedValue(["0xother", signer]),
      };
      const switchChainAsync = vi.fn().mockResolvedValue(undefined);
      const signTypedDataAsync = vi.fn().mockResolvedValue("0xsignature");
      const signMessageAsync = vi.fn().mockResolvedValue("0xpersonal");
      const runtime = buildEvmExecutionRuntime({
        activeConnector: connector,
        activeEvmConnection: { address: signer, chainId: cached },
        chainsById: { [arbitrum.id]: arbitrum },
        switchChainAsync,
        signTypedDataAsync,
        signMessageAsync,
      } as unknown as EvmWalletRuntime);
      return {
        connector,
        switchChainAsync,
        signTypedDataAsync,
        sign: runtime.signPreparedEvmMessage!,
      };
    }

    it("switches the pinned connector when the cached network is stale and verifies the owner before signing", async () => {
      const { connector, switchChainAsync, signTypedDataAsync, sign } = setup();
      connector.getChainId.mockResolvedValueOnce(1);
      await expect(sign(payload)).resolves.toBe("0xsignature");
      expect(switchChainAsync).toHaveBeenCalledOnce();
      expect(switchChainAsync).toHaveBeenCalledWith({
        chainId: arbitrum.id,
        connector,
      });
      expect(connector.getChainId).toHaveBeenCalledTimes(2);
      expect(connector.getAccounts.mock.invocationCallOrder[0]).toBeLessThan(
        signTypedDataAsync.mock.invocationCallOrder[0],
      );
      expect(signTypedDataAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          account: signer,
          connector,
          domain: payload.message.typed_data.domain,
        }),
      );
    });

    it("doesn't request another switch after the SDK already selected the network", async () => {
      const { connector, switchChainAsync, signTypedDataAsync, sign } =
        setup(1);
      await expect(sign(payload)).resolves.toBe("0xsignature");
      expect(switchChainAsync).not.toHaveBeenCalled();
      expect(signTypedDataAsync).toHaveBeenCalledOnce();
      connector.getChainId.mockResolvedValue(1);
      await expect(sign(payload)).rejects.toThrow("Switch your wallet");
      expect(switchChainAsync).not.toHaveBeenCalled();
      expect(signTypedDataAsync).toHaveBeenCalledOnce();
    });

    it("won't prompt for a signature if the switch didn't stick or the selected owner disappeared", async () => {
      const { connector, switchChainAsync, signTypedDataAsync, sign } = setup();
      connector.getChainId.mockResolvedValue(1);
      await expect(sign(payload)).rejects.toThrow("Switch your wallet");
      expect(switchChainAsync).toHaveBeenCalledOnce();
      connector.getChainId.mockResolvedValue(arbitrum.id);
      connector.getAccounts.mockResolvedValue(["0xother"]);
      await expect(sign(payload)).rejects.toThrow("selected account");
      expect(signTypedDataAsync).not.toHaveBeenCalled();
    });

    describe("on a domain chain with no configured network", () => {
      const domainOnly = (chainId: number) => ({
        ...payload,
        chain_id: 1337,
        message: {
          ...payload.message,
          typed_data: { ...payload.message.typed_data, domain: { chainId } },
        },
      });

      it("asks the wallet to sign without a switch, after checking the owner", async () => {
        const { connector, switchChainAsync, signTypedDataAsync, sign } =
          setup();
        await expect(sign(domainOnly(1337))).resolves.toBe("0xsignature");
        expect(switchChainAsync).not.toHaveBeenCalled();
        expect(connector.getAccounts).toHaveBeenCalledOnce();
        expect(signTypedDataAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            account: signer,
            connector,
            domain: { chainId: 1337 },
          }),
        );
      });

      it("reports the wallet's own refusal and can be asked again", async () => {
        const { signTypedDataAsync, sign } = setup();
        signTypedDataAsync.mockRejectedValueOnce(
          new Error(
            'Provided chainId "1337" must match the active chainId "42161"',
          ),
        );
        await expect(sign(domainOnly(1337))).rejects.toThrow(
          'Wallet signature request failed: Provided chainId "1337" must match the active chainId "42161"',
        );
        await expect(sign(domainOnly(1337))).resolves.toBe("0xsignature");
      });

      it("won't prompt when the domain names a different chain", async () => {
        const { signTypedDataAsync, sign } = setup();
        await expect(sign(domainOnly(arbitrum.id))).rejects.toThrow(
          "Switch your wallet",
        );
        expect(signTypedDataAsync).not.toHaveBeenCalled();
      });
    });

    it("leaves personal signing independent of the active chain", async () => {
      const { connector, switchChainAsync, sign } = setup(1);
      await expect(
        sign({ ...payload, message: { format: "personal", message: "hello" } }),
      ).resolves.toBe("0xpersonal");
      expect(connector.getChainId).not.toHaveBeenCalled();
      expect(switchChainAsync).not.toHaveBeenCalled();
    });
  });

  it("keeps prepared-send preflight local", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const switchChainAsync = vi.fn().mockResolvedValue(undefined);
    const getWalletClientFor = vi.fn();
    const activeConnector = {
      id: "wallet",
      getAccounts: vi.fn().mockResolvedValue([address]),
      getChainId: vi.fn().mockResolvedValue(arbitrum.id),
    };
    const evm = {
      activeConnector,
      activeEvmConnection: { address, chainId: 1 },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor,
      sendTransactionAsync: vi.fn().mockResolvedValue("0xhash"),
      switchChainAsync,
    } as unknown as EvmWalletRuntime;
    const payload = {
      kind: "evm_transaction" as const,
      chain_id: arbitrum.id,
      signer: address,
      nonce: 7,
      transaction: {
        to: "0x1111111111111111111111111111111111111111",
        value: "0",
        data: "0x",
        gas_limit: 21_000,
        max_fee_per_gas: "2",
        max_priority_fee_per_gas: "1",
      },
    };

    await expect(
      buildEvmExecutionRuntime(evm).preparePreparedEvmTransaction?.(payload),
    ).resolves.toBeUndefined();
    expect(activeConnector.getAccounts).not.toHaveBeenCalled();
    expect(activeConnector.getChainId).not.toHaveBeenCalled();
    expect(switchChainAsync).not.toHaveBeenCalled();
    expect(getWalletClientFor).not.toHaveBeenCalled();

    evm.activeEvmConnection = {
      address: "0x3333333333333333333333333333333333333333",
      chainId: 1,
    } as typeof evm.activeEvmConnection;
    await expect(
      buildEvmExecutionRuntime(evm).preparePreparedEvmTransaction?.(payload),
    ).rejects.toThrow("Expected signing wallet is not active");
  });

  it("switches the pinned connector only when invoking the wallet", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const activeConnector = {
      id: "wallet",
      getAccounts: vi.fn().mockResolvedValue([address]),
      getChainId: vi.fn().mockResolvedValue(1),
    };
    const switchChainAsync = vi.fn().mockResolvedValue(undefined);
    const sendTransactionAsync = vi.fn().mockResolvedValue("0xhash");
    const evm = {
      activeConnector,
      activeEvmConnection: { address, chainId: 1 },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendTransactionAsync,
      switchChainAsync,
    } as unknown as EvmWalletRuntime;

    const runtime = buildEvmExecutionRuntime(evm);
    const payload = {
      kind: "evm_transaction",
      chain_id: arbitrum.id,
      signer: address,
      nonce: 7,
      transaction: {
        to: "0x1111111111111111111111111111111111111111",
        value: "0",
        data: "0x",
        gas_limit: 21_000,
        max_fee_per_gas: "2",
        max_priority_fee_per_gas: "1",
      },
    } as const;
    await expect(
      runtime.preparePreparedEvmTransaction?.(payload),
    ).resolves.toBeUndefined();
    expect(switchChainAsync).not.toHaveBeenCalled();
    const phases: string[] = [];
    await runtime.sendPreparedEvmTransaction?.(payload, (phase) =>
      phases.push(phase),
    );
    expect(phases).toEqual(["switching_chain", "awaiting_wallet"]);
    expect(switchChainAsync.mock.invocationCallOrder[0]).toBeLessThan(
      sendTransactionAsync.mock.invocationCallOrder[0],
    );
    expect(switchChainAsync).toHaveBeenCalledWith({
      chainId: arbitrum.id,
      connector: activeConnector,
    });
  });

  it("reports a stale selected account before acquiring a wallet attempt", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const evm = {
      activeConnector: {
        id: "wallet",
        getAccounts: vi.fn().mockResolvedValue([]),
        getChainId: vi.fn().mockResolvedValue(arbitrum.id),
      },
      activeEvmConnection: {
        address: "0x3333333333333333333333333333333333333333",
        chainId: arbitrum.id,
      },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendTransactionAsync: vi.fn(),
    } as unknown as EvmWalletRuntime;

    await expect(
      buildEvmExecutionRuntime(evm).preparePreparedEvmTransaction?.({
        kind: "evm_transaction",
        chain_id: arbitrum.id,
        signer: address,
        nonce: 7,
        transaction: {
          to: "0x1111111111111111111111111111111111111111",
          value: "0",
          data: "0x",
          gas_limit: 21_000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      }),
    ).rejects.toThrow("Expected signing wallet is not active");
  });

  it("sends an external prepared transaction through the pinned connector", async () => {
    const address = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const sendTransactionAsync = vi.fn().mockResolvedValue("0xhash");
    const getWalletClientFor = vi.fn();
    const activeConnector = {
      id: "wallet",
      getAccounts: vi.fn().mockResolvedValue([address]),
      getChainId: vi.fn().mockResolvedValue(arbitrum.id),
    };
    const evm = {
      activeConnector,
      activeEvmConnection: { address, chainId: arbitrum.id },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor,
      sendTransactionAsync,
    } as unknown as EvmWalletRuntime;
    const runtime = buildEvmExecutionRuntime(evm);
    const payload = {
      kind: "evm_transaction" as const,
      chain_id: arbitrum.id,
      signer: address,
      nonce: 7,
      transaction: {
        to: "0x1111111111111111111111111111111111111111",
        value: "9",
        data: "0x1234",
        gas_limit: 25_000,
        max_fee_per_gas: "30",
        max_priority_fee_per_gas: "2",
      },
    };

    await expect(
      runtime.preparePreparedEvmTransaction?.(payload),
    ).resolves.toBeUndefined();
    evm.activeConnector = {
      id: "other-wallet",
      getAccounts: vi.fn(),
      getChainId: vi.fn(),
    } as unknown as typeof evm.activeConnector;
    await expect(runtime.sendPreparedEvmTransaction?.(payload)).resolves.toBe(
      "0xhash",
    );
    expect(getWalletClientFor).not.toHaveBeenCalled();
    expect(sendTransactionAsync).toHaveBeenCalledWith({
      account: address,
      chainId: arbitrum.id,
      connector: activeConnector,
      to: "0x1111111111111111111111111111111111111111",
      data: "0x1234",
      value: BigInt(9),
    });
    expect(sendTransactionAsync.mock.calls[0]?.[0]).not.toHaveProperty("nonce");
  });

  it("passes byte-equivalent targets to the browser provider and rejects malformed targets", async () => {
    const address = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const mixedCase = "0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa";
    const sendTransactionAsync = vi.fn().mockResolvedValue("0xhash");
    const evm = {
      activeConnector: { id: "wallet" },
      activeEvmConnection: { address, chainId: arbitrum.id },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendTransactionAsync,
    } as unknown as EvmWalletRuntime;
    const runtime = buildEvmExecutionRuntime(evm);
    const send = runtime.sendPreparedEvmTransaction!;
    const payload = {
      kind: "evm_transaction" as const,
      chain_id: arbitrum.id,
      signer: address,
      nonce: 7,
      transaction: {
        to: mixedCase,
        value: "0",
        data: "0x",
        gas_limit: 21_000,
        max_fee_per_gas: "2",
        max_priority_fee_per_gas: "1",
      },
    };
    await expect(
      runtime.preparePreparedEvmTransaction?.(payload),
    ).resolves.toBeUndefined();
    await send(payload);
    expect(sendTransactionAsync.mock.calls[0]?.[0].to).toBe(
      getAddress(mixedCase.toLowerCase()),
    );
    expect(payload.transaction.to).toBe(mixedCase);

    for (const invalid of ["0x1234", `0x${"g".repeat(40)}`]) {
      const malformed = {
        ...payload,
        transaction: { ...payload.transaction, to: invalid },
      };
      await expect(
        runtime.preparePreparedEvmTransaction?.(malformed),
      ).rejects.toThrow();
      await expect(send(malformed)).rejects.toThrow();
    }
    expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
  });

  it("rejects a stale selected account before sending", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const sendTransactionAsync = vi.fn();
    const evm = {
      activeConnector: { id: "wallet" },
      activeEvmConnection: {
        address: "0x3333333333333333333333333333333333333333",
        chainId: arbitrum.id,
      },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendTransactionAsync,
    } as unknown as EvmWalletRuntime;

    await expect(
      buildEvmExecutionRuntime(evm).sendPreparedEvmTransaction?.({
        kind: "evm_transaction",
        chain_id: arbitrum.id,
        signer: address,
        nonce: 7,
        transaction: {
          to: "0x1111111111111111111111111111111111111111",
          value: "0",
          data: "0x",
          gas_limit: 21_000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      }),
    ).rejects.toThrow("Expected signing wallet is not active");
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });

  it.each(["switch", "send"] as const)(
    "preserves an explicit wallet rejection during %s for commit recovery",
    async (operation) => {
      const address = "0x2222222222222222222222222222222222222222";
      const rejection = Object.assign(new Error("User rejected the request"), {
        code: 4001,
      });
      const sendTransactionAsync = vi.fn().mockResolvedValue("0xhash");
      const switchChainAsync = vi.fn().mockResolvedValue(undefined);
      (operation === "switch"
        ? switchChainAsync
        : sendTransactionAsync
      ).mockRejectedValue(rejection);
      const evm = {
        activeConnector: { id: "wallet" },
        activeEvmConnection: { address, chainId: 1 },
        chainsById: { [arbitrum.id]: arbitrum },
        sendTransactionAsync,
        switchChainAsync,
      } as unknown as EvmWalletRuntime;

      await expect(
        buildEvmExecutionRuntime(evm).sendPreparedEvmTransaction?.({
          kind: "evm_transaction",
          chain_id: arbitrum.id,
          signer: address,
          nonce: 7,
          transaction: {
            to: "0x1111111111111111111111111111111111111111",
            value: "0",
            data: "0x",
            gas_limit: 21_000,
            max_fee_per_gas: "2",
            max_priority_fee_per_gas: "1",
          },
        }),
      ).rejects.toMatchObject({ cause: rejection });
      expect(sendTransactionAsync).toHaveBeenCalledTimes(
        operation === "switch" ? 0 : 1,
      );
    },
  );

  it("keeps managed local-account prepared sends on their signing client", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const localAccount = { address, type: "local" as const };
    const sendTransaction = vi.fn().mockResolvedValue("0xhash");
    const sendTransactionAsync = vi.fn().mockResolvedValue("0xhash");
    const evm = {
      activeEvmConnection: { chainId: arbitrum.id },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendTransactionAsync,
      walletClient: {
        account: localAccount,
        getChainId: vi.fn().mockResolvedValue(arbitrum.id),
        sendTransaction,
      },
    } as unknown as EvmWalletRuntime;

    await expect(
      buildEvmExecutionRuntime(evm).sendPreparedEvmTransaction?.({
        kind: "evm_transaction",
        chain_id: arbitrum.id,
        signer: address,
        nonce: 7,
        transaction: {
          to: "0x1111111111111111111111111111111111111111",
          value: "0",
          data: "0x",
          gas_limit: 21_000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      }),
    ).resolves.toBe("0xhash");
    expect(sendTransaction).toHaveBeenCalledWith({
      account: localAccount,
      chain: arbitrum,
      type: "eip1559",
      to: "0x1111111111111111111111111111111111111111",
      data: "0x",
      value: BigInt(0),
      gas: BigInt(21_000),
      maxFeePerGas: BigInt(2),
      maxPriorityFeePerGas: BigInt(1),
    });
    expect(sendTransaction.mock.calls[0]?.[0]).not.toHaveProperty("nonce");
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });

  it("does not advertise prepared sends for embedded providers without a wallet client", () => {
    const evm = {
      chainsById: {},
      getWalletClientFor: vi.fn(),
      sendTransactionAsync: vi.fn(),
    } as unknown as EvmWalletRuntime;
    const runtime = buildEvmExecutionRuntime(evm);
    expect(runtime.preparePreparedEvmTransaction).toBeUndefined();
    expect(runtime.sendPreparedEvmTransaction).toBeUndefined();
  });

  it("pins typed-data signing to the selected address, not the connector's first account", async () => {
    const address = "0x2222222222222222222222222222222222222222";
    const signTypedDataAsync = vi.fn().mockResolvedValue("0xsignature");
    const evm = {
      activeConnector: { id: "privy" },
      activeEvmConnection: { address },
      signTypedDataAsync,
      chainsById: {},
    } as unknown as EvmWalletRuntime;
    await buildEvmExecutionRuntime(evm).signTypedData?.({
      typed_data: { primaryType: "Permit" },
    });
    expect(signTypedDataAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        account: address,
        connector: evm.activeConnector,
      }),
    );
  });

  it("does not switch again when the caller already selected the transaction chain", async () => {
    const sendTransactionAsync = vi.fn().mockResolvedValue("0x111");
    const switchChainAsync = vi.fn();
    const waitForTransactionReceipt = vi
      .fn()
      .mockResolvedValue({ status: "success" });
    const evm = {
      activeConnector: { id: "wallet" },
      activeEvmConnection: { chainId: 8453 },
      chainsById: { [arbitrum.id]: arbitrum },
      getWalletClientFor: vi.fn(),
      sendCallsSyncAsync: undefined,
      sendTransactionAsync,
      shouldUseExternalSigner: false,
      signMessageAsync: undefined,
      signTypedDataAsync: undefined,
      switchChainAsync,
      walletClient: undefined,
    } as unknown as EvmWalletRuntime;

    const runtime = buildEvmExecutionRuntime(evm, {
      waitForTransactionReceipt,
    });
    await runtime.sendTransaction?.(
      {
        to: "0x1111111111111111111111111111111111111111",
        value: "1",
        data: "0x",
        chainId: arbitrum.id,
      },
      { chainIdAlreadySelected: arbitrum.id },
    );

    expect(switchChainAsync).not.toHaveBeenCalled();
    expect(sendTransactionAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: arbitrum.id,
        connector: evm.activeConnector,
      }),
    );
  });

  it("routes plain-message signing through the selected account signer", async () => {
    const signMessageForAccount = vi.fn().mockResolvedValue("0xsignature");
    const signMessageAsync = vi.fn();
    const evm = {
      activeAccount: { id: "privy-account" },
      activeEvmConnection: { chainId: 1 },
      chainsById: {},
      getWalletClientFor: vi.fn(),
      sendCallsSyncAsync: undefined,
      sendTransactionAsync: undefined,
      shouldUseExternalSigner: false,
      signMessageAsync,
      signMessageForAccount,
      signTypedDataAsync: undefined,
      switchChainAsync: undefined,
      walletClient: undefined,
    } as unknown as EvmWalletRuntime;

    const runtime = buildEvmExecutionRuntime(evm);
    await expect(
      runtime.signMessage?.({
        non_typed_data: "AOMI_E2E_SAFE_SIGN",
        description: "Sign a harmless message",
      }),
    ).resolves.toEqual({ signature: "0xsignature" });

    expect(signMessageForAccount).toHaveBeenCalledWith({
      accountId: "privy-account",
      message: "AOMI_E2E_SAFE_SIGN",
      chainId: 1,
    });
    expect(signMessageAsync).not.toHaveBeenCalled();
  });
});
