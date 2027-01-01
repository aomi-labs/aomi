"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useDisplayQuery } from "@aomi-labs/react";
import {
  isMessageCommit,
  type AomiAgentWallet,
  type AomiAgentWalletBalances,
  type CommitReview,
  type CommitView,
} from "@aomi-labs/client";
import { shownAmount } from "@aomi-labs/client/trace";
import { useShellAomi } from "@/account/transport";
import {
  ReceiveStep,
  receivePlaces,
} from "@/account/agent-wallets/agent-wallet-manage";
import { paysOwnGas } from "@/account/agent-wallets/agent-wallet-model";
import { gasToken } from "@/controls/network-metadata";
import { GasPumpIcon } from "@/icons/ui-icons";
import { tokenChainLabel } from "@/lib/format";
import type { Trouble } from "@/sidebar/activity/check-line";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import type { WalletFamily } from "@/wallet/types";

/** How often a wallet short of gas is read again, so the card moves on once
 * the gas arrives. */
const REFRESH = 15_000;

/** Only on Ethereum does an agent wallet pay its own network fee. */
const needsGas = (commit: CommitView) =>
  commit.chain_family === "evm" &&
  paysOwnGas(commit.chain_ref) &&
  !isMessageCommit(commit);

/** The native coin `wallet` holds on the commit's network; undefined while
 * unread. */
function nativeHeld(
  balances: AomiAgentWalletBalances | undefined,
  chain: string,
): number | undefined {
  // Solana is one network, named differently on each side.
  const network = balances?.networks.find(
    ({ chain_id }) => String(chain_id) === chain || chain_id === "solana",
  );
  if (!network || network.error) return undefined;
  return Number(
    network.assets.find(({ token }) => token === "native")?.amount ?? 0,
  );
}

/**
 * Whether the agent wallet that signs `commit` can pay its network fee.
 * `trouble` is what a waiting review shows when it can't, `ended` what one
 * that failed for it shows; `add` opens the wallet's address (`sheet`).
 */
export function useGas(
  commit: CommitView,
  request: CommitReview | undefined,
  wallet: AomiAgentWallet | undefined,
): {
  trouble?: Trouble;
  ended: Trouble;
  add?: { label: string; onClick: () => void; variant: "primary" };
  sheet?: ReactNode;
} {
  const aomi = useShellAomi();
  const [adding, setAdding] = useState(false);
  const waiting = commit.state === "awaiting_approval";
  const failed = commit.state === "failed";
  const family: WalletFamily = commit.chain_family === "evm" ? "evm" : "svm";
  const { data, refetch } = useDisplayQuery<AomiAgentWalletBalances>({
    resource: "account-wallets",
    parameters: ["balances", wallet?.id, family],
    fetcher: (signal) =>
      aomi.account.wallets.agentWalletBalances(wallet!.id, family, { signal }),
    staleTime: REFRESH,
    enabled: Boolean(wallet) && (failed || (waiting && needsGas(commit))),
  });
  const chain =
    family === "evm"
      ? `eip155:${commit.chain_ref}`
      : `solana:${commit.chain_ref}`;
  const symbol = gasToken(chain) ?? "gas";
  const network = tokenChainLabel(chain);
  const simulation =
    request && request.type !== "sign" ? request.simulation : undefined;
  const held = nativeHeld(data, commit.chain_ref);
  // What the request itself sends in the native coin is not there for gas.
  const sends = (simulation?.balanceChanges ?? [])
    .filter(({ asset, direction }) => asset === "native" && direction === "out")
    .reduce((total, { amount }) => total + Number(amount) / 1e18, 0);
  const cost = Number(simulation?.gas?.nativeCost ?? 0);
  const short =
    waiting &&
    needsGas(commit) &&
    held !== undefined &&
    (held === 0 || held - sends < cost);
  useEffect(() => {
    if (!short) return;
    const timer = window.setInterval(() => void refetch(), REFRESH);
    return () => window.clearInterval(timer);
  }, [short, refetch]);

  const steps =
    request?.type === "execute_evm" ? request.transactions.length : 1;
  const enough = simulation?.networkFeeUsd ?? simulation?.networkFee;
  // There Aomi pays and sends, so what ran out is not the wallet's.
  const ours = wallet && family === "evm" && !paysOwnGas(commit.chain_ref);
  return {
    trouble: short
      ? {
          icon: GasPumpIcon,
          tone: "warning",
          title: `Needs ${symbol} on ${network} for gas`,
          value: `has ${shownAmount(String(held))}`,
          detail: enough
            ? `About ${enough.replace(/^[<~]\s*/, "")} is enough${steps === 2 ? " for both steps" : steps > 2 ? ` for all ${steps} steps` : ""}.`
            : undefined,
        }
      : undefined,
    ended: {
      icon: GasPumpIcon,
      tone: "danger",
      title: ours
        ? `Aomi can’t send on ${network} right now`
        : `${wallet?.name ?? "This wallet"} ${held === 0 ? "has no" : "needs more"} ${symbol} on ${network}`,
    },
    add:
      wallet && !ours && (short || failed)
        ? {
            label: `Add ${symbol}`,
            onClick: () => setAdding(true),
            variant: "primary",
          }
        : undefined,
    sheet:
      adding && wallet ? (
        <SheetStack onClose={() => setAdding(false)}>
          <ReceiveStep
            wallet={{
              name: wallet.name,
              places: receivePlaces(wallet).filter(
                (entry) => entry.family === family,
              ),
            }}
            family={family}
            onFamily={() => undefined}
            onClose={() => setAdding(false)}
          />
        </SheetStack>
      ) : undefined,
  };
}
