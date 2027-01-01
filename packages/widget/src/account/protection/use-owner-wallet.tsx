"use client";

import { useState } from "react";
import { SwitchTo, useSignerSwitch } from "@/sidebar/activity/signer-switch";
import type { ConnectAction } from "@/sidebar/activity/transaction-review";
import { useAomiWalletKit } from "@/wallet/context";
import { useNamedWallet } from "./owner-strip";
import { familyOf } from "./protection-model";

/**
 * The wallet that has to sign on `chain`, and what comes before it can:
 * switching to it, or connecting it. Nothing left when it is the active one.
 */
export function useOwnerWallet(
  owner: { address: string; name: string | null; chain: string } | undefined,
): {
  /** Whose logo the button has. */
  brand?: string;
  switchTo?: ConnectAction;
  /** It can't be reached from this browser. */
  note?: string;
  error?: string;
} {
  const kit = useAomiWalletKit();
  const named = useNamedWallet();
  const [reaching, setReaching] = useState(false);
  const family = owner && familyOf(owner.chain);
  const other = useSignerSwitch(
    owner && { signer: owner.address, chain_family: family! },
  );
  if (!owner || !family) return {};
  const { row, brand } = named(family, owner);
  if (other.connect)
    return { brand, switchTo: other.connect, error: other.error };
  // Known here but not connected: the same step the wallet list offers.
  if (other.note && row && kit.activateWallet)
    return {
      brand,
      switchTo: {
        variant: "primary",
        label: <SwitchTo row={row} />,
        title: row.address,
        disabled: reaching,
        onClick: () => {
          setReaching(true);
          void kit.activateWallet!(row.key)
            .catch(() => undefined)
            .finally(() => setReaching(false));
        },
      },
    };
  return { brand, note: other.note, error: other.error };
}
