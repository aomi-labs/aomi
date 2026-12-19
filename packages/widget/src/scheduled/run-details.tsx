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

function RunFields({ fields }: { fields: Record<string, unknown> }) {
  const wallets = walletPickerItems(useAomiWalletKit().wallets);
  function display(value: unknown): ReactNode {
    if (value == null) return "—";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value !== "string") return String(value);
    const wallet = wallets.find(
      (w) =>
        w.walletIds?.includes(value) ||
        w.walletAddresses?.some(
          (a) =>
            a === value ||
            (a.startsWith("0x") && a.toLowerCase() === value.toLowerCase()),
        ),
    );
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
  const values = Object.values(fields);
  if (
    !values.length ||
    values.some((v) => v != null && typeof v === "object")
  ) {
    return (
      <pre className="type-meta max-h-56 overflow-auto [overflow-wrap:anywhere] whitespace-pre-wrap">
        {JSON.stringify(fields, null, 2)}
      </pre>
    );
  }
  return (
    <div className="grid min-w-0 gap-2">
      <RunFields fields={fields} />
    </div>
  );
}

type Snapshot = {
  inputs?: Record<string, string>;
  permission?: string | null;
  workflow_version?: number | null;
  test_result?: WorkflowRun["test_result"];
};
export function RunDetails({
  data,
  source,
}: {
  data: Snapshot;
  source?: string;
}) {
  return (
    <Disclosure title={source ? "Run details" : "Schedule details"}>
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
    </Disclosure>
  );
}
