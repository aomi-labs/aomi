// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import {
  providerSessionUserSeed,
  verifyProviderCredential,
} from "./account-credentials";
import { privyTokenWalletAttestations } from "./wallet-attestation";

describe("verifyProviderCredential", () => {
  it("accepts a Privy provider verifier override", async () => {
    const verifier = vi.fn(async () => ({
      provider: "privy",
      walletAttestationProvider: "privy",
      token: {
        subject: "did:privy:user-1",
        expiresAt: 4_102_444_800,
        email: "privy@example.com",
        emailVerified: true,
        displayLabel: "Privy Person",
        providerMetadata: { source: "test" },
      },
    }));

    const result = await verifyProviderCredential(
      {
        provider: "privy",
        providerToken: "privy-token",
      },
      { verifiers: { privy: verifier } },
    );

    expect(verifier).toHaveBeenCalledWith({
      provider: "privy",
      tokenKind: undefined,
      providerToken: "privy-token",
    });
    expect(result).toEqual({
      provider: "privy",
      walletAttestationProvider: "privy",
      token: {
        subject: "did:privy:user-1",
        expiresAt: 4_102_444_800,
        email: "privy@example.com",
        emailVerified: true,
        displayLabel: "Privy Person",
        providerMetadata: { source: "test" },
      },
    });
  });

  it("no longer accepts a Para credential", async () => {
    await expect(
      verifyProviderCredential({ provider: "para", providerToken: "token" }),
    ).rejects.toThrow("Unsupported account credential provider: para");
  });
});

describe("token wallet attestations", () => {
  it("only trusts clearly embedded Privy wallet rows from token metadata", () => {
    expect(
      privyTokenWalletAttestations([
        {
          id: "embedded-evm",
          type: "wallet",
          wallet_client_type: "privy",
          chain_type: "ethereum",
          address: "0x1111111111111111111111111111111111111111",
        },
        {
          id: "external-evm",
          type: "wallet",
          wallet_client_type: "metamask",
          chain_type: "ethereum",
          address: "0x2222222222222222222222222222222222222222",
        },
      ]),
    ).toEqual([
      {
        provider: "privy",
        providerWalletId: "embedded-evm",
        family: "evm",
        address: "0x1111111111111111111111111111111111111111",
        chainScope: null,
      },
    ]);
  });
});

describe("providerSessionUserSeed", () => {
  it("uses verified provider email for BetterAuth session lookup", () => {
    expect(
      providerSessionUserSeed({
        provider: "privy",
        walletAttestationProvider: "privy",
        token: {
          subject: "did:privy:user-1",
          expiresAt: 4_102_444_800,
          email: "person@example.com",
          emailVerified: true,
          providerMetadata: {},
        },
      }),
    ).toEqual({
      email: "person@example.com",
      emailVerified: true,
      name: "person@example.com",
      label: "person@example.com",
    });
  });

  it("uses a provider-subject email when provider email is unverified", () => {
    expect(
      providerSessionUserSeed({
        provider: "privy",
        walletAttestationProvider: "privy",
        token: {
          subject: "privy:user/123",
          expiresAt: 4_102_444_800,
          email: "claimed@example.com",
          emailVerified: false,
          providerMetadata: {},
        },
      }),
    ).toEqual({
      email: "privy-privy_user_123@auth.aomi.local",
      emailVerified: false,
      name: "Aomi user",
    });
  });

  it("uses provider display label for synthetic-email BetterAuth users", () => {
    expect(
      providerSessionUserSeed({
        provider: "privy",
        walletAttestationProvider: "privy",
        token: {
          subject: "did:privy:user-1",
          expiresAt: 4_102_444_800,
          displayLabel: "alice",
          providerMetadata: {},
        },
      }),
    ).toEqual({
      email: "privy-did_privy_user-1@auth.aomi.local",
      emailVerified: false,
      name: "alice",
      label: "alice",
    });
  });
});
