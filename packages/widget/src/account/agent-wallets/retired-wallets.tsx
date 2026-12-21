"use client";

import { useState } from "react";
import { ArrowUpRightIcon, CaretDownIcon } from "@/icons/ui-icons";
import { shortAddress, type AomiAgentWallet } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { cn } from "@/lib/cn";
import { aomiButton } from "@/ui/aomi/button";
import { StatusPill } from "@/ui/aomi/status-pill";
import { useShellAomi } from "@/account/transport";
import { BrandMark } from "@/account/account-management/controls";
import {
  AGENT_WALLET,
  familyTag,
  plural,
} from "@/account/account-management/wallet-model";
import { explorerUrl } from "@/thread/explorer-links";
import { fundsLeft } from "./agent-wallet-model";

/** The header of a collapsed group under the live wallets. */
export function HistoryToggle({
  title,
  detail,
  open,
  onToggle,
}: {
  title: string;
  detail: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="border-aomi-border bg-aomi-surface hover:bg-aomi-hover focus-visible:ring-aomi-ring flex w-full items-baseline gap-2 border-t px-3.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
    >
      <span className="type-meta text-aomi-fg font-medium">{title}</span>
      <span className="type-meta text-aomi-muted truncate">{detail}</span>
      <CaretDownIcon
        className={cn(
          "text-aomi-muted ml-auto size-3.5 self-center transition-transform",
          open && "rotate-180",
        )}
      />
    </button>
  );
}

/**
 * Wallets Aomi can no longer sign with: history, not a place to send funds.
 * No Receive, Copy, Send or pick; each address says whether funds are left
 * on it, read only once the group is open.
 */
export function RetiredWallets({
  wallets,
}: {
  wallets: readonly AomiAgentWallet[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-retired-wallets>
      <HistoryToggle
        title="Retired"
        detail={`${plural(wallets.length, "wallet")} · don’t send funds here`}
        open={open}
        onToggle={() => setOpen((open) => !open)}
      />
      {open ? (
        <>
          <p className="type-meta text-aomi-muted border-aomi-border border-t px-3.5 py-2">
            Aomi can’t sign with these wallets any more. An agent gets a new
            wallet the next time you use it.
          </p>
          {wallets.flatMap((wallet) =>
            wallet.addresses.map((entry) => (
              <RetiredAddress
                key={entry.wallet_id}
                wallet={wallet}
                entry={entry}
              />
            )),
          )}
        </>
      ) : null}
    </div>
  );
}

function RetiredAddress({
  wallet,
  entry,
}: {
  wallet: AomiAgentWallet;
  entry: AomiAgentWallet["addresses"][number];
}) {
  const aomi = useShellAomi();
  const { family, operating_address: operating } = entry;
  // Under on-chain limits the funds sit at the operating address, which the
  // balance read does not cover: the explorer link does.
  const address = operating ?? entry.address;
  const { data, isError } = useDisplayQuery({
    resource: "account-wallets",
    parameters: ["retired-balance", wallet.id, family],
    fetcher: (signal) =>
      aomi.account.wallets.agentWalletBalances(wallet.id, family, { signal }),
  });
  // A failed refresh keeps the last data: never show it as the answer.
  const read = isError ? "unknown" : data ? fundsLeft(data) : null;
  const funds = read === "none" && operating ? "unknown" : read;
  // The network holding the funds, else Ethereum.
  const held = data?.networks.find(
    (network) => network.assets.length || network.unlisted,
  )?.chain_id;
  const explorer = explorerUrl(
    family === "evm" ? (typeof held === "number" ? held : 1) : "solana:mainnet",
    "address",
    address,
  );
  return (
    <div
      data-retired-wallet={entry.wallet_id}
      className="border-aomi-border flex min-h-14 items-center gap-3 border-t px-3.5 py-2"
    >
      <BrandMark brand={AGENT_WALLET} dot="off" dim />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-row truncate">{wallet.name}</span>
        <span className="type-address text-aomi-muted truncate">
          {shortAddress(address)} · {familyTag(family)}
        </span>
        {funds === "left" ? (
          <span className="type-meta text-aomi-muted">
            {data?.networks
              .flatMap((network) =>
                network.assets.map(
                  (asset) =>
                    `${asset.amount} ${asset.symbol} on ${network.name}`,
                ),
              )
              .join(", ") || "Holds unlisted tokens"}
          </span>
        ) : null}
      </div>
      {/* Mounted before the read, so its result is announced. */}
      <span role="status" aria-live="polite" className="flex shrink-0">
        {funds === null ? (
          <span className="type-meta text-aomi-muted">Checking funds…</span>
        ) : funds === "left" ? (
          <StatusPill tone="warning">Needs recovery</StatusPill>
        ) : funds === "unknown" ? (
          <StatusPill>Couldn’t check funds</StatusPill>
        ) : (
          <StatusPill>No funds</StatusPill>
        )}
      </span>
      {explorer ? (
        <a
          href={explorer}
          target="_blank"
          rel="noreferrer"
          aria-label={`View ${wallet.name} ${familyTag(family)} on explorer`}
          className={aomiButton({ variant: "ghost", size: "icon-sm" })}
        >
          <ArrowUpRightIcon size={14} />
        </a>
      ) : null}
    </div>
  );
}
