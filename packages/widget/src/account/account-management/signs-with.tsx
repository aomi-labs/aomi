import { cn } from "@/lib/cn";
import { CaretDownIcon, CaretRightIcon, PlusIcon } from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { Menu, MenuRow } from "@/ui/aomi/menu";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { PendingMark } from "@/ui/aomi/status-pill";
import { BrandMark } from "./controls";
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

const slotClass =
  "flex min-w-0 items-center gap-3 px-4 py-3 text-left outline-none";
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
    <span className="min-w-0">
      <span className="type-meta text-aomi-muted block">No {tag} wallet</span>
      {onAddWallet ? (
        <span className="type-row flex items-center gap-1.5">
          <PlusIcon className="size-3.5 shrink-0" />
          Add one
        </span>
      ) : null}
    </span>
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
      <span className={cn("@max-md:hidden", !current.active && "opacity-60")}>
        <BrandMark brand={walletName(current)} size={20} box={24} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-meta text-aomi-muted flex items-center gap-1.5">
          {current.active ? (
            <span
              aria-hidden
              className="bg-aomi-success size-1.5 shrink-0 rounded-full"
            />
          ) : null}
          <span className="truncate">
            {current.active
              ? `Active on ${tag}`
              : `${tag} · ${step ?? "Pick one"}`}
          </span>
        </span>
        <span
          className={cn("type-row block truncate", step && "text-aomi-muted")}
        >
          {title}
        </span>
      </span>
    </>
  );
  // Clicking the slot does that step, like the wallet's row below.
  if (step && onActivate)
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
      label={`${tag} wallet: ${title}`}
      disabled={disabled}
      contentClassName="w-80"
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
        <CaretDownIcon className="text-aomi-muted size-3.5 shrink-0" />
      </button>
    </Menu>
  );
}
