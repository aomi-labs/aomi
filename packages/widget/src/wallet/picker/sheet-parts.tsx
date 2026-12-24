"use client";

import { cn } from "@/lib/cn";
import type { ReactNode } from "react";
import {
  ArrowLeftIcon,
  CaretRightIcon,
  CircleNotchIcon,
  EnvelopeIcon,
  GoogleLogoIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { ListRow } from "@/ui/aomi/list-group";
import { resolveWalletBrandKey, WalletMark } from "@/wallet/wallet-brands";
import { shortAddress } from "@aomi-labs/client";

/** A wallet app's brand mark from `wallet-brands`, or its own icon. */
export function BrandMark({
  brand,
  iconUrl,
  size = 20,
}: {
  brand?: string;
  iconUrl?: string;
  size?: number;
}) {
  const known = brand ? resolveWalletBrandKey(brand) : null;
  const MethodIcon =
    brand === "email"
      ? EnvelopeIcon
      : brand === "google"
        ? GoogleLogoIcon
        : brand === "back"
          ? ArrowLeftIcon
          : null;
  return (
    <span
      className="flex shrink-0 items-center justify-center"
      style={{ width: size + 12, height: size + 12 }}
      aria-hidden
    >
      {MethodIcon ? (
        <MethodIcon size={size} />
      ) : known ? (
        <WalletMark name={known} size={size} />
      ) : iconUrl ? (
        <img src={iconUrl} alt="" width={size} height={size} />
      ) : (
        <WalletIcon className="text-aomi-muted" size={size * 0.8} />
      )}
    </span>
  );
}

/** One clickable row in a `ListGroup`. */
export function ChoiceRow({
  leading,
  title,
  description,
  disabled,
  onClick,
  onPointerEnter,
}: {
  leading?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  onPointerEnter?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onPointerEnter={onPointerEnter}
      onFocus={onPointerEnter}
      className="hover:bg-aomi-hover focus-visible:ring-aomi-ring block w-full text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50"
    >
      <ListRow
        leading={leading}
        title={title}
        description={description}
        trailing={<CaretRightIcon className="text-aomi-muted size-4" />}
      />
    </button>
  );
}

export function AddressChip({ address }: { address: string }) {
  return (
    <span className="rounded-control bg-aomi-surface-2 type-address px-2.5 py-1">
      {shortAddress(address)}
    </span>
  );
}

/** The quiet full-width button that shows what Aomi is waiting for. */
export function WaitingButton({ children }: { children: ReactNode }) {
  return (
    <AomiButton disabled size="lg" className="w-full disabled:opacity-100">
      <CircleNotchIcon className="size-4 animate-spin" />
      {children}
    </AomiButton>
  );
}

export function SheetFootnote({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("type-meta text-aomi-muted text-center", className)}>
      {children}
    </p>
  );
}

/** An inline text action inside a footnote. */
export function FootnoteLink({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="hover:text-aomi-fg underline underline-offset-2"
    >
      {children}
    </button>
  );
}
