"use client";

import {
  serviceName,
  shortAddress,
  walletRef,
  type Workflow,
} from "@aomi-labs/client";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import {
  savedBrand,
  walletName,
} from "@/account/account-management/wallet-model";
import { walletPickerItems } from "@/composer/capability-composer/catalog";
import { mainNetworks } from "@/controls/network-metadata";
import { ServiceMark } from "@/icons/service-mark";
import { StackIcon, WalletIcon } from "@/icons/ui-icons";
import { Menu } from "@/ui/aomi/menu";
import { fieldClass, FormField as Field } from "@/ui/aomi/form-field";
import { useAomiWalletKit } from "@/wallet/context";
import { agentWalletsQuery } from "@/account/account-queries";
import { type ChosenToken, TokenField, useWorkflowNetworks } from "./assets";
import { inputLabel } from "./inputs";
import { WorkflowAmount, WorkflowOptions, deployment } from "./quantity";

type Networks = ReturnType<typeof useWorkflowNetworks>;

/** Input choices and signing authorization are independent. */
export function useLaunchWallets(scriptsCanSign: boolean, workflow: Workflow) {
  const { account } = useAomiRuntime();
  const kit = useAomiWalletKit();
  const rows = kit.wallets.filter((w) => w.linked && w.linkedWalletId);
  const wallets = rows.flatMap((row) => {
    const [item] = walletPickerItems([row]);
    return item
      ? [
          {
            id: row.address,
            label: item.label,
            leading: (
              <BrandMark
                brand={walletName(savedBrand(row))}
                size={16}
                box={16}
              />
            ),
            detail: shortAddress(row.address),
            keywords: row.address,
            row,
          },
        ]
      : [];
  });
  const packages = workflow.packages ?? Object.keys(workflow.digests ?? {});
  const checkAccess =
    scriptsCanSign &&
    (packages.length > 0 || rows.some((row) => row.kind === "agent"));
  const access = useDisplayQuery({
    ...agentWalletsQuery({ account }, true),
    enabled: checkAccess,
    staleTime: 0,
  });
  const authorized =
    !checkAccess ||
    access.isError ||
    access.isFetching ||
    access.data?.pause_all
      ? []
      : (access.data?.wallets ?? []).filter(
          (w) =>
            !w.paused &&
            !w.archived_at &&
            w.connections.some(
              (c) => c.key === "portal" && c.ask_mode === "instant",
            ),
        );
  // A scoped key can sign only for its owner and package. Never list that
  // key as a funding address or a destination for an unrelated workflow.
  const signers = wallets.filter(
    ({ row }) =>
      row.kind === "agent" &&
      authorized.some(
        (w) =>
          !w.delegation &&
          w.addresses.some(
            (a) => a.wallet_id === walletRef(row.linkedWalletId!),
          ),
      ),
  );
  for (const wallet of authorized) {
    const d = wallet.delegation;
    if (
      !d ||
      d.ask_only ||
      d.status !== "active" ||
      d.expires_at_ms <= Date.now() ||
      !packages.includes(d.package)
    )
      continue;
    const owner = wallets.find(
      (w) =>
        w.row.family === "evm" && w.id.toLowerCase() === d.owner.toLowerCase(),
    );
    if (!owner) continue;
    signers.push({
      ...owner,
      id: "delegation:" + wallet.id,
      label: serviceName(d),
      keywords: d.name + " " + owner.id,
      leading: <ServiceMark location={d} className="size-4" />,
      detail: "Owner " + shortAddress(owner.id),
    });
  }
  return { wallets, signers, checking: checkAccess && access.isFetching };
}

export type Wallets = ReturnType<typeof useLaunchWallets>["wallets"];

export function InputFields({
  scheduled,
  onIssue,
  workflow,
  values,
  wallets,
  networks,
  chain,
  tokens,
  onInput,
  onToken,
}: {
  workflow: Workflow;
  scheduled: boolean;
  onIssue: (name: string, issue?: string) => void;
  values: Record<string, string>;
  wallets: Wallets;
  networks: Networks;
  chain?: string;
  tokens: Record<string, ChosenToken>;
  onInput: (name: string, value: string) => void;
  onToken: (name: string, value: string, symbol: ChosenToken) => void;
}) {
  const main = new Set(mainNetworks(networks, (n) => n.label));
  const amountNetworks = new Set(
    workflow.inputs
      .map((i) => deployment(i, values)?.split("/")[0])
      .filter(Boolean),
  );
  const walletId = (name: string) => {
    const linked = wallets.find((w) => w.id === values[name])?.row
      .linkedWalletId;
    return linked ? walletRef(linked) : undefined;
  };
  return (
    <div className="grid gap-3">
      {workflow.inputs.map((i) => (
        <div key={i.name} className="min-w-0">
          {i.type === "amount" ? (
            <WorkflowAmount
              input={i}
              showNetwork={amountNetworks.size > 1}
              scheduled={scheduled}
              values={values}
              tokens={tokens}
              onInput={onInput}
              onIssue={onIssue}
              wallet={i.max && walletId(i.max.balanceOf.input)}
            />
          ) : i.type === "split" || i.type === "choice" ? (
            <WorkflowOptions
              input={i}
              total={workflow.inputs.find((t) => t.name === i.total?.input)}
              values={values}
              tokens={tokens}
              onInput={onInput}
            />
          ) : i.type === "wallet" && !wallets.length ? (
            <p className="type-meta">Add a wallet to use {i.name}.</p>
          ) : i.type === "wallet" ? (
            <WalletField
              label={i.name}
              wallets={wallets}
              value={values[i.name] ?? ""}
              onChange={(v) => onInput(i.name, v)}
            />
          ) : i.type === "token" ? (
            <>
              <div className="type-meta text-aomi-muted mb-1.5">
                {inputLabel(i.name)}
              </div>
              <TokenField
                name={i.name}
                chain={chain}
                networks={networks}
                selected={tokens[i.name]}
                value={values[i.name] ?? ""}
                onChange={(v, symbol) => onToken(i.name, v, symbol)}
              />
            </>
          ) : i.type === "chain" ? (
            <>
              <div className="type-meta text-aomi-muted mb-1.5">
                {inputLabel(i.name)}
              </div>
              <Menu
                look="field"
                label={i.name}
                search="chains"
                placeholder={
                  <>
                    <StackIcon size={16} />
                    Choose network
                  </>
                }
                options={networks.filter(
                  (n) => main.has(n) || n.id === values[i.name],
                )}
                value={values[i.name] ?? ""}
                onChange={(v) => onInput(i.name, v)}
              />
            </>
          ) : (
            <Field label={inputLabel(i.name)}>
              <input
                className={fieldClass}
                value={values[i.name] ?? ""}
                aria-label={i.name}
                inputMode={i.type === "text" ? "text" : "decimal"}
                onChange={(e) => onInput(i.name, e.target.value)}
              />
            </Field>
          )}
        </div>
      ))}
    </div>
  );
}

export function WalletField({
  label,
  wallets,
  value,
  onChange,
}: {
  label: string;
  wallets: Wallets;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="type-meta text-aomi-muted">{inputLabel(label)}</div>
      <Menu
        look="field"
        label={label}
        search="wallets"
        options={wallets}
        placeholder={
          <>
            <WalletIcon size={16} />
            Choose wallet
          </>
        }
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
