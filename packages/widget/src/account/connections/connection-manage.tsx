"use client";

import type { ReactNode } from "react";
import { LinkBreakIcon, LockIcon, PencilSimpleIcon } from "@/icons/ui-icons";
import type { AomiAccountConnection } from "@aomi-labs/client";
import { AomiSheet, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { ListGroup } from "@/ui/aomi/list-group";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { ActionRow } from "@/ui/aomi/action-row";
import { Notice } from "@/ui/aomi/notice";
import { useShellAomi } from "@/account/transport";
import { useAccessWrite } from "./use-access-write";
import { ConnectionMark } from "./connection-mark";
import { WalletView } from "./wallet-view";
import { askModesOf, knownAskModes, useWalletRows } from "./use-wallet-rows";
import { connectionTitle } from "./connections-settings";

/**
 * Connections › ⋯ › Manage: every wallet as this connection sees it, with
 * its ask mode on each agent wallet, then Rename and Disconnect as rows. Every
 * change saves at once.
 */
export function ConnectionManage({
  connection,
  alerts,
  description,
  onClose,
  onRename,
  onRemove,
}: {
  connection: AomiAccountConnection;
  alerts?: ReactNode;
  description: string;
  onClose: () => void;
  onRename?: () => void;
  onRemove?: () => void;
}) {
  const aomi = useShellAomi();
  const { rows, agents, isPending } = useWalletRows(aomi);
  const { write, saving, error, dialog } = useAccessWrite();
  const portal = connection.kind === "portal";
  const title = connectionTitle(connection);
  // A save in flight shows what it will hold.
  const pending = saving[connection.key];
  const askModes = {
    ...(agents && knownAskModes(agents, connection.key)),
    ...(pending && askModesOf(pending)),
  };

  return (
    <AomiSheet onClose={onClose}>
      <SheetHeader
        mark={<ConnectionMark kind={connection.kind} name={connection.name} />}
        title={title}
        description={description}
        onClose={onClose}
      />
      <div className={sheetBody}>
        {alerts}
        <div className="flex flex-col gap-2">
          {error ? <Notice>{error}</Notice> : null}
          {isPending || !rows ? (
            <LoadingPane label="Loading wallets" />
          ) : (
            <WalletView
              rows={rows}
              telegram={connection.kind === "telegram"}
              client={portal ? "Aomi" : title}
              portal={portal}
              askModes={askModes}
              askOnly={connection.ask_only}
              disabled={Boolean(pending)}
              title="Wallets it can use"
              onAskMode={(row, askMode) =>
                void write(connection, row, askMode, title)
              }
            />
          )}
          {connection.ask_only ? (
            <p className="type-meta text-aomi-muted flex items-start gap-1.5">
              <LockIcon className="mt-px size-3.5 shrink-0" />
              Asks before every trade.
            </p>
          ) : null}
        </div>
        {onRename ? (
          <ListGroup>
            <ActionRow
              icon={PencilSimpleIcon}
              label="Rename"
              step
              onClick={onRename}
            />
          </ListGroup>
        ) : null}
        {onRemove ? (
          <ListGroup>
            <ActionRow
              icon={LinkBreakIcon}
              label="Disconnect"
              danger
              onClick={onRemove}
            />
          </ListGroup>
        ) : null}
      </div>
      {dialog}
    </AomiSheet>
  );
}
