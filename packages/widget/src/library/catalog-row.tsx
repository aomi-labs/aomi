"use client";
import {
  asksForMore,
  type AomiPackage,
  type AomiPublicPackage,
} from "@aomi-labs/client";
import {
  ChatCircleIcon,
  CircleNotchIcon,
  KeyIcon,
  PlusIcon,
  SealCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { StatusPill } from "@/ui/aomi/status-pill";
import { PackageTile } from "@/icons/package-mark";
import { packageIconUrl } from "@/icons/preview-package-icons";
import type { ReactNode } from "react";
import { isAccountRow, packageAction, publisher } from "./model";

/** What a package row shows: the Library row and Build's agent packages. */
export type PackageSummaryRow = Pick<
  AomiPublicPackage,
  "id" | "display_name" | "description" | "icon_url" | "verified"
>;

/** Aomi's mark on a package: the verified check, or "Unverified". */
export function VerificationMark({ verified }: { verified: boolean }) {
  return verified ? (
    <SealCheckIcon
      role="img"
      aria-label="Verified"
      className="text-aomi-accent-strong inline size-3.5 shrink-0 align-[-2px]"
    />
  ) : (
    <StatusPill tone="warning">Unverified</StatusPill>
  );
}

/** An agent that runs one of its own unverified packages. */
export const UnverifiedAgentMark = () => (
  <StatusPill tone="warning">Includes unverified packages</StatusPill>
);

/** A package Aomi delisted. */
export const RemovedMark = () => (
  <StatusPill tone="warning">Removed by Aomi</StatusPill>
);

/** "by publisher" and Aomi's mark. */
export function Publisher({ row }: { row: Pick<AomiPublicPackage, "id" | "verified"> }) {
  return (
    <span className="type-meta text-aomi-muted inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
      by {publisher(row)}
      <VerificationMark verified={row.verified} />
    </span>
  );
}

/** Reopens the consent review for an enabled package whose live release asks for more. */
export function AsksForMore({
  row,
  busy,
  onToggle,
}: {
  row: AomiPublicPackage;
  busy: boolean;
  onToggle: PackageActions["onToggle"];
}) {
  return isAccountRow(row) && asksForMore(row) ? (
    <AomiButton size="sm" disabled={busy} onClick={() => onToggle(row, true)}>
      Asks for more
    </AomiButton>
  ) : null;
}

/**
 * A package's logo, name, "by publisher" and one-line description: the body of
 * a Library row, shared with hosts that list packages (Build's agent page).
 */
export function PackageSummary({
  row,
  dimmed = false,
  badge,
}: {
  row: PackageSummaryRow;
  /** Greyed logo, for a package turned off in this account. */
  dimmed?: boolean;
  /** Small mark after the publisher, e.g. a Private pill. */
  badge?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span className={cn("flex", dimmed && "opacity-45 grayscale")}>
        <PackageTile iconUrl={packageIconUrl(row)} />
      </span>
      <span className="block min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="type-row truncate">{row.display_name}</span>
          <Publisher row={row} />
          {badge}
        </span>
        <span className="type-meta text-aomi-muted mt-0.5 block truncate">
          {row.description}
        </span>
      </span>
    </span>
  );
}

/** What a row or the detail footer can do with a package. */
export interface PackageActions {
  onUse: (row: AomiPackage) => void;
  onToggle: (row: AomiPackage, enabled: boolean) => void;
  onConnect: (row: AomiPackage) => void;
}

/**
 * A row's first action: its icon, opening to its label only while the row is
 * hovered or its button has keyboard focus. Being selected does not open it.
 */
function ActionLabel({ children }: { children: string }) {
  return (
    <span className="grid grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-slow ease-aomi group-hover:grid-cols-[1fr] group-hover:opacity-100 group-has-[:focus-visible]:grid-cols-[1fr] group-has-[:focus-visible]:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden">
      <span className="min-w-0 overflow-hidden">
        <span className="pl-1.5">{children}</span>
      </span>
    </span>
  );
}

const ROW_ACTION =
  "gap-0 px-1.5 group-data-selected:bg-[color-mix(in_srgb,var(--aomi-fg)_8%,var(--aomi-surface-2))] group-data-selected:hover:bg-[color-mix(in_srgb,var(--aomi-fg)_13%,var(--aomi-surface-2))] max-md:h-9 max-md:px-[11px]";

function RowAction({
  row,
  busy,
  onUse,
  onToggle,
  onConnect,
}: { row: AomiPackage; busy: boolean } & PackageActions) {
  if (busy)
    return (
      <CircleNotchIcon
        aria-label="Saving"
        className="text-aomi-muted mx-2 size-4 shrink-0 animate-spin"
      />
    );
  switch (packageAction(row)) {
    case "use":
      return (
        <AomiButton
          size="sm"
          aria-label={`Use in chat: ${row.display_name}`}
          className={ROW_ACTION}
          onClick={() => onUse(row)}
        >
          <ChatCircleIcon />
          <ActionLabel>Use in chat</ActionLabel>
        </AomiButton>
      );
    case "turn_on":
      return (
        <AomiButton
          size="sm"
          aria-label={`Turn on ${row.display_name}`}
          className={ROW_ACTION}
          onClick={() => onToggle(row, true)}
        >
          <PlusIcon />
          <ActionLabel>Turn on</ActionLabel>
        </AomiButton>
      );
    case "connect":
      return (
        <AomiButton
          variant="ghost"
          size="sm"
          aria-label={`Connect ${row.display_name}`}
          className="bg-aomi-warning-tint hover:bg-aomi-hover hover:text-aomi-fg text-aomi-warning-ink gap-0 px-1.5 max-md:h-9 max-md:px-[11px]"
          onClick={() => onConnect(row)}
        >
          <KeyIcon />
          <ActionLabel>Connect</ActionLabel>
        </AomiButton>
      );
    case "unavailable":
      return (
        <span className="type-meta text-aomi-muted shrink-0 max-md:hidden">
          Not in this agent
        </span>
      );
  }
}

/** One package in the list: its details, and beside them its first action. */
export function CatalogRow({
  row,
  selected,
  busy,
  onSelect,
  ...actions
}: {
  row: AomiPublicPackage;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
} & PackageActions) {
  const account = isAccountRow(row) ? row : null;
  return (
    <article
      data-selected={selected || undefined}
      className={cn(
        "rounded-control group flex min-h-14 items-center pr-2.5 transition-colors",
        selected ? "bg-aomi-accent-subtle" : "hover:bg-aomi-hover",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-label={`Open ${row.display_name} details`}
        aria-current={selected || undefined}
        className="rounded-control focus-visible:ring-aomi-ring flex min-w-0 flex-1 items-center gap-3 self-stretch px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <PackageSummary
          row={row}
          dimmed={account !== null && !account.enabled}
          badge={
            account?.listing === "delisted" ? (
              <RemovedMark />
            ) : account && !account.listed ? (
              <StatusPill tone="accent">Private</StatusPill>
            ) : null
          }
        />
      </button>
      <AsksForMore row={row} busy={busy} onToggle={actions.onToggle} />
      {account ? <RowAction row={account} busy={busy} {...actions} /> : null}
    </article>
  );
}
