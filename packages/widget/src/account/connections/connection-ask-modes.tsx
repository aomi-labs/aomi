"use client";

import { useContext } from "react";
import { CaretRightIcon } from "@/icons/ui-icons";
import type {
  AomiAccountConnection,
  AomiAgentWallet,
  AomiAskMode,
  AomiWalletPolicies,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { Notice } from "@/ui/aomi/notice";
import { useShellAomi } from "@/account/transport";
import { connectionsQuery } from "@/account/account-queries";
import {
  requestSettingsOpen,
  SettingsNavContext,
} from "@/account/settings-events";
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
 * ask mode on an agent wallet (`agentWallet`), or the fixed "Sign in" for a
 * wallet Aomi has no key for. Ask mode changes save at once.
 */
export function ConnectionAskModes({
  agentWallet,
  disabled = false,
  onClose,
  onPoliciesFiled,
}: {
  /** The agent wallet whose ask modes this sets; omitted, the ask modes are fixed. */
  agentWallet?: AomiAgentWallet;
  disabled?: boolean;
  /** Close the sheet before "Connections" moves the page. */
  onClose: () => void;
  /** Instant needed the admin wallet's signature: the change waits in these rules. */
  onPoliciesFiled?: (policies: AomiWalletPolicies) => void;
}) {
  const aomi = useShellAomi();
  const connections = useDisplayQuery(connectionsQuery(aomi));
  const goTo = useContext(SettingsNavContext);
  const { write, saving, error, dialog } = useAccessWrite(onPoliciesFiled);
  const all = connections.data?.connections ?? [];
  // The connected ones only. The wallet's own `connections` also keep the
  // settings of clients that are gone, by raw key, so they only give the modes.
  // A sign-in wallet leaves out Aomi: it signs there like everywhere else.
  const rows = agentWallet
    ? all
    : all.filter((connection) => connection.kind !== "portal");
  const { page, setPage, shown } = usePage(rows, PAGE_SIZE);
  const askModeOf = (key: string): AomiAskMode =>
    saving[key]?.find((entry) => entry.id === agentWallet?.id)?.ask_mode ??
    agentWallet?.connections.find((entry) => entry.key === key)?.ask_mode ??
    "ask_aomi";
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader
        title="Who can use it"
        count={connections.data ? rows.length : undefined}
        action={
          <>
            <Pager
              page={page}
              pageSize={PAGE_SIZE}
              total={rows.length}
              onPage={setPage}
            />
            <button
              type="button"
              onClick={() => {
                onClose();
                (goTo ?? requestSettingsOpen)("connections");
              }}
              className="type-control text-aomi-muted hover:text-aomi-fg rounded-chip flex items-center gap-1 outline-none focus-visible:ring-2"
            >
              Connections
              <CaretRightIcon className="size-3" />
            </button>
          </>
        }
      />
      {error ? <Notice>{error}</Notice> : null}
      {connections.isError && !connections.data && (
        <Notice>Couldn’t load connection settings.</Notice>
      )}
      {shown.length ? (
        <ListGroup>
          {shown.map((connection) => {
            const { key, kind } = connection;
            const title = connectionTitle(connection);
            return (
              <ListRow
                key={key}
                data-connection-ask-mode={key}
                leading={<ConnectionMark kind={kind} name={title} />}
                title={title}
                description={connectionLine(connection)}
                trailing={
                  agentWallet ? (
                    <AskModeSelect
                      wallet={agentWallet.name}
                      telegram={kind === "telegram"}
                      client={title}
                      askMode={askModeOf(key)}
                      portal={kind === "portal"}
                      askOnly={
                        agentWallet.delegation?.ask_only || connection.ask_only
                      }
                      disabled={
                        disabled || connections.isError || Boolean(saving[key])
                      }
                      onChange={(askMode) =>
                        void write(connection, agentWallet, askMode, title)
                      }
                    />
                  ) : (
                    <FixedAskMode />
                  )
                }
              />
            );
          })}
        </ListGroup>
      ) : agentWallet || !connections.data ? null : (
        <p className="type-meta text-aomi-muted">
          Only you, here in Aomi. Agents, bots and your terminal show up here
          once they connect.
        </p>
      )}
      {dialog}
    </section>
  );
}
