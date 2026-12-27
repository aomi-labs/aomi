// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VerifiedProviderIdentity } from "./descriptor";

const queryMocks = vi.hoisted(() => ({
  createAomiUser: vi.fn(),
  findAomiUserById: vi.fn(),
  findSignalOwner: vi.fn(),
  lockIdentityResolutionKeys: vi.fn(),
  touchAomiUser: vi.fn(),
  upsertAuthIdentity: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock("../db/queries", () => queryMocks);

import {
  attachVerifiedProviderIdentityToUser,
  IdentityConflictError,
  resolveVerifiedProviderIdentity,
} from "../service/identity-resolution";

function identity(tenantId: string): VerifiedProviderIdentity {
  return {
    provider: "privy",
    issuerEnvironment: "privy:prod",
    tenantId,
    subject: "shared-subject",
    expiresAt: 2_000_000_000,
    walletAttestations: [],
    metadata: {},
  };
}

describe("tenant-scoped identity resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMocks.withTransaction.mockImplementation(async (fn) =>
      fn({ tx: true }),
    );
    queryMocks.findSignalOwner.mockResolvedValue(null);
    queryMocks.findAomiUserById.mockImplementation(async (id) => ({ id }));
    queryMocks.createAomiUser.mockResolvedValue({ id: "new-user" });
    queryMocks.upsertAuthIdentity.mockImplementation(async (input) => ({
      id: `${input.tenantId}-identity`,
      userId: input.userId,
      provider: input.provider,
      issuerEnvironment: input.issuerEnvironment,
      tenantId: input.tenantId,
      subject: input.subject,
    }));
  });

  it.each(["unconfigured", "unavailable"] as const)(
    "blocks new identities but allows subject recovery when lookup is %s",
    async (status) => {
      const input = {
        identity: identity("project-a"),
        nativeWalletLookup: status,
      };
      await expect(resolveVerifiedProviderIdentity(input)).rejects.toThrow(
        `provider_wallet_lookup_${status}`,
      );
      expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
      queryMocks.findSignalOwner.mockResolvedValue("existing");
      await expect(
        resolveVerifiedProviderIdentity(input),
      ).resolves.toMatchObject({ user: { id: "existing" } });
    },
  );

  it.each(["unconfigured", "unavailable"] as const)(
    "allows only conflict-free Privy social signup when lookup is %s",
    async (status) => {
      const email = "new@example.com";
      const social = { type: "google_oauth", email };
      const input = {
        identity: {
          ...identity("app"),
          provider: "privy",
          issuerEnvironment: "privy:prod",
          email: { value: email, verified: true },
          metadata: { linkedAccounts: [social] },
        },
        nativeWalletLookup: status,
        recoverySignals: [{ type: "email" as const, email }],
      };
      for (const metadata of [
        {},
        { linkedAccounts: [social, { type: "wallet" }] },
      ]) {
        await expect(
          resolveVerifiedProviderIdentity({
            ...input,
            identity: { ...input.identity, metadata },
          }),
        ).rejects.toThrow(`provider_wallet_lookup_${status}`);
      }
      await expect(
        resolveVerifiedProviderIdentity(input),
      ).resolves.toMatchObject({ created: true });
      queryMocks.findSignalOwner.mockImplementation(async (signal) =>
        signal.type === "email" ? "existing" : null,
      );
      await expect(
        resolveVerifiedProviderIdentity(input),
      ).rejects.toBeInstanceOf(IdentityConflictError);
      expect(queryMocks.createAomiUser).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects shared email as the only evidence for a new native provider subject", async () => {
    queryMocks.findSignalOwner.mockImplementation(async (signal) =>
      signal.type === "email" ||
      signal.type === "wallet" ||
      signal.provider === "better_auth"
        ? "existing"
        : null,
    );
    await expect(
      resolveVerifiedProviderIdentity({
        identity: identity("project-b"),
        nativeWalletLookup: "attested",
        recoverySignals: [
          { type: "email", email: "shared@example.com" },
          {
            type: "wallet",
            family: "evm",
            chainScope: null,
            normalizedAddress: "0x0000000000000000000000000000000000000001",
          },
          {
            type: "identity",
            provider: "better_auth",
            issuerEnvironment: "aomi",
            tenantId: "portal",
            subject: "by-email",
          },
        ],
      }),
    ).rejects.toMatchObject({ signalType: "email" });
    expect(queryMocks.upsertAuthIdentity).not.toHaveBeenCalled();
  });

  it("refuses an email-only match for widget exchange without a native lookup", async () => {
    const email = "shared@example.com";
    queryMocks.findSignalOwner.mockImplementation(async (signal) =>
      signal.type === "email" ? "existing" : null,
    );
    await expect(
      resolveVerifiedProviderIdentity({
        identity: {
          ...identity("project-b"),
          email: { value: email, verified: true },
        },
        recoverySignals: [{ type: "email", email }],
      }),
    ).rejects.toMatchObject({ signalType: "email" });
    expect(queryMocks.upsertAuthIdentity).not.toHaveBeenCalled();
    expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
  });

  it.each(["attested", undefined] as const)(
    "recovers an existing owner through the provider’s attested wallet (lookup %s)",
    async (nativeWalletLookup) => {
      const address = "0x0000000000000000000000000000000000000001";
      queryMocks.findSignalOwner.mockImplementation(async (signal) =>
        signal.type === "wallet" ? "existing" : null,
      );
      await expect(
        resolveVerifiedProviderIdentity({
          identity: {
            ...identity("project-b"),
            walletAttestations: [
              {
                provider: "privy",
                providerWalletId: "wallet",
                family: "evm",
                chainScope: null,
                address,
              },
            ],
          },
          nativeWalletLookup,
          recoverySignals: [
            {
              type: "wallet",
              family: "evm",
              chainScope: null,
              normalizedAddress: address,
            },
          ],
        }),
      ).resolves.toMatchObject({ user: { id: "existing" } });
      expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
    },
  );

  it("reuses an exact tenant identity", async () => {
    queryMocks.findSignalOwner.mockResolvedValue("user-a");
    const result = await resolveVerifiedProviderIdentity({
      identity: identity("project-a"),
    });

    expect(result).toMatchObject({ created: false, user: { id: "user-a" } });
    expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
  });

  it("creates once, records the exact credential, and preserves the new UUID", async () => {
    queryMocks.createAomiUser.mockResolvedValue({ id: "stable-user-id" });
    const result = await resolveVerifiedProviderIdentity({
      identity: identity("project-a"),
    });

    expect(result).toMatchObject({
      created: true,
      user: { id: "stable-user-id" },
      identity: { userId: "stable-user-id", tenantId: "project-a" },
    });
    expect(queryMocks.upsertAuthIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "stable-user-id" }),
    );
    expect(queryMocks.createAomiUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: undefined,
        displayName: undefined,
      }),
    );
  });

  it("does not overwrite an existing canonical profile from provider claims", async () => {
    queryMocks.findSignalOwner.mockResolvedValue("user-a");
    queryMocks.findAomiUserById.mockResolvedValue({
      id: "user-a",
      displayName: "Existing profile",
    });

    const result = await resolveVerifiedProviderIdentity({
      identity: {
        ...identity("project-a"),
        email: { value: "claimed@example.com", verified: true },
      },
      displayName: "Claimed profile",
    });

    expect(result.user).toEqual({
      id: "user-a",
      displayName: "Existing profile",
    });
    expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
    expect(queryMocks.touchAomiUser).toHaveBeenCalledWith("user-a", {
      tx: true,
    });
  });

  it("fails closed when verified signals point to different owners", async () => {
    queryMocks.findSignalOwner.mockImplementation(async (signal) =>
      signal.type === "wallet" ? "user-b" : "user-a",
    );

    await expect(
      resolveVerifiedProviderIdentity({
        identity: identity("project-b"),
        recoverySignals: [
          {
            type: "wallet",
            family: "evm",
            normalizedAddress: "0x0000000000000000000000000000000000000001",
            chainScope: null,
          },
        ],
      }),
    ).rejects.toEqual(
      new IdentityConflictError(["user-a", "user-b"], "wallet"),
    );
    expect(queryMocks.createAomiUser).not.toHaveBeenCalled();
  });

  it("rejects authenticated linking when another user owns the subject", async () => {
    queryMocks.findSignalOwner.mockResolvedValue("user-a");
    await expect(
      attachVerifiedProviderIdentityToUser({
        userId: "user-b",
        identity: identity("project-b"),
      }),
    ).rejects.toBeInstanceOf(IdentityConflictError);
  });

  it("does not attach any identity when a recovery wallet belongs to another user", async () => {
    queryMocks.findSignalOwner.mockImplementation(async (signal) =>
      signal.type === "wallet" ? "user-b" : "user-a",
    );
    const onAttached = vi.fn();

    await expect(
      attachVerifiedProviderIdentityToUser({
        userId: "user-a",
        identity: identity("project-a"),
        recoverySignals: [
          {
            type: "wallet",
            family: "evm",
            normalizedAddress: "0x0000000000000000000000000000000000000001",
            chainScope: null,
          },
        ],
        onAttached,
      }),
    ).rejects.toEqual(
      new IdentityConflictError(
        ["user-a", "user-b"],
        "wallet",
        {
          type: "wallet",
          family: "evm",
          normalizedAddress: "0x0000000000000000000000000000000000000001",
          chainScope: null,
        },
        "user-b",
      ),
    );
    expect(queryMocks.upsertAuthIdentity).not.toHaveBeenCalled();
    expect(onAttached).not.toHaveBeenCalled();
  });

  it("locks the exact key before querying and retries a uniqueness race", async () => {
    const race = Object.assign(new Error("unique race"), { code: "23505" });
    queryMocks.withTransaction
      .mockRejectedValueOnce(race)
      .mockImplementation(async (fn) => fn({ tx: true }));

    await expect(
      resolveVerifiedProviderIdentity({
        identity: identity("project-a"),
      }),
    ).resolves.toMatchObject({ user: { id: "new-user" } });

    expect(queryMocks.withTransaction).toHaveBeenCalledTimes(2);
    expect(queryMocks.lockIdentityResolutionKeys).toHaveBeenCalledWith(
      [expect.stringContaining("aomi-provider-exact")],
      { tx: true },
    );
    const lockKeys = queryMocks.lockIdentityResolutionKeys.mock.calls[0]?.[0];
    expect(lockKeys).toEqual(expect.arrayContaining([expect.any(String)]));
    expect(lockKeys.every((key: string) => !key.includes("\u0000"))).toBe(true);
    expect(
      queryMocks.lockIdentityResolutionKeys.mock.invocationCallOrder[0],
    ).toBeLessThan(queryMocks.findSignalOwner.mock.invocationCallOrder[0]!);
  });
});
