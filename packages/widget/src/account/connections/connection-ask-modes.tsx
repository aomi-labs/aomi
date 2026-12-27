"use client";

import { useContext } from "react";
import { ArrowRightIcon } from "@/icons/ui-icons";
import type {
  AomiAccountConnection,
  AomiAskMode,
  AomiWalletPolicies,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { SheetAlert } from "@/wallet/picker/sheet-parts";
import { useShellAomi } from "@/account/transport";
import { agentWalletsQuery, connectionsQuery } from "@/account/account-queries";
import { SettingsNavContext } from "@/account/settings-events";
import { ConnectionMark } from "./connection-mark";
import { connectionTitle, KIND_LABEL } from "./connections-settings";
import { useAccessWrite } from "./use-access-write";
import {
  FixedAskMode,
  AskModeSelect,
  PAGE_SIZE,
  Pager,
  usePage,
} from "./wallet-view";

// Portal is filtered out here, so KIND_LABEL's "This website" never shows.
const connectionLine = (connection: AomiAccountConnection) => {
  if (connection.kind !== "telegram")
    return connection.detail ?? KIND_LABEL[connection.kind];
  const handle = connection.telegram?.bot;
  const title = connectionTitle(connection);
  return handle && handle !== title ? `${handle} · Telegram` : "Telegram";
};

/**
 * A wallet's "Who can use it": every connection, three a page, each with its
 * ask mode on an agent wallet (`agentWallet`), or the fixed "Sign in <brand>"
 * for a wallet Aomi has no key for. Ask mode changes save at once.
 */
export function ConnectionAskModes({
  agentWallet,
  brand,
  disabled = false,
  onClose,
  onPoliciesFiled,
}: {
  /** The agent wallet whose ask modes this sets; omitted, the ask modes are fixed. */
  agentWallet?: { id: string; name: string };
  /** The wallet app a fixed ask mode signs in. */
  brand?: string;
  disabled?: boolean;
  /** Close the sheet before "Manage in Connections" moves the page. */
  onClose?: () => void;
  /** Instant needed the admin wallet's signature: the change waits in these rules. */
  onPoliciesFiled?: (policies: AomiWalletPolicies) => void;
}) {
  const aomi = useShellAomi();
  const connections = useDisplayQuery(connectionsQuery(aomi));
  const agents = useDisplayQuery(agentWalletsQuery(aomi));
  const goTo = useContext(SettingsNavContext);
  const { write, saving, error, dialog } = useAccessWrite(onPoliciesFiled);
  const rows = (connections.data?.connections ?? []).filter(
    (connection) => connection.kind !== "portal",
  );
  const { page, setPage, shown } = usePage(rows, PAGE_SIZE);
  const judged = agents.data?.wallets.find(
    (wallet) => wallet.id === agentWallet?.id,
  )?.connections;
  // A save in flight shows what it will hold; else the server's ask mode.
  const askModeOf = (connection: AomiAccountConnection): AomiAskMode =>
    saving[connection.key]?.find((entry) => entry.id === agentWallet?.id)
      ?.ask_mode ??
    judged?.find((entry) => entry.key === connection.key)?.ask_mode ??
    "ask_aomi";
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader
        title="Who can use it"
        size="page"
        count={<span className="normal-nums">{rows.length}</span>}
        action={
          rows.length > PAGE_SIZE ? (
            <Pager
              page={page}
              pageSize={PAGE_SIZE}
              total={rows.length}
              onPage={setPage}
            />
          ) : goTo && onClose ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                goTo("connections");
              }}
              className="type-meta text-aomi-fg bg-aomi-action-tonal hover:bg-aomi-action-tonal-hover inline-flex items-center gap-1 rounded-pill px-3 py-1 font-medium outline-none focus-visible:ring-2"
            >
              Manage in Connections
              <ArrowRightIcon className="size-3.5" />
            </button>
          ) : undefined
        }
      />
      {error ? <SheetAlert>{error}</SheetAlert> : null}
      {shown.length ? (
        <ListGroup>
          {shown.map((connection) => {
            const title = connectionTitle(connection);
            return (
              <ListRow
                key={connection.key}
                data-connection-ask-mode={connection.key}
                leading={
                  <ConnectionMark
                    kind={connection.kind}
                    name={connection.name}
                  />
                }
                title={title}
                description={connectionLine(connection)}
                trailing={
                  agentWallet ? (
                    <AskModeSelect
                      wallet={agentWallet.name}
                      client={title}
                      askMode={askModeOf(connection)}
                      askOnly={connection.ask_only}
                      disabled={disabled || Boolean(saving[connection.key])}
                      onChange={(askMode) =>
                        void write(connection, agentWallet, askMode, title)
                      }
                    />
                  ) : (
                    <FixedAskMode brand={brand ?? "the wallet"} />
                  )
                }
              />
            );
          })}
        </ListGroup>
      ) : (
        <p className="type-meta text-aomi-muted">
          Only you, here in Aomi. Agents, bots and your terminal show up here
          once they connect.
        </p>
      )}
      {dialog}
    </section>
  );
}
