"use client";
import { useState } from "react";
import type { CommitView } from "@aomi-labs/client";
import { shortAddress } from "@aomi-labs/client";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { walletKey } from "@/wallet/wallet-utils";
import type { ConnectAction } from "./transaction-review";
import { SignerLogo, switchLabel } from "./sign-button";
import {
  loginProvider,
  providerName,
  rowTitle,
} from "@/account/account-management/wallet-model";

type SignerSwitch = {
  /** The signer is not the active wallet and can be activated here. */
  connect?: ConnectAction;
  /** The signer cannot be activated in this browser: why Sign is off. */
  note?: string;
  /** The last switch failed. */
  error?: string;
};

/** The logo and the words of a button that switches to `row`. */
export function SwitchTo({ row }: { row: WalletRow }) {
  const { wallets, identity } = useAomiWalletKit();
  const active = row.family === "evm" ? identity.address : identity.svmAddress;
  const key = active && walletKey(row.family, active);
  const held = wallets.find((candidate) => candidate.key === key);
  const provider = loginProvider(row.provider);
  const name = row.brand ?? (provider ? providerName(provider) : undefined);
  return (
    <>
      <SignerLogo brand={name} />
      {/* The same app on another account is not another wallet. */}
      <span className="min-w-0 truncate">
        {switchLabel(name, Boolean(name) && held?.brand === name)}
      </span>
      <span
        // The button's title has all of it, and the review its short form.
        aria-hidden
        className="type-figure shrink-0 opacity-70 max-sm:hidden @max-[17.5rem]/review:hidden"
      >
        {shortAddress(row.address)}
      </span>
    </>
  );
}

/**
 * What a review needs when its signer is not the family's active wallet:
 * "Switch to <wallet>" while the wallet kit can activate it, else a line
 * saying what to connect. Switching never signs; the user clicks Sign.
 */
export function useSignerSwitch(
  commit: Pick<CommitView, "signer" | "chain_family"> | undefined,
): SignerSwitch {
  const wallet = useAomiWalletKit();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!commit || !wallet.isReady) return {};
  const family = commit.chain_family === "evm" ? "evm" : "svm";
  const signer = walletKey(family, commit.signer);
  const active =
    family === "evm" ? wallet.identity.address : wallet.identity.svmAddress;
  if (active && walletKey(family, active) === signer) return {};
  const row = wallet.wallets.find((candidate) => candidate.key === signer);
  // An agent wallet signs on the server; it never needs this browser.
  if (row?.kind === "agent") return {};
  const name = row ? rowTitle(row).title : shortAddress(commit.signer);
  // A connected, usable signer that another wallet outranks is only picked;
  // anything else needs a step (install, connect, sign in) the picker owns.
  const switchable =
    row?.connectionId &&
    wallet.activateWallet &&
    (row.state === "ready" ||
      row.state === "guest" ||
      (row.state === "offline" && row.reason === "selection_required"));
  if (!switchable) return { note: `Connect ${name} to sign` };
  return {
    error,
    connect: {
      variant: "primary",
      disabled: busy,
      label: <SwitchTo row={row} />,
      title: row.address,
      onClick: () => {
        setBusy(true);
        setError(undefined);
        wallet.activateWallet!(signer)
          .catch((cause: unknown) =>
            setError(
              cause instanceof Error
                ? cause.message
                : "Couldn’t switch wallets",
            ),
          )
          .finally(() => setBusy(false));
      },
    },
  };
}
