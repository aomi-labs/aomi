import { cn } from "@/lib/cn";
import {
  CheckIcon,
  CircleNotchIcon,
  CopyIcon,
  DotsThreeIcon,
  type IconComponent,
  WalletIcon,
} from "@/icons/ui-icons";
import { useEffect, useState, type ReactNode } from "react";
import { aomiButton } from "@/ui/aomi/button";
import { Menu } from "@/ui/aomi/menu";
import { WalletMark, resolveWalletBrandKey } from "@/wallet/wallet-brands";
import { AomiMark } from "@/ui/aomi-mark";
import { AGENT_WALLET } from "./wallet-model";

/**
 * A wallet app's mark. The dot says whether the address is usable here
 * (green) or needs a step first (grey).
 */
export function BrandMark({
  brand,
  dot,
  size = 17,
  box = 32,
  dim = false,
}: {
  brand: string;
  dot?: "on" | "off";
  /** Greyed out, e.g. a paused wallet. */
  dim?: boolean;
  size?: number;
  box?: number;
}) {
  const agent = brand === AGENT_WALLET;
  const key = agent ? null : resolveWalletBrandKey(brand);
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center",
        dim && "[&>svg]:opacity-40",
      )}
      style={{ width: box, height: box }}
      data-wallet-brand={agent ? "agent" : (key ?? undefined)}
    >
      {agent ? (
        <AomiMark size={Math.max(12, size - 2)} className="text-aomi-fg" />
      ) : key ? (
        <WalletMark name={key} size={size} />
      ) : (
        <WalletIcon size={Math.min(size, 16)} className="text-aomi-fg" />
      )}
      {dot ? (
        <span
          aria-hidden
          data-dot={dot}
          className={cn(
            "ring-aomi-raised absolute rounded-full ring-2",
            dot === "on" ? "bg-aomi-success" : "bg-aomi-muted-soft",
          )}
          style={{
            width: Math.max(6, Math.round(box / 5)),
            height: Math.max(6, Math.round(box / 5)),
            right: Math.round((box - size) / 2) - 2,
            bottom: Math.round((box - size) / 2) - 2,
          }}
        />
      ) : null}
    </span>
  );
}

export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : label}
      title={value}
      className={cn(
        aomiButton({ variant: "ghost", size: "icon-sm" }),
        className,
      )}
      onClick={(event) => {
        event.stopPropagation();
        void copyText(value).then(() => setCopied(true));
      }}
    >
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
    </button>
  );
}

export const copyText = (value: string) =>
  navigator.clipboard.writeText(value).catch(() => undefined);

export function TextButton({
  children,
  danger = false,
  busy = false,
  disabled = false,
  onClick,
}: {
  children: ReactNode;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
      className={aomiButton({
        variant: danger ? "danger" : "secondary",
        size: "sm",
      })}
    >
      {busy ? <CircleNotchIcon className="animate-spin" /> : null}
      {children}
    </button>
  );
}

export type MenuItem = {
  label: string;
  icon: IconComponent;
  /** Destructive: drawn red, always last, after a divider. */
  danger?: boolean;
  onSelect?: () => unknown;
};

/**
 * The ⋯ menu on a wallet, login or connection row: icon + label rows, with
 * the destructive item last after a divider whatever order it was given in.
 */
export function ActionsMenu({
  label,
  items,
  disabled = false,
  busy = false,
}: {
  label: string;
  items: MenuItem[];
  disabled?: boolean;
  busy?: boolean;
}) {
  const options = (part: MenuItem[]) => ({
    options: part.map(({ label, icon: Icon, danger, onSelect }) => ({
      id: label,
      label,
      danger,
      leading: <Icon />,
      onSelect: () => onSelect?.(),
    })),
  });
  return (
    <Menu
      label={label}
      align="end"
      disabled={disabled}
      groups={[
        options(items.filter((item) => !item.danger)),
        options(items.filter((item) => item.danger)),
      ]}
    >
      <button
        type="button"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        className={aomiButton({ variant: "ghost", size: "icon-sm" })}
      >
        {busy ? (
          <CircleNotchIcon className="animate-spin" />
        ) : (
          <DotsThreeIcon className="size-4" />
        )}
      </button>
    </Menu>
  );
}

/**
 * A top-level row's left edge. Every logo box starts at 16px, like every other
 * list; a row that expands draws its 14px chevron in that gutter.
 */
export const rowStart = (expands: boolean) => (expands ? "pl-0.5" : "pl-4");

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * A section band inside the wallets card, with an optional action at its end.
 */
export function Divider({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div
      data-band
      className="border-aomi-border bg-aomi-surface flex items-baseline gap-2 border-y px-4 py-1.5"
    >
      <span className="type-meta text-aomi-fg shrink-0 font-medium">
        {title}
      </span>
      <span className="type-meta text-aomi-muted min-w-0 truncate">
        {detail}
      </span>
      {action ? (
        <span className="-my-1.5 ml-auto self-center">{action}</span>
      ) : null}
    </div>
  );
}
