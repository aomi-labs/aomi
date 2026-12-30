/**
 * The owner's way into a vault: prepare, sign in the owner's own wallet,
 * confirm. No agent key takes part, so archived wallets work the same.
 */
import { asRecord, responseReader } from "../internal/record";
import { normalizeSolanaCluster } from "../wallet-utils";
import type { agentWalletPaths, AomiAgentWalletVault } from "./agent-wallets";
import { parseAction } from "./policy";
import {
  AomiPolicySentError,
  settled,
  type AomiPolicySigner,
} from "./policy-enforce";

/** The owner's connected Solana wallet. */
export type AomiVaultSigner = Pick<
  AomiPolicySigner,
  "solanaAddress" | "sendSolanaTransaction"
>;

export type AomiVaultWithdraw = {
  vault: AomiAgentWalletVault;
  /** `token` is `native` or an SPL mint; `amount` a decimal string, or `max`. */
  assets: { token: string; amount: string }[];
};

type Path = Parameters<typeof agentWalletPaths.vault>;
export type VaultStep = (
  action: Path[1],
  step: Path[2],
  body: Record<string, unknown>,
) => Promise<unknown>;

const { invalid, list, text } = responseReader("vault");

/** Checked before anything is prepared, so nothing is asked of a wrong wallet. */
function ownerSends(vault: AomiAgentWalletVault, signer: AomiVaultSigner) {
  const send = signer.sendSolanaTransaction;
  if (!send) throw new Error("This wallet can't sign that transaction.");
  if (signer.solanaAddress !== vault.owner)
    throw new Error(
      "Sign this with the wallet that owns the vault. Nothing was signed.",
    );
  return (value: unknown, description: string) => {
    const action = parseAction(value);
    const cluster = normalizeSolanaCluster(action.network);
    if (action.kind !== "transaction" || cluster !== "solana:mainnet")
      throw new Error(
        "Aomi asked for something else than a Solana mainnet transaction. Nothing was signed.",
      );
    return send({
      unsignedBase64: action.unsigned_base64,
      cluster,
      description,
    });
  };
}

/** Whatever fails after a transaction was sent carries it. */
const confirmed = (
  transaction: string,
  confirm: () => Promise<unknown>,
  retryDelayMs = 2_000,
) =>
  settled(confirm, retryDelayMs).catch((cause: unknown) => {
    throw new AomiPolicySentError(transaction, cause);
  });

export async function withdrawFromVault(
  step: VaultStep,
  { vault, assets }: AomiVaultWithdraw,
  signer: AomiVaultSigner,
  { retryDelayMs }: { retryDelayMs?: number },
): Promise<{ transaction: string }> {
  const send = ownerSends(vault, signer);
  const prepared = asRecord(
    await step("withdraw", "prepare", { vault: vault.address, assets }),
  );
  // What `max` came to: the confirm names the exact amounts.
  const exact = list(prepared?.assets, "assets").map((entry) => {
    const asset = asRecord(entry);
    return {
      token: text(asset?.token, "asset.token"),
      amount: text(asset?.amount, "asset.amount"),
    };
  });
  if (!exact.length) throw invalid("a withdrawal must name its assets");
  const transaction = await send(prepared?.action, "Withdraw from your vault");
  await confirmed(
    transaction,
    () =>
      step("withdraw", "confirm", {
        vault: vault.address,
        assets: exact,
        signature: transaction,
      }),
    retryDelayMs,
  );
  return { transaction };
}

export async function removeVaultRole(
  step: VaultStep,
  { vault, roleId }: { vault: AomiAgentWalletVault; roleId: number },
  signer: AomiVaultSigner,
  { retryDelayMs }: { retryDelayMs?: number },
): Promise<void> {
  const send = ownerSends(vault, signer);
  const body = { vault: vault.address, role_id: roleId };
  const prepared = asRecord(await step("remove-role", "prepare", body));
  const confirm = () => step("remove-role", "confirm", body);
  // No action: the chain already shows it gone, and only the record is left.
  if (!prepared?.action) return void (await confirm());
  await confirmed(
    await send(prepared.action, "Remove an agent permission"),
    confirm,
    retryDelayMs,
  );
}
