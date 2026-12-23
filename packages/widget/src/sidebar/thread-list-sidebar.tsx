"use client";

import * as React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from "@/ui/sidebar";
import { ThreadList } from "./thread-list";
import { ConnectButton } from "@/wallet/connect-button";
import { AomiLogo } from "@/ui/aomi-logo";
import { ProductSwitcher, type SidebarProduct } from "./product-switcher";
import type { WalletAccountMenuOptions } from "@/account/account-menu-types";
import { testIds } from "@/test-ids";
import { cn } from "@/lib/cn";
import {
  sidebarFooterClass,
  sidebarHeaderClass,
} from "@/ui/aomi/sidebar-recipes";

type ThreadListSidebarProps = React.ComponentProps<typeof Sidebar> & {
  /** Position of the wallet button: "header" (top), "footer" (bottom), or null (hidden) */
  walletPosition?: "header" | "footer" | null;
  walletFamilies?: Array<"evm" | "solana">;
  walletConnectLabel?: string;
  walletAccountMenu?: WalletAccountMenuOptions;
  /** Products offered in the wordmark dropdown. Pass `null` for a plain wordmark. */
  products?: SidebarProduct[] | null;
  /** Which product this widget instance is; controls the badge and the checkmark. */
  currentProductId?: string;
};

export function ThreadListSidebar({
  walletPosition = "footer",
  walletFamilies,
  walletConnectLabel,
  walletAccountMenu,
  products = null,
  currentProductId = "chat",
  ...props
}: ThreadListSidebarProps) {
  return (
    <Sidebar
      collapsible="offcanvas"
      variant="inset"
      className="bg-aomi-raised border-aomi-border relative border-r"
      data-testid={testIds.sidebar}
      {...props}
    >
      <SidebarHeader className="aomi-sidebar-header gap-0 p-0">
        <div className={cn("aomi-sidebar-header-content", sidebarHeaderClass)}>
          {/* Wordmark row per the design mock: logo · Aomi · badge · chevron */}
          {products && products.length > 0 ? (
            <ProductSwitcher
              products={products}
              currentProductId={currentProductId}
            />
          ) : (
            /* Brand mark: the logo scales with its font size (allowed literal). */
            <AomiLogo
              className="aomi-sidebar-header-logo text-[17px]"
              markClassName="aomi-sidebar-header-icon"
            />
          )}
          {walletPosition === "header" && (
            <ConnectButton
              families={walletFamilies}
              connectLabel={walletConnectLabel}
              accountMenu={walletAccountMenu}
            />
          )}
        </div>
      </SidebarHeader>
      <SidebarContent className="aomi-sidebar-content mr-0 overflow-hidden">
        <ThreadList />
      </SidebarContent>
      <SidebarRail />
      {walletPosition === "footer" && (
        <SidebarFooter
          className={cn(
            "aomi-sidebar-footer m-0 border-0 p-0",
            sidebarFooterClass,
          )}
        >
          <ConnectButton
            className="w-full"
            families={walletFamilies}
            connectLabel={walletConnectLabel}
            accountMenu={walletAccountMenu}
          />
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
