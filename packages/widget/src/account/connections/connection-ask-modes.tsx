"use client";

import { useContext } from "react";
import { ArrowRightIcon } from "@/icons/ui-icons";
import type {
  AomiAccountConnection,
  AomiAgentWallet,
  AomiAskMode,
  AomiWalletPolicies,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { SheetAlert } from "@/wallet/picker/sheet-parts";
import { useShellAomi } from "@/account/transport";
import { connectionsQuery } from "@/account/account-queries";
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
  agentWallet?: AomiAgentWallet;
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
  const goTo = useContext(SettingsNavContext);
  const { write, saving, error, dialog } = useAccessWrite(onPoliciesFiled);
  const all = connections.data?.connections ?? [];
  // A delegation names its authorized connections in the wallet response.
  // Show those modes immediately. Wait for the full connection before writing.
  const allowed = agentWallet?.delegation && agentWallet.connections;
  const rows = allowed
    ? allowed.map(({ key, label }) => ({
        key,
        label,
        connection: all.find((entry) => entry.key === key),
      }))
    : all
        .filter((connection) => connection.kind !== "portal")
        .map((connection) => ({
          key: connection.key,
          label: connectionTitle(connection),
          connection,
        }));
  const { page, setPage, shown } = usePage(rows, PAGE_SIZE);
  const askModeOf = (key: string): AomiAskMode =>
    saving[key]?.find((entry) => entry.id === agentWallet?.id)?.ask_mode ??
    agentWallet?.connections.find((entry) => entry.key === key)?.ask_mode ??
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
              className="type-meta text-aomi-accent-strong hover:text-aomi-fg rounded-chip inline-flex items-center gap-1 px-1 py-0.5 font-medium outline-none focus-visible:ring-2"
            >
              Manage in Connections
              <ArrowRightIcon className="size-3.5" />
            </button>
          ) : undefined
        }
      />
      {error ? <SheetAlert>{error}</SheetAlert> : null}
      {connections.isError && allowed && (
        <SheetAlert>Couldn’t load connection settings.</SheetAlert>
      )}
      {shown.length ? (
        <ListGroup>
          {shown.map(({ key, label, connection }) => {
            const title = connection ? connectionTitle(connection) : label;
            const portal = key === "portal";
            return (
              <ListRow
                key={key}
                data-connection-ask-mode={key}
                leading={
                  <ConnectionMark
                    kind={connection?.kind ?? (portal ? "portal" : "app")}
                    name={title}
                  />
                }
                title={title}
                description={
                  connection
                    ? connectionLine(connection)
                    : portal
                      ? KIND_LABEL.portal
                      : undefined
                }
                trailing={
                  agentWallet ? (
                    <AskModeSelect
                      wallet={agentWallet.name}
                      client={title}
                      askMode={askModeOf(key)}
                      portal={portal}
                      askOnly={
                        agentWallet.delegation?.ask_only || connection?.ask_only
                      }
                      disabled={
                        disabled ||
                        !connection ||
                        connections.isError ||
                        Boolean(saving[key])
                      }
                      onChange={(askMode) => {
                        if (connection)
                          void write(connection, agentWallet, askMode, title);
                      }}
                    />
                  ) : (
                    <FixedAskMode brand={brand ?? "the wallet"} />
                  )
                }
              />
            );
          })}
        </ListGroup>
      ) : allowed ? (
        <p className="type-meta text-aomi-muted">
          No connections can use this key.
        </p>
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
