import { cn } from "@/lib/cn";
import { CaretDownIcon, CaretRightIcon, PlusIcon } from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { Menu, MenuRow } from "@/ui/aomi/menu";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { PendingMark } from "@/ui/aomi/status-pill";
import { BrandMark } from "./controls";
import { Mono } from "./labels";
import {
  walletName,
  familySlots,
  familyTag,
  pendingHint,
  pendingVerb,
  rowEmail,
  rowTitle,
} from "./wallet-model";

/** Wallets of one family past which the picker offers search. */
const SEARCH_FROM = 6;

const slotClass =
  "type-meta text-aomi-muted flex h-11 min-w-0 items-center gap-3 px-4 text-left outline-none";
const slotButton = cn(
  slotClass,
  "hover:bg-aomi-hover focus-visible:bg-aomi-hover w-full transition-colors",
);

/**
 * The top of the wallets card: the wallet a request starts from on each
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
  onActivate?: (rows: WalletRow[]) => void;
  onAddWallet?: () => void;
}) {
  return (
    <div className="divide-aomi-border grid grid-cols-2 divide-x">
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
      {onAddWallet ? (
        <span className="flex size-5 shrink-0 items-center justify-center">
          <PlusIcon className="size-4" />
        </span>
      ) : null}
      <span className="type-row min-w-0 flex-1 truncate font-normal">
        {onAddWallet ? "Add a wallet" : "No wallet"}
      </span>
      {tag}
    </>
  );
  if (!onAddWallet) return <div className={slotClass}>{body}</div>;
  return (
    <button
      type="button"
      aria-label={`Add ${tag} wallet`}
      disabled={disabled}
      onClick={onAddWallet}
      className={slotButton}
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
  onActivate?: (rows: WalletRow[]) => void;
  onAddWallet?: () => void;
}) {
  const tag = familyTag(family);
  const { title } = rowTitle(current);
  // Nothing signs here yet: the slot says the step the chosen one needs.
  const step = current.active ? null : pendingHint(current);
  const body = (
    <>
      <span className={cn("shrink-0", !current.active && "opacity-60")}>
        <BrandMark brand={walletName(current)} size={18} box={20} />
      </span>
      <span
        className={cn(
          "type-row min-w-0 flex-1 truncate",
          !current.active ? "text-aomi-muted" : "text-aomi-fg",
        )}
      >
        {title}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        {current.active ? (
          <span
            aria-hidden
            className="bg-aomi-success size-1.5 shrink-0 rounded-full"
          />
        ) : (
          <>
            {/* On a phone the grey name and the arrow say it. */}
            <span className="@max-lg:hidden">
              {pendingVerb(current) ?? "Pick one"} <span aria-hidden>·</span>
            </span>
          </>
        )}
        {tag}
      </span>
    </>
  );
  // The only wallet there is: clicking the slot does that step. With others to
  // pick, the list opens instead, and the step is on the wallet's line in it.
  if (step && onActivate && rows.length === 1)
    return (
      <button
        type="button"
        aria-label={`${step} (${tag} ${title})`}
        disabled={disabled}
        onClick={() => onActivate([current])}
        className={slotButton}
      >
        {body}
        {current.activating ? (
          <PendingMark />
        ) : (
          <CaretRightIcon className="text-aomi-muted size-3.5 shrink-0" />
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
    return {
      id: row.key,
      label: rowTitle(row).title,
      detail: <Mono>{shortAddress(row.address)}</Mono>,
      keywords: [walletName(row), row.address, rowEmail(row)]
        .filter(Boolean)
        .join(" "),
      leading: <BrandMark brand={walletName(row)} size={20} box={20} />,
      end: row.activating ? (
        <PendingMark />
      ) : row.active ? undefined : (
        (pendingVerb(row) ?? undefined)
      ),
    };
  };
  return (
    <Menu
      label={`${tag} wallet: ${title}`}
      disabled={disabled}
      contentClassName="w-(--radix-popover-trigger-width) min-w-72"
      search={rows.length > SEARCH_FROM ? "wallets" : undefined}
      value={current.active ? current.key : ""}
      groups={groups.map((group) => ({
        label: group.label,
        options: group.rows.map(option),
      }))}
      onChange={(key) => {
        const row = rows.find((one) => one.key === key);
        if (row && !row.active) onActivate?.([row]);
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
        aria-label={`${tag} wallet: ${title}`}
        disabled={disabled}
        className={slotButton}
      >
        {body}
        {current.activating ? (
          <PendingMark />
        ) : (
          <CaretDownIcon className="text-aomi-muted size-3.5 shrink-0" />
        )}
      </button>
    </Menu>
  );
}
