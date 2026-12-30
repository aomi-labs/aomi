import { describe, expect, it, vi } from "vitest";
import { AomiApiError } from "../api-error";
import { removeVaultRole, withdrawFromVault } from "./agent-wallet-vault";
import { parseAgentWallets, parseAgentWalletBalances } from "./agent-wallets";
import { AomiPolicySentError } from "./policy-enforce";

const vault = { family: "svm" as const, address: "SwigV1", owner: "Owner1" };
const action = {
  kind: "transaction",
  network: "solana:mainnet-beta",
  unsigned_base64: "AQAB",
};
const max = { vault, assets: [{ token: "native", amount: "max" }] };
const exact = [{ token: "native", amount: "1.5" }];
const fast = { retryDelayMs: 0 };
const owner = () => ({
  solanaAddress: vault.owner,
  sendSolanaTransaction: vi.fn(async (_: object) => "5ig"),
});
const backend = (
  prepared: object,
  confirm = async (): Promise<unknown> => ({}),
) =>
  vi.fn(async (_action: string, step: string, _body: object) =>
    step === "prepare" ? prepared : confirm(),
  );
const unsettled = () =>
  new AomiApiError(409, "chain_not_settled", "Not there yet");

describe("a vault, by its owner", () => {
  it("withdraws: prepare, the owner's wallet sends, confirm with the exact amounts, again until the chain shows it", async () => {
    const signer = owner();
    let left = 2;
    const step = backend({ action, assets: exact }, async () => {
      if (left-- > 0) throw unsettled();
      return { confirmed: true };
    });
    expect(await withdrawFromVault(step, max, signer, fast)).toEqual({
      transaction: "5ig",
    });
    expect(signer.sendSolanaTransaction).toHaveBeenCalledExactlyOnceWith({
      unsignedBase64: "AQAB",
      cluster: "solana:mainnet",
      description: "Withdraw from your vault",
    });
    const confirmed = {
      vault: "SwigV1",
      assets: exact,
      signature: "5ig",
    };
    expect(step.mock.calls).toEqual([
      ["withdraw", "prepare", { vault: "SwigV1", assets: max.assets }],
      ["withdraw", "confirm", confirmed],
      ["withdraw", "confirm", confirmed],
      ["withdraw", "confirm", confirmed],
    ]);
  });

  it("asks nothing of the backend or the wallet when another wallet is connected", async () => {
    const signer = { ...owner(), solanaAddress: "Someone" };
    const step = backend({ action, assets: exact });
    await expect(withdrawFromVault(step, max, signer, fast)).rejects.toThrow(
      "Sign this with the wallet that owns the vault.",
    );
    await expect(
      removeVaultRole(step, { vault, roleId: 1 }, signer, fast),
    ).rejects.toThrow("Nothing was signed.");
    expect(step).not.toHaveBeenCalled();
    expect(signer.sendSolanaTransaction).not.toHaveBeenCalled();
  });

  it("signs nothing for another network", async () => {
    const signer = owner();
    const step = backend({
      action: { ...action, network: "solana:devnet" },
      assets: exact,
    });
    await expect(withdrawFromVault(step, max, signer, fast)).rejects.toThrow(
      "Nothing was signed.",
    );
    expect(signer.sendSolanaTransaction).not.toHaveBeenCalled();
  });

  it("names the transaction when what comes after it fails", async () => {
    const step = backend({ action, assets: exact }, async () => {
      throw unsettled();
    });
    const failure = await withdrawFromVault(step, max, owner(), fast).catch(
      (cause: unknown) => cause,
    );
    expect(failure).toBeInstanceOf(AomiPolicySentError);
    expect(failure).toMatchObject({ transaction: "5ig" });
  });

  it("removes a role, and signs nothing when the chain already shows it gone", async () => {
    const signer = owner();
    const step = backend({ action });
    await removeVaultRole(step, { vault, roleId: 2 }, signer, fast);
    const body = { vault: "SwigV1", role_id: 2 };
    expect(step.mock.calls).toEqual([
      ["remove-role", "prepare", body],
      ["remove-role", "confirm", body],
    ]);
    expect(signer.sendSolanaTransaction).toHaveBeenCalledTimes(1);

    const gone = backend({ action: null });
    await removeVaultRole(gone, { vault, roleId: 2 }, signer, fast);
    expect(gone).toHaveBeenCalledTimes(2);
    expect(signer.sendSolanaTransaction).toHaveBeenCalledTimes(1);
  });

  it("reads vaults on a wallet without a key, and an unknown state as unverified", () => {
    const [wallet] = parseAgentWallets({
      wallets: [{ id: "g", name: "Old", archived_at: 1, vaults: [vault] }],
    }).wallets;
    expect(wallet).toMatchObject({ addresses: [], vaults: [vault] });
    expect(
      parseAgentWalletBalances({
        networks: [],
        vaults: [
          { ...vault, state: "new", networks: [], roles: [{ role_id: 1 }] },
        ],
      }).vaults,
    ).toEqual([
      {
        ...vault,
        state: "unverified",
        networks: [],
        roles: [{ role_id: 1, rule: null }],
      },
    ]);
  });
});
