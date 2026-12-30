"use client";

import { useMemo, useState } from "react";
import {
  AomiPolicySentError,
  shortAddress,
  toBaseUnits,
  type AomiAgentWallet,
  type AomiAgentWalletVault,
  type AomiAgentWalletVaultBalance,
} from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { connectedAddress } from "@/account/policies/policy-change-card";
import { policyErrorCode } from "@/account/policies/policy-format";
import { AomiButton } from "@/ui/aomi/button";
import { Notice } from "@/ui/aomi/notice";
import { STATES } from "@/ui/aomi/states";
import { useAomiWalletKit } from "@/wallet/context";
import { isExpectedWalletCancellation } from "@/wallet/picker/wallet-cancellation";
import { canSendSolana } from "@/wallet/runtime/svm/transactions";
import { failureText, policySigner } from "./policy-enforcement";
import { networkExplorer } from "./policy-model";
import { exactAmount, type VaultHolding } from "./vault-model";
import { VaultRow } from "./vault-row";

const NETWORK = "solana:mainnet-beta";
type SwigAsset = { native: true } | { mint: string };

const REFUSED: Record<string, string> = {
  insufficient_balance:
    "The vault can’t send that much. A little SOL has to stay in it: use Max.",
  vault_absent: "This vault isn’t on chain, so there is nothing to sign.",
  root_role_mismatch: "Another wallet controls this vault now.",
  transaction_failed: "The transaction failed on chain. Nothing was withdrawn.",
  chain_not_settled: "Aomi doesn’t see it on the chain yet.",
};

/** What a failed step says; a transaction that is out is always named. */
function failed(cause: unknown): Error {
  if (isExpectedWalletCancellation(cause)) return cause as Error;
  const sent = cause instanceof AomiPolicySentError ? cause : null;
  const why = sent ? sent.cause : cause;
  const text =
    REFUSED[policyErrorCode(why) ?? ""] ||
    failureText(why) ||
    "That didn’t go through. Try again.";
  return new Error(
    sent
      ? `${text} Your transaction ${sent.transaction} was sent: check it before sending anything more.`
      : text,
  );
}

function holdingsOf(vault: AomiAgentWalletVaultBalance) {
  if (
    vault.state === "unverified" ||
    vault.networks.some((network) => network.error)
  )
    throw new Error("The vault could not be read.");
  return vault.networks.flatMap((network) =>
    network.assets.flatMap((asset): VaultHolding<SwigAsset>[] => {
      const raw = toBaseUnits(asset.amount, asset.decimals);
      if (raw === null) return [];
      return [
        {
          token: {
            symbol: asset.symbol || shortAddress(asset.token),
            decimals: asset.decimals,
            asset:
              asset.token === "native"
                ? { native: true }
                : { mint: asset.token },
          },
          raw: BigInt(raw),
        },
      ];
    }),
  );
}

/**
 * An agent wallet's Swig wallets: what each holds, Withdraw to the owner's
 * wallet, and the agent's permissions still on chain. The owner's wallet signs
 * every step.
 */
export function SwigVaultRows({
  wallet,
  retryDelayMs,
}: {
  wallet: Pick<AomiAgentWallet, "id" | "vaults">;
  retryDelayMs?: number;
}) {
  return (
    <>
      {wallet.vaults?.map((vault) => (
        <SwigVaultRow
          key={`${vault.address}:${vault.owner}`}
          walletId={wallet.id}
          vault={vault}
          retryDelayMs={retryDelayMs}
        />
      ))}
    </>
  );
}

function SwigVaultRow({
  walletId,
  vault,
  retryDelayMs,
}: {
  walletId: string;
  vault: AomiAgentWalletVault;
  retryDelayMs?: number;
}) {
  const { wallets } = useShellAomi().account;
  const kit = useAomiWalletKit();
  const [read, setRead] = useState<AomiAgentWalletVaultBalance | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [removed, setRemoved] = useState<readonly number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const place = useMemo(
    () => ({
      key: `${NETWORK}:${vault.address}`,
      address: vault.address,
      chain: { label: "Solana", network: NETWORK },
      explorer: networkExplorer(NETWORK, "address", vault.address),
    }),
    [vault.address],
  );
  const signer =
    read?.state === "root_mismatch"
      ? { canSign: false, hint: REFUSED.root_role_mismatch }
      : connectedAddress(kit, "svm") !== vault.owner
        ? {
            canSign: false,
            hint: `Connect ${shortAddress(vault.owner)} to sign.`,
          }
        : canSendSolana(kit)
          ? { canSign: true, hint: null }
          : {
              canSign: false,
              hint: "This wallet can’t sign Solana transactions here.",
            };
  // A policy's role is taken off chain on its own row.
  const roles = (read?.roles ?? []).filter(
    (role) => !role.rule && !removed.includes(role.role_id),
  );

  const remove = async (roleId: number) => {
    if (removing !== null) return;
    setRemoving(roleId);
    setError(null);
    try {
      await wallets.removeVaultRole(
        walletId,
        { vault, roleId },
        policySigner(kit),
        { retryDelayMs },
      );
      setRemoved((held) => [...held, roleId]);
    } catch (cause) {
      setError(
        isExpectedWalletCancellation(cause)
          ? "Declined in your wallet. Nothing changed."
          : failed(cause).message,
      );
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div data-swig-vault={vault.address}>
      <VaultRow<SwigAsset>
        vault={place}
        tokens={[]}
        readBalances={async () => {
          const { vaults } = await wallets.agentWalletBalances(walletId, "svm");
          const found = vaults?.find(
            (entry) =>
              entry.address === vault.address && entry.owner === vault.owner,
          );
          if (!found) throw new Error("The vault could not be read.");
          setRead(found);
          return holdingsOf(found);
        }}
        withdraw={async (asset, amount) => {
          const token = "mint" in asset ? asset.mint : "native";
          const held = read?.networks
            .flatMap((network) => network.assets)
            .find((entry) => entry.token === token);
          if (!held) throw new Error("The vault could not be read.");
          const text = exactAmount(amount, held.decimals);
          // All of its SOL is what the vault may send, not what it holds.
          const all =
            token === "native" &&
            amount.toString() === toBaseUnits(held.amount, held.decimals);
          try {
            await wallets.withdrawVault(
              walletId,
              {
                vault,
                assets: [{ token, amount: all ? "max" : text }],
              },
              policySigner(kit),
              { retryDelayMs },
            );
          } catch (cause) {
            throw failed(cause);
          }
          return "sent";
        }}
        signer={signer}
        terms={`Goes to ${shortAddress(vault.owner)}. A little SOL stays in the vault. You pay the network fee.`}
        retryDelayMs={retryDelayMs}
      />
      {roles.length ? (
        <ul
          aria-label="Agent permissions on chain"
          className="flex flex-col gap-2 px-3.5 pb-3"
        >
          {roles.map(({ role_id: roleId }) => (
            <li key={roleId} className="flex items-center gap-2">
              <span className="type-meta text-aomi-muted min-w-0 flex-1">
                Agent permission {roleId}, still on chain
              </span>
              <AomiButton
                size="sm"
                disabled={removing !== null || !signer.canSign}
                onClick={() => void remove(roleId)}
              >
                {removing === roleId
                  ? STATES.signing.label
                  : "Remove permission"}
              </AomiButton>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <Notice className="mx-3.5 mb-3">{error}</Notice> : null}
    </div>
  );
}
