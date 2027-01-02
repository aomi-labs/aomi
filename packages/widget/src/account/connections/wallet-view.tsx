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
  NotePencilIcon,
  SealCheckIcon,
  UserCheckIcon,
} from "@/icons/ui-icons";
import { shortAddress, type AomiAskMode } from "@aomi-labs/client";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SearchField } from "@/ui/aomi/search-field";
import { SectionHeader } from "@/ui/aomi/section-header";
import { aomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import { EmptyState } from "@/ui/aomi/empty-state";
import { Menu, menuTriggerClass } from "@/ui/aomi/menu";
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
  telegram = false,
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
      label: telegram ? "Ask in Aomi" : "Ask",
      description: "You approve each action in Aomi",
      Icon: UserCheckIcon,
    },
    {
      id: "ask_client",
      label: `Ask in ${client}`,
      description: telegram
        ? "You approve each action in Telegram"
        : `${client} can approve its own actions`,
      Icon: SealCheckIcon,
    },
    instant,
  ];
}

const askModeLabel = (askMode: AomiAskMode | undefined, client: string) => {
  const options = askModeOptions(client);
  return (options.find(({ id }) => id === askMode) ?? options[0]).label;
};

/** A row's ask mode picker. */
export function AskModeSelect({
  wallet,
  client,
  askMode,
  portal = false,
  askOnly = false,
  telegramLink = false,
  telegram = telegramLink,
  disabled = false,
  onChange,
}: {
  wallet: string;
  /** The connection's name, for "Ask in <client>". */
  client: string;
  askMode: AomiAskMode;
  portal?: boolean;
  /** Every action waits for the owner: the ask mode is fixed at Ask. */
  askOnly?: boolean;
  telegramLink?: boolean;
  telegram?: boolean;
  disabled?: boolean;
  onChange: (askMode: AomiAskMode) => void;
}) {
  const options = askModeOptions(
    telegram && !telegramLink ? "Telegram" : client,
    portal,
    telegram,
  );
  // The first option is the strictest: the picker's default and resting look.
  const [first] = options;
  const current = options.find((option) => option.id === askMode) ?? first;
  if (askOnly)
    return (
      <span className={cn(menuTriggerClass(), "pointer-events-none h-7")}>
        <LockIcon className="size-4 shrink-0" />
        <span className="truncate">{first.label}</span>
      </span>
    );
  return (
    <Menu
      label={`${wallet}: ${current.label}`}
      className="h-7"
      align="end"
      disabled={disabled}
      value={current.id}
      groups={[
        {
          label: `Approvals for ${wallet}`,
          options: options
            .filter(({ id }) => !telegramLink || id !== "instant")
            .map(({ id, label, description, Icon }) => ({
              id,
              label,
              detail: description,
              leading: <Icon />,
            })),
        },
      ]}
      trigger={
        <>
          <current.Icon className="size-4 shrink-0" />
          <span className="truncate">{current.label}</span>
        </>
      }
      onChange={(id) => {
        if (id !== askMode) onChange(id as AomiAskMode);
      }}
    />
  );
}

/**
 * A wallet Aomi holds no key for: every trade is signed in that wallet.
 * Drawn as a small secondary button, but not a control.
 */
export function FixedAskMode() {
  return (
    <span
      className={cn(
        aomiButton({ variant: "secondary", size: "sm" }),
        "pointer-events-none",
      )}
    >
      <NotePencilIcon />
      Sign in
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
  telegramLink = false,
  telegram = telegramLink,
  disabled = false,
  title = "Your wallets",
  detail,
  pausedAskMode = false,
  compact = false,
}: {
  rows: readonly WalletViewRow[];
  /** The connection's name, for "Ask in <client>". */
  client: string;
  /** Each agent wallet's ask mode, by row id. */
  askModes: Readonly<Partial<Record<string, AomiAskMode>>>;
  onAskMode: (row: WalletViewRow, askMode: AomiAskMode) => void;
  portal?: boolean;
  askOnly?: boolean;
  telegramLink?: boolean;
  telegram?: boolean;
  disabled?: boolean;
  /** Null where the host already names the list. */
  title?: string | null;
  detail?: ReactNode;
  /** Also name the ask mode a paused wallet keeps. */
  pausedAskMode?: boolean;
  /** Agent wallets only: one address and no mark, since they all share Aomi's. */
  compact?: boolean;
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
  const pager = (
    <Pager
      page={page}
      pageSize={PAGE_SIZE}
      total={matches.length}
      onPage={setPage}
    />
  );
  return (
    <section className="flex w-full flex-col gap-2" data-wallet-view>
      {title !== null ? (
        <SectionHeader
          title={title}
          count={rows.length}
          detail={detail}
          action={pager}
        />
      ) : rows.length > PAGE_SIZE ? (
        <div className="flex justify-end">{pager}</div>
      ) : null}
      {rows.length > SEARCH_FROM ? (
        <SearchField
          query={query}
          onQueryChange={(next) => {
            setQuery(next);
            setPage(0);
          }}
          label="Search wallets"
          placeholder="Search wallets or addresses"
          shortcut={null}
          clearOnEscape
        />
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
            className={
              telegram
                ? "sm:flex-wrap [&>div:first-child]:basis-44 [&>div:last-child]:ml-auto [&>div:last-child]:max-w-full"
                : undefined
            }
            leading={
              compact ? undefined : (
                <BrandMark
                  brand={row.brand}
                  dot={row.paused || row.pending ? "off" : "on"}
                  dim={row.paused}
                />
              )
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
            description={
              row.pending ??
              (compact
                ? row.addresses[0] && shortAddress(row.addresses[0].address)
                : addressLine(row))
            }
            descriptionMono={!row.pending}
            trailing={
              row.kind !== "agent" ? (
                <FixedAskMode />
              ) : row.paused ? (
                <>
                  {pausedAskMode ? (
                    <span className="type-meta text-aomi-muted">
                      {askModeLabel(askModes[row.id], client)}
                    </span>
                  ) : null}
                  <StatusPill>Paused</StatusPill>
                </>
              ) : (
                <AskModeSelect
                  wallet={row.name}
                  client={client}
                  askMode={askModes[row.id] ?? "ask_aomi"}
                  portal={portal}
                  askOnly={askOnly}
                  telegram={telegram}
                  telegramLink={telegramLink}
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
