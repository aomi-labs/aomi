"use client";

import type { ReactNode } from "react";
import { shortAddress } from "@aomi-labs/client";
import { walletTitle, type PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { BrandMark } from "@/account/account-management/controls";
import { MarkStack } from "@/icons/mark-stack";
import { StackIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import { Menu, type MenuProps } from "@/ui/aomi/menu";

/** Picks what a page shows: one wallet, or all of them (`"all"`). */
export function WalletMenu({
  wallets,
  totals,
  format,
  value,
  onChange,
  action,
  footer,
}: {
  wallets: readonly PortfolioWalletInfo[];
  /** What each wallet adds up to, by its id. */
  totals: ReadonlyMap<string, number>;
  format: (total: number) => string;
  value: string;
  onChange: (wallet: string) => void;
  /** A control beside a wallet's row. */
  action?: (wallet: PortfolioWalletInfo) => ReactNode;
  footer?: MenuProps["footer"];
}) {
  const current = wallets.find((wallet) => wallet.id === value);
  const all = [...totals.values()].reduce((sum, total) => sum + total, 0);
  const total = (id: string) => totals.get(id) ?? 0;
  return (
    <Menu
      label="Choose wallet"
      search="wallets"
      align="end"
      contentClassName="w-80"
      value={value}
      onChange={onChange}
      trigger={
        current ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <BrandMark brand={current.brand ?? "Wallet"} size={14} box={16} />
            <span className={cn("truncate", !current.name && "type-address")}>
              {walletTitle(current)}
            </span>
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            {wallets.length > 1 ? (
              <MarkStack
                marks={[...wallets]
                  .sort((a, b) => total(b.id) - total(a.id))
                  .map((wallet) => (
                    <BrandMark
                      key={wallet.id}
                      brand={wallet.brand ?? "Wallet"}
                      size={12}
                      box={12}
                    />
                  ))}
              />
            ) : null}
            <span
              className={cn("truncate", wallets.length > 1 && "max-sm:sr-only")}
            >
              All wallets
            </span>
          </span>
        )
      }
      options={[
        {
          id: "all",
          label: "All wallets",
          detail: plural(wallets.length, "wallet"),
          leading: <StackIcon size={16} />,
          trailing: totals.size ? format(all) : "–",
        },
        ...wallets.map((wallet) => ({
          id: wallet.id,
          label: walletTitle(wallet),
          leading: (
            <BrandMark brand={wallet.brand ?? "Wallet"} size={16} box={20} />
          ),
          detail: wallet.name
            ? (wallet.agent ? "Agent wallet · " : "") +
              wallet.addresses.map((a) => shortAddress(a)).join(" · ")
            : "Tracked address",
          keywords: wallet.addresses.join(" "),
          trailing: totals.has(wallet.id)
            ? format(totals.get(wallet.id)!)
            : "–",
          action: action?.(wallet),
        })),
      ]}
      footer={footer}
    />
  );
}
