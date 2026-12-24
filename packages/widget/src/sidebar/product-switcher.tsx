"use client";

import { cn } from "@/lib/cn";
import * as React from "react";
import { CaretDownIcon } from "@/icons/ui-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { MenuRowBody, menuRowClass } from "@/ui/aomi/menu";
import { StatusPill } from "@/ui/aomi/status-pill";
import { AomiLogo } from "@/ui/aomi-logo";
import { AomiMark } from "@/ui/aomi-mark";

/** One entry in the wordmark dropdown (an Aomi surface the user can switch to). */
export type SidebarProduct = {
  id: string;
  /** Badge rendered next to the wordmark when this product is the current one. */
  badge: string;
  label: string;
  description?: string;
  href: string;
};

export const DEFAULT_SIDEBAR_PRODUCTS: SidebarProduct[] = [
  {
    id: "chat",
    badge: "Chat",
    label: "Aomi Chat",
    description: "Talk to onchain agents",
    href: "https://aomi.chat",
  },
  {
    id: "build",
    badge: "Build",
    label: "Aomi Build",
    description: "Build and deploy agents",
    href: "https://build.aomi.dev",
  },
];

/** The wordmark with the current product's badge; it opens the list of Aomi products. */
export function ProductSwitcher({
  products,
  currentProductId,
}: {
  products: SidebarProduct[];
  currentProductId: string;
}) {
  const [open, setOpen] = React.useState(false);
  const current =
    products.find((product) => product.id === currentProductId) ?? products[0];

  const wordmark = (
    <>
      {/* Brand mark: the logo scales with its font size (allowed literal). */}
      <AomiLogo
        className="aomi-sidebar-header-logo text-[17px]"
        markClassName="aomi-sidebar-header-icon"
      />
      {current?.badge && <StatusPill>{current.badge}</StatusPill>}
    </>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Switch Aomi product"
          className="aomi-nav-row rounded-control -ml-1.5 flex items-center gap-2 px-1.5 py-1 transition-colors outline-none"
        >
          {wordmark}
          <CaretDownIcon
            className={cn(
              "text-aomi-muted size-3.5 transition-transform",
              open && "rotate-180",
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="w-[248px] p-1.5"
      >
        {products.map((product) => {
          const isCurrent = product.id === current?.id;
          return (
            <a
              key={product.id}
              href={product.href}
              {...(isCurrent
                ? {}
                : { target: "_blank", rel: "noopener noreferrer" })}
              onClick={() => setOpen(false)}
              className={menuRowClass}
            >
              <MenuRowBody
                label={product.label}
                detail={product.description}
                leading={<AomiMark />}
                checked={isCurrent}
              />
            </a>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
