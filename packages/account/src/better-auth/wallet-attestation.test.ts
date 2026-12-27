// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountAuthEnv } from "./env";
import { createDefaultWalletAttesters } from "../providers/default-wallet-attesters";
import {
  type AttestedWallet,
  type WalletAttesterRegistry,
} from "../providers/wallet-attestation";
import {
  fetchAttestedProviderWallets,
  mergeProviderWalletAttestations,
  resolveAttestedProviderWallets,
} from "../service/account-service";
import { setAccountInternalFailureObserver } from "../observability";

const EVM = "0x1111111111111111111111111111111111111111";
const EVM2 = "0x2222222222222222222222222222222222222222";
const SOL = "53GfEkka7UYR9KsM6ePWSNfbW678grShT41uZMjXAvoL";

const baseEnv: AccountAuthEnv = {
  clientIpHeader: null,
  betterAuthSecret: "secret",
  betterAuthUrl: "http://localhost:3001",
  databaseUrl: "postgresql://postgres:postgres@localhost:5432/aomi",
  siweDomain: "localhost:3001",
  trustedOrigins: ["http://localhost:3001"],
};

describe("fetchAttestedProviderWallets", () => {
  afterEach(() => setAccountInternalFailureObserver(undefined));

  it("fetches wallets from a provider registry", async () => {
    const wallets: AttestedWallet[] = [
      {
        provider: "custom",
        providerWalletId: "w-1",
        family: "evm",
        address: EVM,
        chainScope: null,
      },
    ];
    const attester = vi.fn(async () => wallets);

    const result = await fetchAttestedProviderWallets({
      provider: "custom",
      subject: "provider-user",
      email: "user@example.com",
      attesters: { custom: attester },
    });

    expect(result).toEqual(wallets);
    expect(attester).toHaveBeenCalledWith({
      subject: "provider-user",
      email: "user@example.com",
    });
  });

  it("returns null when no attester is registered", async () => {
    await expect(
      fetchAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters: {},
      }),
    ).resolves.toBeNull();
  });

  it("observes the original error and returns null when the provider fetch fails", async () => {
    const error = new Error("provider down");
    const observer = vi.fn();
    setAccountInternalFailureObserver(observer);
    const attesters: WalletAttesterRegistry = {
      custom: async () => {
        throw error;
      },
    };

    await expect(
      fetchAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters,
      }),
    ).resolves.toBeNull();
    expect(observer).toHaveBeenCalledWith({ kind: "provider_wallets", error });
  });

  it("preserves an explicitly supplied diagnostic logger", async () => {
    const error = new Error("provider down");
    const logger = { warn: vi.fn() };

    await fetchAttestedProviderWallets({
      provider: "custom",
      subject: "provider-user",
      attesters: {
        custom: async () => {
          throw error;
        },
      },
      logger,
    });

    expect(logger.warn).toHaveBeenCalledWith(
      "syncProviderWallets: failed to list custom wallets for provider-user",
      error,
    );
  });
});

describe("resolveAttestedProviderWallets", () => {
  afterEach(() => setAccountInternalFailureObserver(undefined));

  const wallets: AttestedWallet[] = [
    {
      provider: "custom",
      providerWalletId: "w-1",
      family: "evm",
      address: EVM,
      chainScope: null,
    },
  ];

  it("reports what the provider attested", async () => {
    await expect(
      resolveAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters: { custom: async () => wallets },
      }),
    ).resolves.toEqual({ status: "attested", wallets });
  });

  // "the provider says this user owns no embedded wallet" is an answer, and a
  // caller that requires a hosted wallet must be able to tell it apart from
  // "we never got an answer" — the two collapse to `null` in the legacy
  // `fetchAttestedProviderWallets` contract.
  it("keeps an empty attestation distinct from no answer", async () => {
    await expect(
      resolveAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters: { custom: async () => [] },
      }),
    ).resolves.toEqual({ status: "attested", wallets: [] });

    await expect(
      resolveAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters: {},
      }),
    ).resolves.toEqual({ status: "unconfigured" });
  });

  it("reports a failed provider fetch as unavailable and observes it", async () => {
    const error = new Error("provider down");
    const observer = vi.fn();
    setAccountInternalFailureObserver(observer);

    await expect(
      resolveAttestedProviderWallets({
        provider: "custom",
        subject: "provider-user",
        attesters: {
          custom: async () => {
            throw error;
          },
        },
      }),
    ).resolves.toEqual({ status: "unavailable", error });
    expect(observer).toHaveBeenCalledWith({ kind: "provider_wallets", error });
  });
});

describe("mergeProviderWalletAttestations", () => {
  it("keeps provider API rows and fills missing token-attested wallets", () => {
    expect(
      mergeProviderWalletAttestations(
        [
          {
            provider: "privy",
            providerWalletId: "api-evm",
            family: "evm",
            address: EVM,
            chainScope: null,
          },
        ],
        [
          {
            provider: "privy",
            providerWalletId: "token-evm",
            family: "evm",
            address: `0x${EVM.slice(2).toUpperCase()}`,
            chainScope: null,
          },
          {
            provider: "privy",
            providerWalletId: "token-svm",
            family: "svm",
            address: SOL,
            chainScope: null,
          },
          {
            provider: "privy",
            providerWalletId: "token-evm-2",
            family: "evm",
            address: EVM2,
            chainScope: null,
          },
        ],
      ),
    ).toEqual([
      {
        provider: "privy",
        providerWalletId: "api-evm",
        family: "evm",
        address: EVM,
        chainScope: null,
      },
      {
        provider: "privy",
        providerWalletId: "token-svm",
        family: "svm",
        address: SOL,
        chainScope: null,
      },
      {
        provider: "privy",
        providerWalletId: "token-evm-2",
        family: "evm",
        address: EVM2,
        chainScope: null,
      },
    ]);
  });
});

describe("createDefaultWalletAttesters", () => {
  it("only registers providers with server credentials", () => {
    expect(createDefaultWalletAttesters(baseEnv)).toEqual({});

    const privy = createDefaultWalletAttesters({
      ...baseEnv,
      privyAppId: "privy-app",
      privyAppSecret: "privy-secret",
    });
    expect(privy.privy).toEqual(expect.any(Function));
  });
});
