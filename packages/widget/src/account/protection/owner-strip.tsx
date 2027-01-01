"use client";

import { useEffect, useState } from "react";
import { shortAddress, type AomiProtectionOwner } from "@aomi-labs/client";
import { BrandMark } from "@/account/account-management/controls";
import { Mono } from "@/account/account-management/labels";
import {
  AGENT_WALLET,
  familyTag,
  rowTitle,
  walletName,
} from "@/account/account-management/wallet-model";
import { CaretDownIcon, PlusIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { Menu, MenuRow } from "@/ui/aomi/menu";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletFamily } from "@/wallet/types";
import { walletKey } from "@/wallet/wallet-utils";
import { ownerWallets } from "./protection-model";

/** Wallets past which the picker offers search. */
const SEARCH_FROM = 6;
const AOMI = "aomi";
const slot =
  "type-meta text-aomi-muted flex h-11 w-full min-w-0 items-center gap-2 px-3 text-left outline-none";

/** Who owns the agent wallet on each family; nothing there is Aomi. */
export type Owners = Partial<Record<WalletFamily, AomiProtectionOwner>>;
export type PickOwner = (
  family: WalletFamily,
  /** Null: Aomi. */
  owner: AomiProtectionOwner | null,
) => void;

/** A wallet by its address, as the account names it. */
export function useNamedWallet() {
  const { wallets } = useAomiWalletKit();
  return (family: WalletFamily, { address, name }: AomiProtectionOwner) => {
    const row = (wallets as readonly WalletRow[]).find(
      ({ key }) => key === walletKey(family, address),
    );
    return {
      row,
      title: row ? rowTitle(row).title : (name ?? shortAddress(address)),
      brand: row ? walletName(row) : (name ?? "Wallet"),
    };
  };
}

function OwnerSlot({
  family,
  owner,
  signed,
  onPick,
}: {
  family: WalletFamily;
  owner?: AomiProtectionOwner;
  signed: boolean;
  onPick?: PickOwner;
}) {
  const kit = useAomiWalletKit();
  const named = useNamedWallet();
  const { rows, smart } = ownerWallets(kit, family);
  const pick = (row: WalletRow) =>
    onPick?.(family, { address: row.address, name: rowTitle(row).title });
  // The wallet the sheet added for this owner, until the account lists it. No
  // other wallet becomes the owner by itself: the owner holds the money.
  const [added, setAdded] = useState<string>();
  useEffect(() => {
    if (!added) return;
    const row = rows.find(({ key }) => key === added);
    if (!row && !smart.some(({ key }) => key === added)) return;
    setAdded(undefined);
    if (row) pick(row);
  });
  const tag = familyTag(family);
  const { title, brand } = owner
    ? named(family, owner)
    : { title: "Aomi", brand: AGENT_WALLET };
  const body = (
    <>
      <BrandMark brand={brand} size={18} box={20} />
      <span className="type-row text-aomi-fg min-w-0 flex-1 truncate">
        {title}
      </span>
      <span className="shrink-0">{tag}</span>
    </>
  );
  if (!onPick)
    return (
      <div className={slot} data-owner={family}>
        {body}
      </div>
    );
  const left = [...new Set(smart.map(walletName))];
  return (
    <Menu
      label={`${tag} owner: ${title}`}
      contentClassName="w-(--radix-popover-trigger-width) min-w-72"
      search={rows.length > SEARCH_FROM ? "wallets" : undefined}
      value={owner ? walletKey(family, owner.address) : AOMI}
      groups={[
        {
          options: [
            {
              id: AOMI,
              label: "Aomi",
              // Only an owner that has signed can hand it back.
              detail:
                signed && owner ? "One signature per chain" : "Nothing to sign",
              leading: <BrandMark brand={AGENT_WALLET} size={20} box={20} />,
            },
          ],
        },
        {
          label: "Sign-in wallets",
          options: rows.map((row) => ({
            id: row.key,
            label: rowTitle(row).title,
            detail: <Mono>{shortAddress(row.address)}</Mono>,
            keywords: `${walletName(row)} ${row.address}`,
            leading: <BrandMark brand={walletName(row)} size={20} box={20} />,
          })),
        },
      ]}
      onChange={(key) => {
        setAdded(undefined);
        const row = rows.find((one) => one.key === key);
        if (row) pick(row);
        else if (key === AOMI) onPick(family, null);
      }}
      footer={(close) => (
        <>
          {left.length ? (
            <p className="type-meta text-aomi-muted px-2.5 py-2">
              {left.join(" and ")} can’t own it: a smart wallet’s signature
              doesn’t count there.
            </p>
          ) : null}
          {kit.openAddWallet ? (
            <MenuRow
              label="Add a wallet"
              leading={<PlusIcon />}
              onClick={() => {
                close();
                setAdded(undefined);
                kit.openAddWallet?.(family, (wallet) => {
                  if (wallet.family === family)
                    setAdded(walletKey(family, wallet.address));
                });
              }}
            />
          ) : null}
        </>
      )}
    >
      <button
        type="button"
        data-owner={family}
        aria-label={`${tag} owner: ${title}`}
        className={cn(
          slot,
          "hover:bg-aomi-hover focus-visible:bg-aomi-hover transition-colors",
        )}
      >
        {body}
        <CaretDownIcon className="text-aomi-muted size-3.5 shrink-0" />
      </button>
    </Menu>
  );
}

/** Both owners on one line, or two where a name would be cut. The one owner control: setup, Manage and the
 * wallet's settings all use it. */
export function OwnerStrip({
  owners,
  families,
  signed,
  onPick,
}: {
  owners: Owners;
  families: readonly WalletFamily[];
  /** They own it on chain already. */
  signed: boolean;
  /** Left out where the owner can't be changed. */
  onPick?: PickOwner;
}) {
  return (
    <div className="flex flex-wrap overflow-hidden">
      {families.map((family) => (
        // Each draws its left and top line; the outer ones are cut off.
        <div
          key={family}
          className="border-aomi-border -mt-px -ml-px min-w-46 flex-1 border-t border-l"
        >
          <OwnerSlot
            family={family}
            owner={owners[family]}
            signed={signed}
            onPick={onPick}
          />
        </div>
      ))}
    </div>
  );
}
