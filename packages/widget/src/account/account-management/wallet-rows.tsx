import type { ReactNode } from "react";
import {
  ArrowsLeftRightIcon,
  type IconComponent,
  LinkBreakIcon,
  LinkIcon,
  SealCheckIcon,
  UserCheckIcon,
  UserMinusIcon,
} from "@/icons/ui-icons";
import { shortAddress, type AomiServiceLocation } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { RowCaret } from "@/ui/aomi/action-row";
import { PendingMark } from "@/ui/aomi/status-pill";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { BrandMark, addressColumn } from "./controls";
import { familyTag, type SignInWallet } from "./wallet-model";

/** A word on how a wallet stands, behind its own small icon. */
export type WalletStatus = { Icon: IconComponent; label: string };

/** Whether this device can sign with a wallet right now. */
function signInStatus({
  rows,
  login,
  unlinked,
}: SignInWallet): WalletStatus | undefined {
  if (unlinked) return { Icon: SealCheckIcon, label: "Verify to add it" };
  if (!rows.length) return undefined;
  const here = rows.some((row) => row.connected);
  if (login)
    return here
      ? { Icon: UserCheckIcon, label: "Signed in" }
      : { Icon: UserMinusIcon, label: "Signed out" };
  if (here) return { Icon: LinkIcon, label: "Connected" };
  return rows.some((row) => row.pendingStep === "switch")
    ? { Icon: ArrowsLeftRightIcon, label: "Other account open" }
    : { Icon: LinkBreakIcon, label: "Not connected" };
}

/** An address under its family: green while Aomi uses it there, else grey. */
function Address({ row }: { row: WalletRow }) {
  return (
    <span
      data-wallet-row={row.key}
      data-active={row.active || undefined}
      title={row.address}
      className={cn(
        "type-address flex items-center gap-1.5 whitespace-nowrap",
        row.active ? "text-aomi-fg" : "text-aomi-muted",
        !row.connected && row.kind !== "agent" && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          row.active ? "bg-aomi-success" : "bg-aomi-muted-soft",
        )}
      />
      {shortAddress(row.address)}
    </span>
  );
}

/**
 * One wallet of any kind on one line: its mark, name, what it is and how it
 * stands, then its address under each family. The whole line opens it; which
 * wallet Aomi uses is picked in the strip above. On a phone the grey text
 * goes under the name and the addresses stack.
 */
export function WalletLine({
  rows,
  name,
  brand,
  note,
  minorNote = false,
  status,
  detail,
  making,
  dim = false,
  busy = false,
  pending,
  action = "Manage",
  onOpen,
}: {
  rows: readonly WalletRow[];
  name: string;
  brand: string | AomiServiceLocation;
  /** What it is, e.g. its app or the login's email. */
  note?: ReactNode;
  /** A note a phone can do without: the status alone fits there. */
  minorNote?: boolean;
  /** An icon and a word, or a mark of its own, e.g. Paused. */
  status?: WalletStatus | ReactNode;
  /** In place of the addresses. */
  detail?: ReactNode;
  /** In place of an address the wallet doesn't have yet. */
  making?: Partial<Record<WalletFamily, "making" | "stopped">>;
  /** Greys the mark, e.g. a paused wallet. */
  dim?: boolean;
  busy?: boolean;
  pending: string | null;
  /** What opening it does, for its accessible name. */
  action?: string;
  onOpen?: () => void;
}) {
  const working =
    busy ||
    rows.some((row) => row.activating || pending?.endsWith(`:${row.key}`));
  return (
    <button
      type="button"
      data-wallet={name}
      data-active={rows.some((row) => row.active) || undefined}
      aria-label={[
        action,
        name,
        ...rows.map((row) =>
          row.active
            ? `${shortAddress(row.address)} in use`
            : shortAddress(row.address),
        ),
      ].join(" ")}
      disabled={!onOpen}
      onClick={onOpen}
      className="hover:bg-aomi-hover focus-visible:ring-aomi-ring flex min-h-11 w-full items-center gap-3 px-4 py-1.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset @max-lg:gap-2.5"
    >
      <BrandMark brand={brand} dim={dim} size={18} box={20} />
      <span className="flex min-w-0 flex-1 items-center gap-2 @max-lg:flex-col @max-lg:items-start @max-lg:gap-0">
        <span className="type-row max-w-full truncate">{name}</span>
        <span className="type-meta text-aomi-muted flex max-w-full min-w-0 items-center gap-1.5">
          {note ? (
            <span className={cn("truncate", minorNote && "@max-lg:hidden")}>
              {note}
            </span>
          ) : null}
          {note && status ? (
            <span aria-hidden className={cn(minorNote && "@max-lg:hidden")}>
              ·
            </span>
          ) : null}
          {isStatus(status) ? (
            <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
              <status.Icon aria-hidden className="size-3.5" />
              {status.label}
            </span>
          ) : (
            status
          )}
        </span>
      </span>
      {detail ?? (
        <span className="flex shrink-0 @max-lg:flex-col">
          {(["evm", "svm"] as const).map((family) => {
            const row = rows.find((one) => one.family === family);
            return (
              <span
                key={family}
                className={cn(
                  "flex items-center",
                  addressColumn[family],
                  !row && !making?.[family] && "@max-lg:hidden",
                )}
              >
                {row ? (
                  <Address row={row} />
                ) : making?.[family] ? (
                  // Over the address, past its dot.
                  <span className="type-meta text-aomi-muted pl-3 whitespace-nowrap">
                    {making[family] === "making" ? (
                      <PendingMark label="Being made" />
                    ) : (
                      "Stopped"
                    )}
                  </span>
                ) : null}
              </span>
            );
          })}
        </span>
      )}
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {working ? <PendingMark /> : <RowCaret />}
      </span>
    </button>
  );
}

const isStatus = (value: unknown): value is WalletStatus =>
  typeof value === "object" && value !== null && "Icon" in value;

/** A wallet you sign with: an app, e.g. MetaMask, or a Privy login. */
export function SignInWalletRow({
  wallet,
  making = false,
  pending,
  onManage,
  onVerify,
}: {
  wallet: SignInWallet;
  /** Signed in here, and the login's wallets are on their way. */
  making?: boolean;
  pending: string | null;
  onManage: (wallet: SignInWallet) => void;
  onVerify?: () => void;
}) {
  const { login, rows, unlinked } = wallet;
  return (
    <WalletLine
      rows={rows}
      name={wallet.name}
      brand={wallet.brand}
      note={wallet.note}
      status={signInStatus(wallet)}
      making={making ? { evm: "making", svm: "making" } : undefined}
      busy={
        login !== undefined &&
        (pending === `provider:${login.key}` ||
          pending === `remove-login:${login.key}`)
      }
      pending={pending}
      action={unlinked ? "Verify" : "Manage"}
      onOpen={unlinked ? onVerify : () => onManage(wallet)}
    />
  );
}

/** The heading of a part of the wallets card, over the address columns. */
export function WalletBand({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="type-meta text-aomi-muted flex min-h-9 items-center gap-3 px-4 pt-1.5">
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="shrink-0">{title}</span>
        {detail ? <span className="truncate">{detail}</span> : null}
        {action}
      </span>
      <span aria-hidden className="flex shrink-0 @max-lg:hidden">
        {(["evm", "svm"] as const).map((family) => (
          // Over the address, past its dot.
          <span key={family} className={cn(addressColumn[family], "pl-3")}>
            {familyTag(family)}
          </span>
        ))}
      </span>
      <span className="w-3.5 shrink-0" />
    </div>
  );
}
