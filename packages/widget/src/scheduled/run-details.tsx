import type { ReactNode } from "react";
import {
  type WorkflowRun,
  parseAomiReference,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { CaretDownIcon } from "@/icons/ui-icons";
import { walletPickerItems } from "@/composer/capability-composer/catalog";
import { useAomiWalletKit } from "@/wallet/context";
import { BrandMark } from "@/account/account-management/controls";
import { walletName } from "@/account/account-management/wallet-model";
import { Skeleton } from "@/ui/skeleton";
import { inputLabel } from "./inputs";
import { Pair } from "./launch";
import { permissionLabel } from "./model";

export function Disclosure({
  title,
  children,
  expanded = false,
}: {
  title: ReactNode;
  children: ReactNode;
  expanded?: boolean;
}) {
  return (
    <details
      open={expanded}
      className="border-aomi-border-soft group border-t pt-3"
    >
      <summary className="type-row flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <CaretDownIcon
          className="text-aomi-muted ml-auto group-open:rotate-180"
          size={14}
        />
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-2.5">{children}</div>
    </details>
  );
}

function walletFor(
  wallets: ReturnType<typeof walletPickerItems>,
  value: string,
) {
  return wallets.find(
    (w) =>
      w.walletIds?.includes(value) ||
      w.walletAddresses?.some(
        (a) =>
          a === value ||
          (a.startsWith("0x") && a.toLowerCase() === value.toLowerCase()),
      ),
  );
}

export function ReviewLoading() {
  return (
    <div role="status" className="grid gap-4 py-2">
      <span className="sr-only">Loading wallet review</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center justify-between">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-5 w-32" />
        </div>
      ))}
      <div className="grid grid-cols-[1fr_1.7fr] gap-2">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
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
  const brand = row && walletName(row);
  return (
    <span className="inline-flex items-center gap-1.5" title={address}>
      {brand && (
        <>
          <BrandMark brand={brand} size={16} box={16} />
          {brand}
        </>
      )}
      {shortAddress(address)}
    </span>
  );
}

function RunFields({ fields }: { fields: Record<string, unknown> }) {
  const wallets = walletPickerItems(useAomiWalletKit().wallets);
  function display(value: unknown): ReactNode {
    if (value == null) return "—";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value))
      return value.length + (value.length === 1 ? " item" : " items");
    if (typeof value === "object") return Object.keys(value).length + " fields";
    if (typeof value !== "string") return String(value);
    const wallet = walletFor(wallets, value);
    if (wallet)
      return (
        <span
          className="inline-flex items-center gap-1.5"
          title={wallet.description}
        >
          <wallet.Icon className="size-4" />
          {wallet.label}
        </span>
      );
    if (/^w_\d+$/.test(value)) return "Unavailable wallet";
    const token = parseAomiReference("token:" + value);
    if (token?.kind === "token")
      return (
        <span title={value}>
          {token.address === "native" ? "Native" : shortAddress(token.address)}{" "}
          · {tokenChainLabel(token.chain)}
        </span>
      );
    if (/^(eip155:\d+|solana:\w+)$/.test(value)) return tokenChainLabel(value);
    return value;
  }
  return Object.entries(fields).map(([key, value]) => (
    <Pair key={key} name={inputLabel(key)} value={display(value)} />
  ));
}

export function RunSummary({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  // A script can return a record. Leave prose and reply references to Markdown.
  if (!text.startsWith("{")) return children;
  let fields: Record<string, unknown>;
  try {
    fields = JSON.parse(text);
  } catch {
    return children;
  }
  fields = Object.fromEntries(
    Object.entries(fields).filter(
      ([, v]) => v == null || typeof v !== "object",
    ),
  );
  if (!Object.keys(fields).length)
    return (
      <p className="type-meta text-aomi-muted">
        This run returned structured data.
      </p>
    );
  return (
    <div className="grid min-w-0 gap-2">
      <RunFields fields={fields} />
    </div>
  );
}

function ReturnedData({ value }: { value: unknown }) {
  const fields =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.entries(value)
      : [["result", value] as const];
  if (!fields.length) return null;
  return (
    <Disclosure title="Returned data">
      <RunFields fields={Object.fromEntries(fields.slice(0, 20))} />
      {fields.length > 20 && (
        <span className="type-meta text-aomi-muted">
          Showing the first 20 fields.
        </span>
      )}
    </Disclosure>
  );
}

type Snapshot = {
  inputs?: Record<string, string>;
  permission?: string | null;
  workflow_version?: number | null;
  test_result?: WorkflowRun["test_result"];
  data?: unknown;
};
export function RunDetails({
  data,
  source,
  children,
}: {
  data: Snapshot;
  children?: ReactNode;
  source?: string;
}) {
  return (
    <>
      {source && <Pair name="Source" value={source} />}
      {data.workflow_version != null && (
        <Pair name="Version" value={"v" + data.workflow_version} />
      )}
      {data.test_result?.pinned?.map((pin) =>
        "chain_id" in pin ? (
          <Pair
            key={pin.chain_id}
            name={tokenChainLabel("eip155:" + pin.chain_id)}
            value={"Block " + pin.block.toLocaleString()}
          />
        ) : (
          <Pair
            key={pin.cluster}
            name={tokenChainLabel("solana:" + pin.cluster)}
            value={"Slot " + pin.slot.toLocaleString()}
          />
        ),
      )}
      {data.permission && (
        <Pair name="Permission" value={permissionLabel(data.permission)} />
      )}
      {data.inputs && <RunFields fields={data.inputs} />}
      {data.data != null && <ReturnedData value={data.data} />}
      {children}
    </>
  );
}
