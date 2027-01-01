"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useState } from "react";
import {
  LinkIcon,
  PencilSimpleIcon,
  QrCodeIcon,
  SignInIcon,
  SignOutIcon,
  TrashIcon,
} from "@/icons/ui-icons";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { ListGroup } from "@/ui/aomi/list-group";
import { ActionRow } from "@/ui/aomi/action-row";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import { SheetFootnote } from "@/wallet/picker/sheet-parts";
import type { LinkedAuthAccount } from "@/wallet/account/types";
import type { WalletFamily } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import {
  AddressLine,
  ReceiveStep,
} from "@/account/agent-wallets/agent-wallet-manage";
import { EVM_NETWORKS } from "@/account/agent-wallets/agent-wallet-model";
import { ConnectionAskModes } from "@/account/connections/connection-ask-modes";
import { BrandMark } from "./controls";
import {
  familyTag,
  pendingHint,
  type LoginGroup,
  type SignInWallet,
} from "./wallet-model";

/** What a sign-in wallet's Manage sheet can do. */
export type SignInWalletActions = {
  onActivate?: (rows: WalletRow[]) => void;
  onRename?: (rows: WalletRow[], label: string | null) => Promise<boolean>;
  onDisconnect?: (rows: WalletRow[]) => void;
  onRemove?: (rows: WalletRow[]) => void;
  onSignOutProvider?: (login: LoginGroup) => void;
  onRemoveLogin?: (identity: LinkedAuthAccount, login: LoginGroup) => void;
};

/**
 * Account › sign-in wallet › Manage: the agent wallet's sheet, minus what
 * Aomi can't do for a wallet it holds no key for. First the step it needs
 * here, if any; then Receive, every connection (each signs in the wallet
 * itself), Rename and Sign out, and Remove alone at the bottom.
 */
export function SignInWalletManage({
  wallet,
  pending,
  onClose,
  onActivate,
  onRename,
  onDisconnect,
  onRemove,
  onSignOutProvider,
  onRemoveLogin,
}: SignInWalletActions & {
  wallet: SignInWallet;
  /** An account write is in flight. */
  pending: boolean;
  onClose: () => void;
}) {
  const { rename, dialog } = useRenameDialog();
  const [receive, setReceive] = useState<WalletFamily | null>(null);
  const { rows, login } = wallet;
  const addresses = rows.map(({ family, address }) => ({ family, address }));
  const linked = rows.filter((row) => row.linkedWalletId);
  const waiting = rows.filter((row) => pendingHint(row));
  const here = login
    ? rows.filter((row) => row.connected)
    : rows.filter((row) =>
        row.actions.some((action) => action.kind === "disconnect"),
      );
  // The row shows the work, so the sheet closes first.
  const leave = (run: () => void) => () => {
    onClose();
    run();
  };
  const signOut =
    here.length === 0
      ? undefined
      : login
        ? onSignOutProvider && (() => onSignOutProvider(login))
        : onDisconnect && (() => onDisconnect(here));
  const identity = login?.identity;
  const remove = login
    ? identity && onRemoveLogin && (() => onRemoveLogin(identity, login))
    : linked.length > 0 && linked.length === rows.length && onRemove
      ? () => onRemove(rows)
      : undefined;
  const canRename = !login && linked.length > 0 && onRename;
  if (receive)
    return (
      <SheetStack depth={1} onClose={onClose}>
        <ReceiveStep
          wallet={{ name: wallet.name, places: addresses }}
          family={receive}
          networks={EVM_NETWORKS}
          onFamily={setReceive}
          onBack={() => setReceive(null)}
          onClose={onClose}
        />
      </SheetStack>
    );
  return (
    <SheetStack depth={0} onClose={onClose}>
      <SheetHeader
        mark={<BrandMark brand={wallet.brand} size={20} />}
        title={wallet.name}
        description={[
          wallet.note ?? "Sign-in wallet",
          addresses.map((entry) => familyTag(entry.family)).join(" + "),
        ]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      <div className={sheetBody}>
        {waiting.length && onActivate ? (
          <ListGroup>
            <ActionRow
              icon={login ? SignInIcon : LinkIcon}
              label={pendingHint(waiting[0]!)!}
              step
              disabled={pending}
              onClick={leave(() => onActivate(waiting))}
            />
          </ListGroup>
        ) : null}
        {addresses.length ? (
          <ListGroup>
            <ActionRow
              icon={QrCodeIcon}
              label="Receive"
              description={<AddressLine addresses={addresses} />}
              step
              onClick={() => setReceive(addresses[0]!.family)}
            />
          </ListGroup>
        ) : null}
        <ConnectionAskModes onClose={onClose} />
        {canRename || signOut ? (
          <ListGroup>
            {canRename ? (
              <ActionRow
                icon={PencilSimpleIcon}
                label="Rename"
                step
                onClick={() =>
                  rename({
                    title: "Rename wallet",
                    description: `Only you see this name. Leave it empty to show "${wallet.brand}".`,
                    value: linked[0]!.label ?? "",
                    placeholder: wallet.brand,
                    allowEmpty: true,
                    onSave: (label) => canRename(linked, label || null),
                  })
                }
              />
            ) : null}
            {signOut ? (
              <ActionRow
                icon={SignOutIcon}
                label="Sign out on this device"
                disabled={pending}
                onClick={leave(signOut)}
              />
            ) : null}
          </ListGroup>
        ) : null}
        {remove ? (
          <ListGroup>
            <ActionRow
              icon={TrashIcon}
              label="Remove from account"
              danger
              disabled={pending}
              onClick={leave(remove)}
            />
          </ListGroup>
        ) : null}
        <SheetFootnote>
          Every trade from {wallet.name} opens {wallet.brand} to sign.
        </SheetFootnote>
      </div>
      {dialog}
    </SheetStack>
  );
}
