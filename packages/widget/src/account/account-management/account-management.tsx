"use client";

import { Notice } from "@/ui/aomi/notice";
import { cn } from "@/lib/cn";
import { useState, type ReactNode } from "react";
import type { AomiUserRef, LinkedAuthAccount } from "@/wallet/account/types";
import {
  LaptopIcon,
  PlusIcon,
  TrashIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { AccountAvatar } from "../account-avatar";
import { AomiButton } from "@/ui/aomi/button";
import { CopyButton } from "@/ui/aomi/copy-button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ListGroup, ListRow, listGroupClass } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import { StatusPill } from "@/ui/aomi/status-pill";
import { accountDisplayName } from "@/wallet/account-presentation";
import type { WalletRow } from "@/wallet/composer/wallet-state";

import { Divider } from "./controls";
import { SignsWithStrip } from "./signs-with";
import {
  AppWalletRow,
  LoginRow,
  type ManagedWallet,
  type WalletRowHandlers,
} from "./wallet-rows";
import { SignInWalletManage } from "./sign-in-wallet-manage";
import { walletGroups, walletSections, type LoginGroup } from "./wallet-model";

type AccountManagementProps = Omit<WalletRowHandlers, "pending"> & {
  user?: AomiUserRef;
  /** The plan, e.g. "Free", once known. */
  plan?: string;
  /** e.g. "Dec 2026". */
  memberSince?: string;
  /** Session-derived presentation hint; never persisted as account email. */
  displayEmailHint?: string;
  rows: readonly WalletRow[];
  /** A connected address that is not in the account yet. */
  unlinked?: WalletRow;
  signInMethods: readonly LinkedAuthAccount[];
  pending: string | null;
  error?: string | null;
  onRenameAccount?: (displayName: string) => Promise<void>;
  onAddWallet?: () => void;
  onSignOutProvider?: (group: LoginGroup) => void;
  onRemoveLogin?: (identity: LinkedAuthAccount, group: LoginGroup) => void;
  onSignOut?: () => void;
  onDeleteAccount?: () => Promise<void>;
  /** The agent wallets band at the bottom (signed-in accounts only). */
  agentWallets?: ReactNode;
};

export function AccountManagement({
  user,
  plan,
  memberSince,
  displayEmailHint,
  rows,
  unlinked,
  signInMethods,
  pending,
  error,
  onRenameAccount,
  onAddWallet,
  onSignOutProvider,
  onRemoveLogin,
  onSignOut,
  onDeleteAccount,
  agentWallets,
  ...rowHandlers
}: AccountManagementProps) {
  const { rename, dialog } = useRenameDialog();
  const [managing, setManaging] = useState<ManagedWallet | null>(null);
  const { wallets, logins } = walletSections(rows, unlinked, signInMethods);
  const handlers = { pending, onManage: setManaging, ...rowHandlers };
  const visibleName = accountDisplayName(user, displayEmailHint);
  const email = user?.email;
  const count = walletGroups(rows.filter((row) => row.linked)).length;

  const renameAccount = () =>
    rename({
      title: "Rename account",
      value: user?.displayName ?? "",
      placeholder: visibleName,
      maxLength: 64,
      allowEmpty: true,
      onSave: async (name) => {
        await onRenameAccount?.(name);
      },
    });

  return (
    <div className="aomi-section-stack">
      {error ? <Notice>{error}</Notice> : null}

      <ListGroup>
        <ListRow
          leading={<AccountAvatar seed={user?.id} size={36} />}
          title={
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{visibleName}</span>
              {plan ? <StatusPill>{`${plan} plan`}</StatusPill> : null}
            </span>
          }
          description={[
            email !== visibleName && email,
            memberSince && `Member since ${memberSince}`,
          ]
            .filter(Boolean)
            .join(" · ")}
          trailing={
            <>
              {email ? <CopyButton value={email} label="Copy email" /> : null}
              {onRenameAccount ? (
                <AomiButton
                  size="sm"
                  disabled={pending !== null}
                  busy={pending === "account:rename"}
                  onClick={renameAccount}
                >
                  Rename
                </AomiButton>
              ) : null}
            </>
          }
        />
      </ListGroup>

      <section className="aomi-section-body">
        <SectionHeader
          title="Wallets"
          count={count || undefined}
          action={
            onAddWallet ? (
              <AomiButton variant="primary" size="sm" onClick={onAddWallet}>
                <PlusIcon />
                Add a wallet
              </AomiButton>
            ) : undefined
          }
        />

        {wallets.length || logins.length || agentWallets ? (
          <div className={cn(listGroupClass, "@container")}>
            <SignsWithStrip
              rows={rows}
              disabled={pending !== null}
              onActivate={rowHandlers.onActivate}
              onAddWallet={onAddWallet}
            />
            {wallets.length || logins.length ? (
              <>
                <Divider title="Sign-in wallets" detail="You sign" />
                <div className="divide-aomi-border divide-y">
                  {wallets.map((own) => (
                    <AppWalletRow key={own[0]!.key} rows={own} {...handlers} />
                  ))}
                  {logins.map((group) => (
                    <LoginRow
                      key={group.key}
                      group={group}
                      onSignOutProvider={onSignOutProvider}
                      onRemoveLogin={onRemoveLogin}
                      {...handlers}
                    />
                  ))}
                </div>
              </>
            ) : null}
            {agentWallets}
          </div>
        ) : (
          <ListGroup>
            <EmptyState compact title="No wallets yet" />
          </ListGroup>
        )}
      </section>

      {onSignOut || onDeleteAccount ? (
        <ListGroup>
          {onSignOut ? (
            <ListRow
              leading={<RowIcon Icon={LaptopIcon} />}
              title="This device"
              description="Signed in"
              trailing={
                <AomiButton size="sm" onClick={onSignOut}>
                  Sign out
                </AomiButton>
              }
            />
          ) : null}
          {onDeleteAccount ? (
            <ListRow
              leading={<RowIcon Icon={TrashIcon} danger />}
              title="Delete account"
              description="Gone for good. Frees its wallets and sign-ins."
              trailing={
                <AomiButton
                  variant="danger"
                  size="sm"
                  busy={pending === "account:delete"}
                  onClick={() => void onDeleteAccount()}
                >
                  Delete
                </AomiButton>
              }
            />
          ) : null}
        </ListGroup>
      ) : null}
      {dialog}
      {managing ? (
        <SignInWalletManage
          wallet={managing}
          onRename={rowHandlers.onRename}
          onClose={() => setManaging(null)}
        />
      ) : null}
    </div>
  );
}

const RowIcon = ({
  Icon,
  danger = false,
}: {
  Icon: IconComponent;
  danger?: boolean;
}) => (
  <span
    className={cn(
      "flex size-8 shrink-0 items-center justify-center rounded-full",
      danger
        ? "bg-aomi-danger-tint text-aomi-danger"
        : "bg-aomi-surface-2 text-aomi-fg",
    )}
  >
    <Icon className="size-4" />
  </span>
);
