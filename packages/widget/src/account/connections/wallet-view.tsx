"use client";

import { cn } from "@/lib/cn";
import { StatusPill } from "@/ui/aomi/status-pill";
import { useState, type ReactNode } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  type IconComponent,
  LightningIcon,
  LockIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  SealCheckIcon,
  UserCheckIcon,
} from "@/icons/ui-icons";
import { shortAddress, type AomiAskMode } from "@aomi-labs/client";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { aomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import { EmptyState } from "@/ui/aomi/empty-state";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  ControlMenuCheck,
  ControlMenuTitle,
  ControlSelectChevron,
  controlMenuContentClass,
  controlMenuIconClass,
  controlMenuItemClass,
  controlSelectTriggerClass,
} from "@/controls/control-menu";
import { BrandMark } from "@/account/account-management/controls";

/** One wallet of the account, as the wallet view lists it. */
export type WalletViewRow = {
  /** An agent wallet's id; for another wallet a stable key of its own. */
  id: string;
  name: string;
  kind: "agent" | "sign-in";
  /** `AGENT_WALLET`, or the wallet app (`Privy`, `MetaMask`). */
  brand: string;
  addresses: readonly { family: "evm" | "svm"; address: string }[];
  /** The agent an agent wallet was made in. */
  agent?: string | null;
  paused?: boolean;
  /** Not made yet: shown until consent creates it. */
  pending?: ReactNode;
};

type AskModeOption = {
  id: AomiAskMode;
  label: string;
  description: string;
  Icon: IconComponent;
};

/**
 * The choices a connection has on an agent wallet. The portal is the owner:
 * it always approves, so it picks only between Ask and Instant.
 */
function askModeOptions(
  client: string,
  portal = false,
): [AskModeOption, ...AskModeOption[]] {
  const instant: AskModeOption = {
    id: "instant",
    label: "Instant",
    description: "Signs at once, nobody approves",
    Icon: LightningIcon,
  };
  if (portal)
    return [
      {
        id: "ask_client",
        label: "Ask",
        description: "You approve each action",
        Icon: UserCheckIcon,
      },
      instant,
    ];
  return [
    {
      id: "ask_aomi",
      label: "Ask on Aomi",
      description: "You approve each action in Aomi",
      Icon: UserCheckIcon,
    },
    {
      id: "ask_client",
      label: `Ask in ${client}`,
      description: `${client} can approve its own actions`,
      Icon: SealCheckIcon,
    },
    instant,
  ];
}

/** The pill the ask mode picker and the fixed ask mode share. */
const askModePill = cn(
  controlSelectTriggerClass,
  "border-aomi-border bg-aomi-raised inline-flex shrink-0 items-center border",
);

/** The composer's guard-policy menu, as a row's ask mode picker. */
export function AskModeSelect({
  wallet,
  client,
  askMode,
  portal = false,
  askOnly = false,
  disabled = false,
  onChange,
}: {
  wallet: string;
  /** The connection's name, for "Ask in <client>". */
  client: string;
  askMode: AomiAskMode;
  portal?: boolean;
  /** Every action waits for the owner: the ask mode is fixed at Ask on Aomi. */
  askOnly?: boolean;
  disabled?: boolean;
  onChange: (askMode: AomiAskMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = askModeOptions(client, portal);
  // The first option is the strictest: the picker's default and resting look.
  const [first] = options;
  const current = options.find((option) => option.id === askMode) ?? first;
  if (askOnly)
    return (
      <span className={cn(askModePill, "pointer-events-none")}>
        <LockIcon className="h-3 w-3 shrink-0 opacity-60" />
        <span className="truncate">{first.label}</span>
      </span>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={`${wallet}: ${current.label}`}
          disabled={disabled}
          className={cn(askModePill, askMode !== first.id && "text-aomi-fg")}
        >
          <current.Icon
            className={cn(
              "h-3 w-3 shrink-0",
              askMode === first.id && "opacity-60",
            )}
          />
          <span className="truncate">{current.label}</span>
          <ControlSelectChevron />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={4}
        avoidCollisions
        collisionPadding={8}
        onOpenAutoFocus={(event) => event.preventDefault()}
        // Above the sheet it opens in, like the rows' ⋯ menus.
        className={cn(controlMenuContentClass, "z-popover")}
      >
        <ControlMenuTitle>Approvals for {wallet}</ControlMenuTitle>
        <div className="space-y-0.5">
          {options.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === askMode}
              onClick={() => {
                setOpen(false);
                if (item.id !== askMode) onChange(item.id);
              }}
              className={controlMenuItemClass}
            >
              <span className={controlMenuIconClass}>
                <item.Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="type-meta block font-medium">
                  {item.label}
                </span>
                <span className="text-aomi-muted type-label block">
                  {item.description}
                </span>
              </span>
              <ControlMenuCheck selected={item.id === askMode} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A wallet Aomi holds no key for: every trade is signed in that wallet.
 * Drawn as a small secondary button, but not a control.
 */
export function FixedAskMode({ brand }: { brand: string }) {
  return (
    <span
      className={cn(
        aomiButton({ variant: "secondary", size: "sm" }),
        "pointer-events-none",
      )}
    >
      <NotePencilIcon />
      <span className="truncate">
        {/^siw[es]$/i.test(brand) ? "Sign with wallet" : `Sign in ${brand}`}
      </span>
    </span>
  );
}

/** "1–3 of 6" with ‹ ›, for a SectionHeader's action. */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, from + pageSize - 1);
  return (
    <div className="flex items-center gap-0.5">
      <span className="type-meta text-aomi-muted mr-1 tabular-nums">
        {from}–{to} of {total}
      </span>
      <button
        type="button"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        className={aomiButton({ variant: "ghost", size: "icon-sm" })}
      >
        <CaretLeftIcon className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Next page"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
        className={aomiButton({ variant: "ghost", size: "icon-sm" })}
      >
        <CaretRightIcon className="size-4" />
      </button>
    </div>
  );
}

/** A page of `items`, clamped as the list shrinks. */
export function usePage<T>(items: readonly T[], pageSize: number) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const at = Math.min(page, pages - 1);
  return {
    page: at,
    setPage,
    shown: items.slice(at * pageSize, at * pageSize + pageSize),
  };
}

const addressLine = (row: WalletViewRow) =>
  row.addresses.map((entry) => shortAddress(entry.address)).join(" · ") +
  (row.addresses.length === 1
    ? ` · ${row.addresses[0]!.family.toUpperCase()}`
    : "");

const KINDS = { agent: "Agent", "sign-in": "Sign-in" } as const;

/** Rows a page in the wallet view and a wallet's "Who can use it". */
export const PAGE_SIZE = 3;
/** Wallet count past which the wallet view offers search. */
const SEARCH_FROM = 5;

/**
 * Every wallet the account has, as one connection sees it: search (past
 * five wallets), kind chips, three rows a page, and each agent wallet's ask mode
 * picker. Wallets Aomi holds no key for show their fixed ask mode.
 */
export function WalletView({
  rows,
  client,
  askModes,
  onAskMode,
  portal = false,
  askOnly = false,
  disabled = false,
  title = "Your wallets",
  detail,
}: {
  rows: readonly WalletViewRow[];
  /** The connection's name, for "Ask in <client>". */
  client: string;
  /** Each agent wallet's ask mode, by row id. */
  askModes: Readonly<Record<string, AomiAskMode>>;
  onAskMode: (row: WalletViewRow, askMode: AomiAskMode) => void;
  portal?: boolean;
  askOnly?: boolean;
  disabled?: boolean;
  title?: string;
  detail?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [picked, setKind] = useState<WalletViewRow["kind"] | "all">("all");
  const kinds = [...new Set(rows.map((row) => row.kind))];
  // A chip whose kind is gone falls back to All.
  const kind = picked !== "all" && kinds.includes(picked) ? picked : "all";
  const q = query.trim().toLowerCase();
  const matches = rows.filter(
    (row) =>
      (kind === "all" || row.kind === kind) &&
      (!q ||
        row.name.toLowerCase().includes(q) ||
        row.addresses.some((entry) => entry.address.toLowerCase().includes(q))),
  );
  const { page, setPage, shown } = usePage(matches, PAGE_SIZE);
  return (
    <section className="flex w-full flex-col gap-2" data-wallet-view>
      <SectionHeader
        title={title}
        count={rows.length}
        detail={detail}
        action={
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={matches.length}
            onPage={setPage}
          />
        }
      />
      {rows.length > SEARCH_FROM ? (
        <label className="bg-aomi-surface rounded-control flex h-8 items-center gap-[7px] px-2.5">
          <MagnifyingGlassIcon className="text-aomi-muted size-3.5 shrink-0" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            aria-label="Search wallets"
            placeholder="Search wallets or addresses..."
            className="placeholder:text-aomi-muted type-control min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
      ) : null}
      {kinds.length > 1 ? (
        <Segmented
          label="Wallet kind"
          size="sm"
          className="self-start"
          value={kind}
          onChange={(next) => {
            setKind(next);
            setPage(0);
          }}
          options={[
            { value: "all" as const, label: "All" },
            ...kinds.map((entry) => ({ value: entry, label: KINDS[entry] })),
          ]}
        />
      ) : null}
      <ListGroup>
        {shown.map((row) => (
          <ListRow
            key={row.id}
            data-wallet-row={row.id}
            className="sm:flex-nowrap"
            leading={
              <BrandMark
                brand={row.brand}
                dot={row.paused || row.pending ? "off" : "on"}
                dim={row.paused}
              />
            }
            title={
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate">{row.name}</span>
                {row.agent ? (
                  <span className="type-meta text-aomi-muted shrink-0">
                    made in {row.agent}
                  </span>
                ) : null}
              </span>
            }
            description={row.pending ?? addressLine(row)}
            descriptionMono={!row.pending}
            trailing={
              row.kind !== "agent" ? (
                <FixedAskMode brand={row.brand} />
              ) : row.paused ? (
                <StatusPill>Paused</StatusPill>
              ) : (
                <AskModeSelect
                  wallet={row.name}
                  client={client}
                  askMode={askModes[row.id] ?? "ask_aomi"}
                  portal={portal}
                  askOnly={askOnly}
                  disabled={disabled}
                  onChange={(askMode) => onAskMode(row, askMode)}
                />
              )
            }
          />
        ))}
        {shown.length === 0 ? (
          <EmptyState
            compact
            title={rows.length ? "No wallet matches" : "No wallets yet"}
            description={
              rows.length ? `Nothing matches “${query}”.` : undefined
            }
          />
        ) : null}
      </ListGroup>
    </section>
  );
}
