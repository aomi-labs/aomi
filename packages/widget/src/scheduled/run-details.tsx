"use client";

import { type ReactNode } from "react";
import {
  parseAomiReference,
  parseWalletRef,
  shortAddress,
  tokenChainLabel,
  type WorkflowInput,
  type WorkflowRun,
} from "@aomi-labs/client";
import { BrandMark } from "@/account/account-management/controls";
import {
  savedBrand,
  walletName,
} from "@/account/account-management/wallet-model";
import { tokenMark } from "@/composer/capability-composer/tokens";
import { Fact, Facts } from "@/ui/aomi/fact";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { useAomiWalletKit } from "@/wallet/context";
import type { ChosenToken } from "./assets";
import { Disclosure } from "./dialog";
import { inputLabel } from "./inputs";
import { matchesWalletAddress, permissionLabel, sources } from "./model";
import { amountUnit, deployment, RegistryAsset } from "./quantity";
import { plural } from "@/lib/format";

export function ReviewLoading() {
  return (
    <div role="status" className="grid gap-4 py-2">
      <span className="sr-only">Loading wallet review</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center justify-between">
          <LoadingLine className="h-4 w-20" />
          <LoadingLine className="h-5 w-32" />
        </div>
      ))}
      <div className="grid grid-cols-[1fr_1.7fr] gap-2">
        <LoadingLine className="h-10 w-full" />
        <LoadingLine className="h-10 w-full" />
      </div>
    </div>
  );
}

export function SignerLabel({ address }: { address: string }) {
  const row = useAomiWalletKit().wallets.find((wallet) =>
    wallet.family === "evm"
      ? wallet.address.toLowerCase() === address.toLowerCase()
      : wallet.address === address,
  );
  const brand = row && walletName(savedBrand(row));
  return (
    <span className="inline-flex items-center gap-1.5" title={address}>
      {brand && (
        <>
          <BrandMark brand={brand} size={16} box={16} />
          {row?.label || brand}{" "}
        </>
      )}
      {shortAddress(address)}
    </span>
  );
}

export function RunFields({
  fields,
  inputs = [],
  tokens,
  detailed = false,
}: {
  fields: Record<string, unknown>;
  /** The workflow's inputs, which name an amount's token. */
  inputs?: WorkflowInput[];
  /** Freshly selected token metadata, when reviewing before a save. */
  tokens?: Record<string, ChosenToken>;
  detailed?: boolean;
}) {
  const { wallets } = useAomiWalletKit();
  function display(value: unknown, input?: WorkflowInput): ReactNode {
    if (value == null) return "–";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return plural(value.length, "item");
    if (typeof value === "object")
      return plural(Object.keys(value).length, "field");
    if (typeof value !== "string") return String(value);
    if (input?.type === "text" || input?.type === "choice") return value;
    if (input?.type === "split" && input.options?.length === 2)
      return `${input.options[0]} ${value}% · ${input.options[1]} ${100 - Number(value)}%`;
    const wallet = wallets.find(
      (row) =>
        "w_" + row.linkedWalletId === value ||
        matchesWalletAddress(row.address, value),
    );
    if (wallet) return <SignerLabel address={wallet.address} />;
    if (parseWalletRef(value)) return "Unavailable wallet";
    if (/^(eip155:\d+|solana:\w+)$/.test(value)) return tokenChainLabel(value);
    if (parseAomiReference("token:" + value)?.kind === "token") {
      const selected = input && tokens?.[input.name];
      const renderToken = (token?: ChosenToken) => (
        <span title={value}>
          {amountUnit(value, token)} · {tokenChainLabel(value.split("/")[0]!)}
          {detailed && (
            <span className="type-address text-aomi-muted ml-1">
              {shortAddress(value.split("/")[1]!)}
            </span>
          )}
        </span>
      );
      return selected ? (
        renderToken(selected)
      ) : (
        <RegistryAsset asset={value}>{renderToken}</RegistryAsset>
      );
    }
    return value;
  }
  return Object.entries(fields).map(([key, value]) => {
    const input = inputs.find((i) => i.name === key);
    const asset =
      input?.type === "amount" &&
      deployment(input, fields as Record<string, string>);
    const selected =
      input?.asset && typeof input.asset === "object"
        ? tokens?.[input.asset.input]
        : undefined;
    const renderAmount = (token?: ChosenToken) => {
      const Mark = token && tokenMark(token.icon, token.symbol);
      if (!detailed || !asset)
        return (
          <>
            {Mark && <Mark aria-hidden className="size-3.5" />}
            {String(value) + " " + amountUnit(asset || undefined, token)}
          </>
        );
      return (
        <span
          className="inline-flex flex-wrap items-center justify-end gap-1.5"
          title={asset}
        >
          {Mark && <Mark className="size-4" />}
          {String(value)} {amountUnit(asset, token)}
          <span className="text-aomi-muted">
            {" "}
            · {tokenChainLabel(asset.split("/")[0]!)}
          </span>
        </span>
      );
    };
    return (
      <Fact key={key} label={inputLabel(key)}>
        {asset ? (
          selected ? (
            renderAmount(selected)
          ) : (
            <RegistryAsset asset={asset}>{renderAmount}</RegistryAsset>
          )
        ) : (
          display(value, input)
        )}
      </Fact>
    );
  });
}

function ReturnedData({ value }: { value: unknown }) {
  const fields =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.entries(value)
      : [["result", value] as const];
  if (!fields.length) return null;
  return (
    <Disclosure title="Returned data">
      <Facts>
        <RunFields fields={Object.fromEntries(fields.slice(0, 20))} />
      </Facts>
      {fields.length > 20 && (
        <span className="text-aomi-muted">Showing the first 20 fields</span>
      )}
    </Disclosure>
  );
}

/** Where the run came from, what it was given and what it returned. */
export function RunDetails({
  run,
  inputs,
}: {
  run: WorkflowRun;
  inputs?: WorkflowInput[];
}) {
  return (
    <>
      <Disclosure title="Details">
        <Facts>
          <Fact label="Started by">{sources[run.source]}</Fact>
          {run.workflow_version != null && (
            <Fact label="Version">v{run.workflow_version}</Fact>
          )}
          {run.test_result?.pinned?.map((pin) =>
            "chain_id" in pin ? (
              <Fact
                key={pin.chain_id}
                label={tokenChainLabel("eip155:" + pin.chain_id)}
              >
                Block {pin.block.toLocaleString("en-US")}
              </Fact>
            ) : (
              <Fact
                key={pin.cluster}
                label={tokenChainLabel("solana:" + pin.cluster)}
              >
                Slot {pin.slot.toLocaleString("en-US")}
              </Fact>
            ),
          )}
          {run.permission && (
            <Fact label="Signing">{permissionLabel(run.permission)}</Fact>
          )}
          <RunFields fields={run.inputs} inputs={inputs} />
        </Facts>
      </Disclosure>
      {run.data != null && <ReturnedData value={run.data} />}
    </>
  );
}
