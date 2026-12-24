import { cn } from "@/lib/cn";
import { CaretDownIcon, CaretRightIcon, PlusIcon } from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { Menu, MenuRow } from "@/ui/aomi/menu";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { PendingMark } from "@/ui/aomi/status-pill";
import { BrandMark } from "./controls";
import { FamilyTag } from "./family-tag";
import {
  walletName,
  familySlots,
  familyTag,
  pendingHint,
  rowEmail,
  rowTitle,
} from "./wallet-model";

/** An agent wallet lives on the server, so it is always ready to sign. */
const ready = (row: WalletRow) => row.kind === "agent" || row.connected;

/**
 * The top of Wallets & access: the address a request starts from for each
 * family. It is a default, not a limit: Aomi may act from the account's other
 * wallets. Each slot opens a picker over every address of that family.
 */
export function SignsWithStrip({
  rows,
  disabled,
  onActivate,
  onAddWallet,
}: {
  rows: readonly WalletRow[];
  disabled: boolean;
  onActivate?: (row: WalletRow) => void;
  onAddWallet?: () => void;
}) {
  return (
    <div className="divide-aomi-border grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
      {familySlots(rows).map((slot) =>
        slot.current ? (
          <FamilySlot
            key={slot.family}
            family={slot.family}
            rows={slot.rows}
            current={slot.current}
            disabled={disabled}
            onActivate={onActivate}
            onAddWallet={onAddWallet}
          />
        ) : (
          <EmptySlot
            key={slot.family}
            family={slot.family}
            disabled={disabled}
            onAddWallet={onAddWallet}
          />
        ),
      )}
    </div>
  );
}

/** A family with no address: the same slot, muted, offering to add one. */
function EmptySlot({
  family,
  disabled,
  onAddWallet,
}: {
  family: WalletFamily;
  disabled: boolean;
  onAddWallet?: () => void;
}) {
  const tag = familyTag(family);
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="type-meta text-aomi-muted flex items-center gap-1.5">
          <FamilyTag family={family} />
          default wallet
        </span>
        <span className="type-control text-aomi-muted flex items-center gap-1.5 truncate">
          {onAddWallet ? <PlusIcon className="size-3.5 shrink-0" /> : null}
          {onAddWallet ? `Add ${tag} wallet` : `No ${tag} wallet`}
        </span>
      </span>
    </>
  );
  const className = "flex min-w-0 items-center gap-2 px-4 py-2.5 text-left";
  if (!onAddWallet) return <div className={className}>{body}</div>;
  return (
    <button
      type="button"
      aria-label={`Add ${tag} wallet`}
      disabled={disabled}
      onClick={onAddWallet}
      className={cn(
        className,
        "hover:bg-aomi-hover focus-visible:bg-aomi-hover transition-colors outline-none",
      )}
    >
      {body}
    </button>
  );
}

function FamilySlot({
  family,
  rows,
  current,
  disabled,
  onActivate,
  onAddWallet,
}: {
  family: WalletFamily;
  rows: WalletRow[];
  current: WalletRow;
  disabled: boolean;
  onActivate?: (row: WalletRow) => void;
  onAddWallet?: () => void;
}) {
  const tag = familyTag(family);
  const hint = current.active ? null : pendingHint(current);
  // Nothing signs here yet: the slot shows the chosen address waiting for its
  // step, and clicking it does that step, like its row below.
  if (!current.active && hint && onActivate)
    return (
      <button
        type="button"
        aria-label={`${hint} (${tag} ${rowTitle(current).title})`}
        disabled={disabled}
        onClick={() => onActivate(current)}
        className="hover:bg-aomi-hover focus-visible:bg-aomi-hover group relative flex min-w-0 items-center gap-2 px-4 py-2.5 text-left transition-colors outline-none"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-meta text-aomi-muted flex items-center gap-1.5">
            <FamilyTag family={family} />
            default wallet
          </span>
          <span className="flex min-w-0 items-center gap-1.5 opacity-60">
            <BrandMark
              brand={walletName(current)}
              dot={ready(current) ? "on" : "off"}
              size={13}
              box={16}
            />
            <span className="type-control truncate font-medium">
              {rowTitle(current).title}
              <span className="text-aomi-muted font-normal">
                {" · "}
                <span className="font-mono">
                  {shortAddress(current.address)}
                </span>
                {rowEmail(current) ? ` · ${rowEmail(current)}` : null}
              </span>
            </span>
          </span>
        </span>
        {current.activating ? (
          <PendingMark />
        ) : (
          // Overlays the line's end on hover, so the email gets the full width.
          <span
            data-hint
            className="type-meta text-aomi-muted from-aomi-hover pointer-events-none absolute inset-y-0 right-0 hidden items-center gap-0.5 bg-gradient-to-l from-70% to-transparent pr-3.5 pl-10 whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-fine:inline-flex"
          >
            {hint}
            <CaretRightIcon className="size-3" />
          </span>
        )}
      </button>
    );
  const groups = [
    {
      label: "Sign-in wallets",
      rows: rows.filter((row) => row.kind !== "agent"),
    },
    {
      label: "Agent wallets",
      rows: rows.filter((row) => row.kind === "agent"),
    },
  ];
  const option = (row: WalletRow) => {
    const hint = pendingHint(row);
    return {
      id: row.key,
      label: rowTitle(row).title,
      detail: [shortAddress(row.address), rowEmail(row)]
        .filter(Boolean)
        .join(" · "),
      leading: (
        <BrandMark
          brand={walletName(row)}
          dot={ready(row) ? "on" : "off"}
          size={16}
          box={20}
        />
      ),
      trailing: row.activating ? (
        <PendingMark />
      ) : hint && !row.active ? (
        <span data-hint className="type-meta text-aomi-muted">
          {hint}
        </span>
      ) : undefined,
    };
  };
  return (
    <Menu
      label={`${tag} default wallet: ${rowTitle(current).title}`}
      disabled={disabled}
      contentClassName="w-80"
      value={current.active ? current.key : ""}
      groups={groups.map((group) => ({
        label: group.label,
        options: group.rows.map(option),
      }))}
      onChange={(key) => {
        const row = rows.find((one) => one.key === key);
        if (row && !row.active) onActivate?.(row);
      }}
      footer={
        onAddWallet &&
        ((close) => (
          <MenuRow
            label="Add a wallet"
            leading={<PlusIcon />}
            onClick={() => {
              close();
              onAddWallet();
            }}
          />
        ))
      }
    >
      <button
        type="button"
        aria-label={`${tag} default wallet: ${rowTitle(current).title}`}
        disabled={disabled}
        className="hover:bg-aomi-hover focus-visible:bg-aomi-hover flex min-w-0 items-center gap-2 px-4 py-2.5 text-left transition-colors outline-none"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-meta text-aomi-muted flex items-center gap-1.5">
            <FamilyTag family={family} />
            default wallet
          </span>
          <span
            className={cn(
              "flex min-w-0 items-center gap-1.5",
              !current.active && !current.connected && "opacity-60",
            )}
          >
            <BrandMark brand={walletName(current)} size={13} box={16} />
            <span className="type-control truncate font-medium">
              {rowTitle(current).title}
              <span className="text-aomi-muted font-normal">
                {" · "}
                <span className="font-mono">
                  {shortAddress(current.address)}
                </span>
                {rowEmail(current) ? ` · ${rowEmail(current)}` : null}
              </span>
            </span>
          </span>
        </span>
        <CaretDownIcon className="text-aomi-fg size-4 shrink-0" />
      </button>
    </Menu>
  );
}
