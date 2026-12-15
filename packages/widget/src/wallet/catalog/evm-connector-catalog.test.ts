import { DEFAULT_EVM_CHAINS } from "@aomi-labs/client";
import { renderHook } from "@testing-library/react";
import { mainnet } from "viem/chains";
import { beforeEach, describe, expect, it, vi } from "vitest";

const init = vi.hoisted(() => vi.fn());
const sdkParameters = vi.hoisted(() => new Map<string, unknown>());

// Stand in for WalletConnect's provider import; the real connector logic stays.
vi.mock("wagmi/connectors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("wagmi/connectors")>();
  return {
    ...actual,
    coinbaseWallet: (
      parameters: Parameters<typeof actual.coinbaseWallet>[0],
    ) => {
      sdkParameters.set("coinbaseWallet", parameters);
      return actual.coinbaseWallet(parameters);
    },
    baseAccount: (parameters: Parameters<typeof actual.baseAccount>[0]) => {
      sdkParameters.set("baseAccount", parameters);
      return actual.baseAccount(parameters);
    },
    walletConnect: () =>
      actual.injected({
        target: () => ({
          id: "walletConnect",
          name: "WalletConnect",
          provider: init,
        }),
      }),
  };
});

import { parseRpcOverrides, useFullTestnet } from "../full-testnet-config";
import { createAomiEvmConfig, withRpcUrls } from "./evm-connector-catalog";

it("keeps local fork URLs ahead of host overrides in the wallet config", () => {
  const ids = [8453, 43114, 56, 999];
  const rpcMap = parseRpcOverrides(
    ids.map((id) => `${id}=http://localhost:8545/${id}`).join(","),
  );
  const { result } = renderHook(() =>
    useFullTestnet(DEFAULT_EVM_CHAINS, { rpcMap }),
  );
  const { routedChains, routedChainIds } = result.current;
  const config = createAomiEvmConfig({
    chains: withRpcUrls(
      routedChains,
      { 56: "https://rpc.example" },
      routedChainIds,
    ),
    wallets: ["metamask"],
    appName: "fork-routes",
  });
  for (const id of ids)
    expect(
      config.chains.find((chain) => chain.id === id)?.rpcUrls.default.http,
    ).toEqual([`http://localhost:8545/${id}`]);
  expect(config.chains[0]).toBe(DEFAULT_EVM_CHAINS[0]);
});

function walletConnectConnector(persistConnections: boolean, appName: string) {
  const config = createAomiEvmConfig({
    chains: [mainnet],
    wallets: ["walletconnect"],
    walletConnectProjectId: "test-project",
    persistConnections,
    appName,
  });
  const connector = config.connectors.find(
    (candidate) => candidate.id === "walletConnect",
  );
  if (!connector) throw new Error("WalletConnect connector missing");
  return { config, connector };
}

describe("deferred WalletConnect", () => {
  beforeEach(() => {
    init.mockReset();
    init.mockReturnValue({ on: vi.fn(), request: vi.fn() });
    localStorage.clear();
  });

  it("does not load the provider for a visitor with no WalletConnect session", async () => {
    const { connector } = walletConnectConnector(false, "guest");
    await expect(connector.getProvider()).rejects.toThrow();
    expect(await connector.isAuthorized()).toBe(false);
    expect(init).not.toHaveBeenCalled();
  });

  it("stays asleep after a WalletConnect disconnect left only the recent id", async () => {
    const { config, connector } = walletConnectConnector(true, "disconnected");
    await config.storage?.setItem("recentConnectorId", "walletConnect");
    await expect(connector.getProvider()).rejects.toThrow();
    expect(init).not.toHaveBeenCalled();
  });

  it("restores the provider when a WalletConnect connection is stored", async () => {
    const { config, connector } = walletConnectConnector(true, "returning");
    await config.storage?.setItem("store", {
      state: {
        connections: new Map([
          [
            connector.uid,
            {
              accounts: ["0x0000000000000000000000000000000000000001"],
              chainId: mainnet.id,
              connector: { id: "walletConnect" },
            },
          ],
        ]),
      },
    });
    await expect(connector.getProvider()).resolves.toBeDefined();
    expect(init).toHaveBeenCalled();
  });
});

describe("Coinbase SDK telemetry", () => {
  it("turns off the analytics script for Coinbase Wallet and Base Account", () => {
    sdkParameters.clear();
    createAomiEvmConfig({
      chains: [mainnet],
      wallets: ["coinbase"],
      includeBaseAccount: true,
      appName: "telemetry",
    });
    for (const connector of ["coinbaseWallet", "baseAccount"])
      expect(sdkParameters.get(connector)).toMatchObject({
        preference: { telemetry: false },
      });
  });
});
