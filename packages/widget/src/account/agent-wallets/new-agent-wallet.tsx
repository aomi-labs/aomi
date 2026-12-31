"use client";

import { fieldClass, fieldLabel, FormField } from "@/ui/aomi/form-field";
import { SheetFooter, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useState } from "react";
import { PlugIcon } from "@/icons/ui-icons";
import type { AomiWalletFamily } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { agentWalletsQuery } from "@/account/account-queries";
import { AomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import { Notice } from "@/ui/aomi/notice";
import { useShellAomi } from "@/account/transport";
import { FamilyLabel } from "./family-label";
import { useRefreshWallets } from "./use-refresh-wallets";

/** Which addresses the new wallet gets; a segmented choice, so never none. */
type Chains = "both" | AomiWalletFamily;

const CHAIN_OPTIONS = [
  { value: "both", label: <FamilyLabel family="both" /> },
  { value: "evm", label: <FamilyLabel family="evm" /> },
  { value: "svm", label: <FamilyLabel family="svm" /> },
] as const;

const FAMILIES: Record<Chains, AomiWalletFamily[]> = {
  both: ["evm", "svm"],
  evm: ["evm"],
  svm: ["svm"],
};

const SOLANA_STOPPED = "New Solana wallets are stopped for now.";

const ERRORS: Record<string, string> = {
  portal_session_required: "Create agent wallets on Aomi itself.",
  agent_wallet_limit: "You can make 5 agent wallets a day. Try again tomorrow.",
  solana_wallets_stopped: `${SOLANA_STOPPED} Pick EVM.`,
};

/**
 * The "New agent wallet" sheet: a name and its networks (EVM, SVM or both).
 * No agent choice; agents create and name their own wallets when they need one.
 */
export function NewAgentWalletStep({
  onDone,
  onClose,
}: {
  onDone: () => void;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const refresh = useRefreshWallets();
  // One id per sheet, so a repeated submit answers the same wallet.
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("Agent wallet");
  const [picked, setChains] = useState<Chains>("both");
  const { data } = useDisplayQuery(agentWalletsQuery(aomi));
  const stopped = Boolean(data?.deposits_stopped?.includes("svm"));
  const chains = stopped ? "evm" : picked;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await aomi.account.wallets.createAgentWallet({
        id,
        name: trimmed,
        families: FAMILIES[chains],
      });
      await refresh();
      onDone();
    } catch (cause) {
      setBusy(false);
      setError(
        ERRORS[(cause as { code?: string }).code ?? ""] ??
          "Couldn’t create the wallet. Try again.",
      );
    }
  };

  return (
    <>
      <SheetHeader title="New agent wallet" onClose={onClose} />
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed && !busy) void create();
        }}
      >
        <div className={sheetBody}>
          <FormField label="Name">
            <input
              autoFocus
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
              className={fieldClass}
            />
          </FormField>
          <div className="flex flex-col gap-2">
            <span className={fieldLabel}>Networks</span>
            <Segmented
              label="Networks"
              fullWidth
              value={chains}
              onChange={setChains}
              options={CHAIN_OPTIONS.map((option) => ({
                ...option,
                disabled: stopped && option.value !== "evm",
              }))}
              disabled={busy}
            />
          </div>
          {stopped ? <Notice tone="warning">{SOLANA_STOPPED}</Notice> : null}
          <p className="type-meta text-aomi-muted flex items-start gap-2">
            <PlugIcon className="mt-px size-3.5 shrink-0" />
            Every connection can use it. Change that in Connections.
          </p>
          {error ? <Notice>{error}</Notice> : null}
        </div>
        <SheetFooter>
          <AomiButton onClick={onClose} disabled={busy}>
            Cancel
          </AomiButton>
          <AomiButton
            type="submit"
            variant="primary"
            busy={busy}
            disabled={!trimmed}
          >
            {busy ? "Creating…" : "Create wallet"}
          </AomiButton>
        </SheetFooter>
      </form>
    </>
  );
}
