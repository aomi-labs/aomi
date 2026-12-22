"use client";

import { cn } from "@/lib/cn";
import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  LinkBreakIcon,
  PencilSimpleIcon,
  PlusIcon,
  RobotIcon,
  SlidersHorizontalIcon,
} from "@/icons/ui-icons";
import { useDisplayQuery } from "@aomi-labs/react";
import type {
  AomiAccountConnection,
  AomiConnectionKind,
} from "@aomi-labs/client";
import { AomiSheet } from "@/ui/aomi/aomi-sheet";
import { aomiButton } from "@/ui/aomi/button";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { ListGroup, listGroupClass } from "@/ui/aomi/list-group";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import { SectionHeader } from "@/ui/aomi/section-header";
import { ActionRow } from "@/ui/aomi/action-row";
import { ChoiceRow, SheetHeader } from "@/wallet/picker/sheet-parts";
import { useShellAomi } from "@/account/transport";
import {
  ActionsMenu,
  Divider,
  rowStart,
  type MenuItem,
} from "@/account/account-management/controls";
import { connectionsQuery } from "@/account/account-queries";
import { ExpandableRow } from "@/account/account-management/expandable-row";
import { CHILD_INDENT } from "@/account/account-management/wallet-rows";
import { withAgent } from "@/account/account-management/labels";
import { plural } from "@/account/account-management/wallet-model";
import { ConnectAppSheet } from "./connect-app-sheet";
import { ConnectionMark } from "./connection-mark";

// Opened from a row's menu, so it loads only then.
const ConnectionManage = lazy(() =>
  import("./connection-manage").then((module) => ({
    default: module.ConnectionManage,
  })),
);

/** The Connections card's bands, in order. */
const BANDS: {
  title: string;
  detail: string;
  kinds: readonly AomiConnectionKind[];
}[] = [
  { title: "Websites", detail: "Aomi in your browser", kinds: ["portal"] },
  {
    title: "Chat bots",
    detail: "Bots you trade with in chat",
    kinds: ["telegram"],
  },
  {
    title: "AI assistants",
    detail: "ChatGPT, Claude and other MCP clients",
    kinds: ["ai"],
  },
  {
    title: "Terminal and apps",
    detail: "The CLI, the SDK and apps you signed in to",
    kinds: ["cli", "app"],
  },
];

export const KIND_LABEL: Record<AomiConnectionKind, string> = {
  portal: "This website",
  ai: "AI client",
  app: "App",
  cli: "Terminal",
  telegram: "Telegram",
};

/** `Oct 15`. */
const shortDate = (at: number) =>
  new Date(at * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

/** `used 2 h ago`, `used yesterday`, `used Oct 15`. */
export function usedLabel(at: number, now = Date.now()): string {
  const seconds = Math.max(0, now / 1000 - at);
  if (seconds < 60) return "used just now";
  if (seconds < 3_600) return `used ${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `used ${Math.floor(seconds / 3_600)} h ago`;
  if (seconds < 172_800) return "used yesterday";
  return `used ${shortDate(at)}`;
}

const botMark = (
  <span
    aria-hidden
    className="text-aomi-fg flex size-8 shrink-0 items-center justify-center"
  >
    <RobotIcon className="size-4.5" />
  </span>
);

const liveWallets = (row: AomiAccountConnection) =>
  row.wallets.filter((wallet) => !wallet.archived);

/**
 * A connection's title. A Telegram bot's is your own name for it, else the
 * agent it is locked to, else its @handle.
 */
export function connectionTitle(row: AomiAccountConnection): string {
  if (row.kind !== "telegram") return row.name;
  const handle = row.telegram?.bot;
  if (handle && row.name !== handle) return row.name;
  return row.agent?.label ?? row.name;
}

/**
 * `AI client · [agent] Hoodit · Instant on 1 wallet · used 2 h ago`. A
 * Telegram bot is titled by its agent already, so its line starts with its
 * @handle instead.
 */
function description(row: AomiAccountConnection): ReactNode {
  const used = row.last_used_at === null ? null : usedLabel(row.last_used_at);
  if (row.kind === "portal")
    return [KIND_LABEL.portal, "all agent wallets"].join(" · ");
  const telegram = row.kind === "telegram";
  const handle =
    telegram && row.telegram?.bot !== connectionTitle(row)
      ? row.telegram?.bot
      : null;
  const lead =
    handle ?? (telegram ? null : (row.detail ?? KIND_LABEL[row.kind]));
  const instant = liveWallets(row).filter(
    (wallet) => wallet.ask_mode === "instant",
  ).length;
  const mode = instant ? `Instant on ${plural(instant, "wallet")}` : null;
  return (
    <>
      {lead}
      {telegram ? null : withAgent(row.agent)}
      {lead && (mode || used) ? " · " : null}
      {mode}
      {mode && used ? " · " : null}
      {used && <span className="font-mono">{used}</span>}
    </>
  );
}

/** `@hyperlabai_bot · Telegram bot · connected Oct 16`, under a Manage sheet's title. */
function sheetDescription(row: AomiAccountConnection): string {
  return [
    row.kind === "telegram" && row.telegram?.bot !== connectionTitle(row)
      ? row.telegram?.bot
      : null,
    row.kind === "telegram"
      ? "Telegram bot"
      : (row.detail ?? KIND_LABEL[row.kind]),
    row.connected_at === null
      ? null
      : `connected ${shortDate(row.connected_at)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Settings › Connections: who uses the account, and which wallets each may
 * use. Telegram is linked once for the account, so its bots sit under one
 * Telegram row.
 */
export function ConnectionsSettings() {
  const aomi = useShellAomi();
  const query = useDisplayQuery(connectionsQuery(aomi));
  const { confirm, dialog } = useConfirmDialog();
  const { rename, dialog: renameDialog } = useRenameDialog();
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [managing, setManaging] = useState<string | null>(null);
  const [telegramSheet, setTelegramSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (query.isPending) return <LoadingPane label="Loading connections" />;
  const rows = query.data?.connections ?? [];
  const bots = rows.filter((row) => row.kind === "telegram");

  const run = async (key: string, action: () => Promise<unknown>) => {
    if (pending) return false;
    setPending(key);
    setError(null);
    try {
      await action();
      await query.refetch();
      return true;
    } catch (cause) {
      setError(
        (cause as { code?: string }).code === "cannot_unlink_last_login_factor"
          ? "Telegram is your only way to sign in. Add another sign-in first."
          : "Couldn’t save that. Try again.",
      );
      return false;
    } finally {
      setPending(null);
    }
  };
  const settings = aomi.account.connections;
  const startRename = (row: AomiAccountConnection) => {
    setManaging(null);
    rename({
      title: "Rename connection",
      description: "Only you see this name.",
      value: row.name,
      maxLength: 40,
      onSave: (name) =>
        run(row.key, () =>
          settings.setConnectionSettings(row.key, { label: name || null }),
        ),
    });
  };
  const remove = async (row: AomiAccountConnection) => {
    setManaging(null);
    if (
      !(await confirm({
        title: `Disconnect ${row.name}?`,
        description:
          "It stops using your account and has to connect again to come back.",
        confirmLabel: "Disconnect",
        tone: "danger",
      }))
    )
      return;
    await run(row.key, () =>
      settings.disconnectOAuth(row.key.slice("oauth:".length)),
    );
  };
  const disconnectTelegram = async () => {
    setTelegramSheet(false);
    if (
      !(await confirm({
        title: "Disconnect Telegram?",
        description:
          "Every bot stops using this account. Your chats stay here; the next message on Telegram starts fresh.",
        confirmLabel: "Disconnect",
        tone: "danger",
      }))
    )
      return;
    await run("telegram", () => settings.disconnectTelegram());
  };

  const menu = (row: AomiAccountConnection): MenuItem[] => {
    const items: MenuItem[] = [
      {
        label: "Manage",
        icon: SlidersHorizontalIcon,
        onSelect: () => setManaging(row.key),
      },
    ];
    if (row.kind === "portal") return items;
    items.push({
      label: "Rename",
      icon: PencilSimpleIcon,
      onSelect: () => startRename(row),
    });
    if (row.removable && row.kind !== "telegram")
      items.push({
        label: "Disconnect",
        icon: LinkBreakIcon,
        danger: true,
        onSelect: () => void remove(row),
      });
    return items;
  };
  const managed = rows.find((row) => row.key === managing);

  // A gutter in front so marks line up with Telegram's chevron.
  const connectionRow = (row: AomiAccountConnection, nested = false) => (
    <div
      key={row.key}
      data-connection={row.key}
      className={cn(
        "flex min-h-14 items-center gap-3 pr-3",
        nested ? CHILD_INDENT : rowStart(false),
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 py-3">
        {row.kind === "telegram" ? (
          botMark
        ) : (
          <ConnectionMark kind={row.kind} name={row.name} />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="type-row flex min-w-0 items-center gap-1.5">
            <span className="truncate">{connectionTitle(row)}</span>
          </span>
          <span className="type-meta text-aomi-muted truncate">
            {description(row)}
          </span>
        </span>
      </div>
      <ActionsMenu
        label={`Actions for ${row.name}`}
        items={menu(row)}
        disabled={pending !== null}
        busy={pending === row.key}
      />
    </div>
  );

  const telegramUser = bots.find((row) => row.telegram?.user)?.telegram?.user;
  // Every bot sees every wallet; the group counts the ones signing at once.
  const telegramInstant = new Set(
    bots.flatMap((row) =>
      liveWallets(row)
        .filter((wallet) => wallet.ask_mode === "instant")
        .map((wallet) => wallet.id),
    ),
  ).size;
  const telegramGroup = bots.length ? (
    <div key="telegram" data-connection="telegram">
      <ExpandableRow
        label="Telegram bots"
        defaultOpen
        leading={<ConnectionMark kind="telegram" name="Telegram" />}
        title="Telegram"
        description={[
          telegramUser,
          plural(bots.length, "bot"),
          telegramInstant
            ? `Instant on ${plural(telegramInstant, "wallet")}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        trailing={
          <ActionsMenu
            label="Actions for Telegram"
            disabled={pending !== null}
            busy={pending === "telegram"}
            items={[
              {
                label: "Manage",
                icon: SlidersHorizontalIcon,
                onSelect: () => setTelegramSheet(true),
              },
              ...(bots.some((row) => row.removable)
                ? [
                    {
                      label: "Disconnect Telegram",
                      icon: LinkBreakIcon,
                      danger: true,
                      onSelect: () => void disconnectTelegram(),
                    },
                  ]
                : []),
            ]}
          />
        }
      >
        {bots.map((row) => connectionRow(row, true))}
      </ExpandableRow>
    </div>
  ) : null;

  // Each band lists its connections most recent first; Telegram's group is
  // the one row of Chat bots. A band with nothing in it is left out.
  const bands = BANDS.map((band) => ({
    ...band,
    items: band.kinds.includes("telegram")
      ? [telegramGroup].filter(Boolean)
      : rows
          .filter((row) => band.kinds.includes(row.kind))
          .map((row) => connectionRow(row)),
  })).filter((band) => band.items.length > 0);

  return (
    <section className="aomi-section-body">
      <SectionHeader
        title="Connected"
        detail="Each one uses only the agent wallets you allow"
        action={
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={aomiButton({ variant: "primary", size: "sm" })}
          >
            <PlusIcon />
            Add
          </button>
        }
      />
      {error || query.error ? (
        <p role="alert" className="type-meta text-aomi-danger px-0.5">
          {error ?? "Couldn’t load your connections."}
        </p>
      ) : null}
      <div className={listGroupClass}>
        {bands.map((band, index) => (
          <div
            key={band.title}
            data-connection-band={band.title}
            // The card's own border is the first band's top line.
            className={cn(index === 0 && "[&>[data-band]]:border-t-0")}
          >
            <Divider title={band.title} detail={band.detail} />
            <div className="divide-aomi-border divide-y">{band.items}</div>
          </div>
        ))}
      </div>
      {adding ? <ConnectAppSheet onClose={() => setAdding(false)} /> : null}
      {telegramSheet ? (
        <TelegramSheet
          user={telegramUser ?? null}
          bots={bots}
          onClose={() => setTelegramSheet(false)}
          onBot={(row) => {
            setTelegramSheet(false);
            setManaging(row.key);
          }}
          onDisconnect={
            bots.some((row) => row.removable)
              ? () => void disconnectTelegram()
              : undefined
          }
        />
      ) : null}
      <Suspense fallback={null}>
        {managed ? (
          <ConnectionManage
            connection={managed}
            description={sheetDescription(managed)}
            onClose={() => setManaging(null)}
            onRename={
              managed.kind === "portal" ? undefined : () => startRename(managed)
            }
            onRemove={
              managed.removable && managed.kind !== "telegram"
                ? () => void remove(managed)
                : undefined
            }
          />
        ) : null}
      </Suspense>
      {dialog}
      {renameDialog}
    </section>
  );
}

/** Telegram › Manage: the linked account, its bots, and Disconnect. */
function TelegramSheet({
  user,
  bots,
  onClose,
  onBot,
  onDisconnect,
}: {
  user: string | null;
  bots: AomiAccountConnection[];
  onClose: () => void;
  onBot: (row: AomiAccountConnection) => void;
  onDisconnect?: () => void;
}) {
  return (
    <AomiSheet onClose={onClose}>
      <SheetHeader
        leading={<ConnectionMark kind="telegram" name="Telegram" />}
        title="Telegram"
        description={[user, "linked to this account"]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5">
        <section className="aomi-section-body">
          <SectionHeader
            title="Bots"
            detail="Each bot uses only the wallets you allow it"
          />
          <ListGroup>
            {bots.map((row) => (
              <ChoiceRow
                key={row.key}
                leading={botMark}
                title={connectionTitle(row)}
                description={description(row)}
                onClick={() => onBot(row)}
              />
            ))}
          </ListGroup>
        </section>
        {onDisconnect ? (
          <ListGroup>
            <ActionRow
              icon={LinkBreakIcon}
              label="Disconnect Telegram"
              description="Every bot stops using this account"
              danger
              onClick={onDisconnect}
            />
          </ListGroup>
        ) : null}
      </div>
    </AomiSheet>
  );
}
