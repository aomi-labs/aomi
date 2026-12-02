import type { FC, SVGProps } from "react";
import type { ActionRequest, CommitView } from "@aomi-labs/client";
import {
  AomiApiError,
  isAomiError,
  normalizeSolanaCluster,
  shortAddress,
} from "@aomi-labs/client";
import { SignatureIcon, StackIcon } from "@/icons/ui-icons";
import { STAGED_ACTION_ICON_REGISTRY } from "@aomi-labs/client/trace";
import { traceIcon } from "@/thread/trace-icons";
import { getDefaultSvmNetworkLabel } from "@/wallet/catalog/svm-networks";

/** What the panel and the sign page say once a transaction is out, until
 * Commit Service confirms it. */
export const SENT_LABEL = "Sent, waiting for confirmation";

/**
 * Commit Service holds the transaction the wallet sent: it is submitted, or
 * the wallet attempt is reported or being observed. The browser wallet's own
 * receipt never counts: the wallet may sit on another network than the one
 * Commit Service watches, and the UI follows Commit Service.
 */
export function commitSent(view: CommitView): boolean {
  return (
    view.state === "submitted" ||
    view.wallet_attempt?.state === "reported" ||
    view.wallet_attempt?.state === "observing"
  );
}

export type Simulation = Extract<
  ActionRequest,
  { type: "execute_evm" | "execute_svm" }
>["simulation"];
export type BalanceChange = Simulation["balanceChanges"][number];
export type ApprovalChange = Simulation["approvals"][number];
export type TransactionIcon = FC<SVGProps<SVGSVGElement>>;
export type SupportedChain = {
  id: number;
  name: string;
  nativeCurrency?: { symbol?: string };
  rpcUrls?: { default: { http: readonly string[] } };
};

const STALE_FAILED_SIMULATION_WARNING = "simulation did not pass";

/** Keyboard focus ring for the panel's controls. The transaction list clips
 * overflow, so an offset outline would be cut off: draw it inside the control
 * instead, and none after a pointer click. */
export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-aomi-ring";

export type TransactionView = {
  label: string;
  network: string;
  chainId?: number;
  destination?: string;
  protocol?: string;
  kind: "approval" | "action";
  Icon: TransactionIcon;
};

export function transactionSemantic(
  label: string,
  kind?: string,
): Pick<TransactionView, "kind" | "Icon"> {
  const text = `${kind ?? ""} ${label}`.toLowerCase().replaceAll("_", " ");
  const icon = STAGED_ACTION_ICON_REGISTRY.find(([pattern]) =>
    pattern.test(text),
  )?.[1];
  const Icon = icon ? traceIcon(icon) : StackIcon;
  return {
    kind: /approv|allowance|permit/.test(text) ? "approval" : "action",
    Icon,
  };
}

export function pageRangeLabel(
  startIndex: number,
  visible: number,
  total: number,
): string {
  const start = startIndex + 1;
  const end = start + visible - 1;
  return `${start}${end > start ? `–${end}` : ""} of ${total}`;
}

export function simulationCostSummary(
  simulation: Simulation | undefined,
): string {
  if (!simulation) return "No network fee";
  if (simulation.fees.length) {
    return `~${formatFeeSummary(simulation.fees)} fee`;
  }
  if (simulation.gas?.units) {
    return `Estimated gas · ${formatInteger(simulation.gas.units)} units`;
  }
  return simulation.status === "failed"
    ? "No gas will be spent"
    : "Gas estimate unavailable";
}

export function friendlyTransactionLabel(label: string, kind?: string): string {
  let clean = label.trim();
  const normalizedKind = kind?.toLowerCase() ?? "";

  clean = clean
    .replace(/\s+using\s+quote\s+\S+\s*$/i, "")
    .replace(/\s+on\s+chain\s+\d+\s*$/i, "")
    .replace(/^approve\s+li\.fi\s+swap\s+spender\s+for\s+exact\s+/i, "Approve ")
    .replace(/^li\.fi\s+same-chain\s+swap\s+quote\s+\S+\s*:\s*/i, "Swap ")
    .replace(/^li\.fi\s+same-chain\s+swap\s+/i, "Swap ")
    .replace(/[^\S\n]+/g, " ")
    .trim();

  if (normalizedKind.includes("approve") && !/^approve\b/i.test(clean)) {
    return `Approve ${clean}`;
  }
  // Bridges saved before the swap/bridge split carry the `lifi_swap` kind.
  if (normalizedKind.includes("swap") && !/^(swap|bridge)\b/i.test(clean)) {
    return `Swap ${clean}`;
  }
  return clean;
}

/**
 * A card's title and details: a label is `<short title>\n<details>`. An older
 * one-line label has no details, so its title keeps at most four words, and a
 * decoded call, e.g. `pool.supply(asset: 0x8335…, amount: 1000000)`, keeps its
 * function: `pool.supply(…)`. The card puts the full label on hover.
 */
export function transactionTitle(label: string): {
  title: string;
  details?: string;
} {
  const [title, ...details] = label.split(/\s*\n\s*/u);
  if (details.length) return { title, details: details.join(" ") };
  const call = /^[\w$.-]+\((?!\))/u.exec(label);
  if (call) return { title: `${call[0]}…)` };
  const words = label.split(/\s+/u);
  return {
    title: words.length > 4 ? `${words.slice(0, 4).join(" ")}…` : label,
  };
}

export function assetChangePresentation(
  change: BalanceChange,
  symbol: string,
  decimals?: number,
): { verb: string; value: string; detail?: string } {
  const incoming = change.direction === "in";
  const outgoing = change.direction === "out";
  const zeroCounterparty = isZeroAddress(change.counterparty);
  const collection = change.name ?? symbol;

  if (change.standard === "erc721") {
    return {
      verb: zeroCounterparty
        ? incoming
          ? "NFT minted"
          : outgoing
            ? "NFT burned"
            : "NFT change"
        : incoming
          ? "NFT received"
          : outgoing
            ? "NFT sent"
            : "NFT change",
      value: `${collection}${change.tokenId ? ` #${change.tokenId}` : ""}`,
      detail: zeroCounterparty
        ? incoming
          ? "New to your wallet"
          : "Removed from circulation"
        : change.counterparty
          ? `${incoming ? "From" : "To"} ${shortAddress(change.counterparty, { head: 8, tail: 6 })}`
          : "ERC-721",
    };
  }

  if (change.standard === "erc1155") {
    return {
      verb: zeroCounterparty
        ? incoming
          ? "Collectible minted"
          : outgoing
            ? "Collectible burned"
            : "Collectible change"
        : incoming
          ? "Collectible received"
          : outgoing
            ? "Collectible sent"
            : "Collectible change",
      value: `${incoming ? "+" : outgoing ? "−" : ""}${formatAssetAmount(change.amount, 0)} × ${collection}${change.tokenId ? ` #${change.tokenId}` : ""}`,
      detail: zeroCounterparty
        ? incoming
          ? "New to your wallet"
          : "Removed from circulation"
        : change.counterparty
          ? `${incoming ? "From" : "To"} ${shortAddress(change.counterparty, { head: 8, tail: 6 })}`
          : "ERC-1155",
    };
  }

  return {
    verb: incoming ? "You receive" : outgoing ? "You send" : "Wallet change",
    value: `${incoming ? "+" : outgoing ? "−" : ""}${formatAssetAmount(change.amount, decimals)} ${symbol}`,
  };
}

export function approvalTitle(
  approval: ApprovalChange,
  symbol: string,
): string {
  const revoked = isRevokedApproval(approval);
  if (approval.kind === "allowance") {
    if (revoked) return `Revoke ${symbol} spending`;
    if (approval.unlimited) return `Unlimited ${symbol} spending`;
    return `Allow ${formatAssetAmount(approval.amount ?? "0", approval.decimals ?? undefined)} ${symbol}`;
  }

  const token = approval.tokenId ? `${symbol} #${approval.tokenId}` : symbol;
  if (approval.kind === "token") {
    return revoked ? `Revoke ${token} approval` : `Approve ${token}`;
  }
  return revoked
    ? `Revoke access to all ${symbol}`
    : `Allow access to all ${symbol}`;
}

export function approvalScope(approval: ApprovalChange): string {
  if (isRevokedApproval(approval)) {
    if (approval.kind === "operator") return "Collection access removed";
    if (approval.kind === "token") return "NFT access removed";
    return "Spending access removed";
  }
  if (approval.kind === "operator") return "Entire collection";
  if (approval.kind === "token") return "One NFT";
  if (approval.unlimited) return "No spending limit";
  return "Spending limit";
}

export function isRevokedApproval(approval: ApprovalChange): boolean {
  return (
    approval.approved === false ||
    approval.amount === "0" ||
    (approval.kind === "token" && isZeroAddress(approval.spender))
  );
}

export function isZeroAddress(value: string | null | undefined): boolean {
  return Boolean(value && /^0x0{40}$/i.test(value));
}

/** A Solana cluster's display name ("Solana", "Solana Devnet"), from any of
 * its spellings (`mainnet-beta`, `solana:mainnet`); a custom one as given. */
export function solanaNetworkName(cluster: string | undefined): string {
  const normalized = normalizeSolanaCluster(cluster);
  return normalized
    ? getDefaultSvmNetworkLabel(normalized)
    : (cluster ?? "Solana");
}

export function balanceChangeNetwork(
  change: BalanceChange,
  request: ActionRequest,
  supportedChains?: readonly SupportedChain[],
): string | undefined {
  if (change.cluster) return solanaNetworkName(change.cluster);
  const chainId = change.chainId ?? firstEvmChainId(request);
  if (!chainId) return undefined;
  return (
    supportedChains?.find((chain) => chain.id === chainId)?.name ??
    `Chain ${chainId}`
  );
}

export function visibleSimulationWarnings(
  simulation: Simulation | undefined,
): string[] {
  if (!simulation) return [];
  if (simulation.status !== "passed") return simulation.warnings;
  return simulation.warnings.filter(
    (warning) =>
      warning.trim().toLowerCase() !== STALE_FAILED_SIMULATION_WARNING,
  );
}

export function formatFeeSummary(fees: Simulation["fees"]): string {
  const first = fees[0];
  if (!first) return "Unavailable";
  const decimals =
    first.decimals ?? (first.asset === "native" ? 18 : undefined);
  const symbol =
    first.symbol ??
    (first.asset === "native" ? "native" : assetFallback(first.asset));
  const suffix = fees.length > 1 ? ` + ${fees.length - 1} more` : "";
  return `${formatAssetAmount(first.amount, decimals)} ${symbol}${suffix}`;
}

/** Commit Service refused the signature: nothing was sent. */
const REFUSED_SIGNED: Record<string, string> = {
  commit_signed_out_of_compute:
    "The wallet's added safety checks ran out of compute, so nothing was sent. Try again.",
  commit_signed_would_fail:
    "This transaction would fail now, so nothing was sent. Ask for a fresh quote.",
  commit_envelope_mismatch:
    "The wallet changed the transaction beyond what it may, so nothing was sent.",
  commit_older_review_first:
    "An earlier review is still waiting. Sign or reject it first.",
  commit_restage_needed:
    "An earlier review was rejected, so this one is out of order. Ask again to prepare it fresh.",
};

/** What a commit that ended with `code` says, when Commit Service refused it. */
export function refusedSigned(code: string | null | undefined) {
  return code && Object.hasOwn(REFUSED_SIGNED, code)
    ? REFUSED_SIGNED[code]
    : undefined;
}

/** The earlier review a refused signature waits for. Ref routes keep it in
 * the error's details, thread routes in the response body. */
export function olderReviewRef(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const details = error instanceof AomiApiError ? error.details : undefined;
  return /"older_commit_ref":\s*"([^"]+)"/.exec(
    `${error.message} ${JSON.stringify(details ?? null)}`,
  )?.[1];
}

/** A failed send or signature as one readable line: a transaction the
 * network refused in its preflight check keeps its reason, not its logs. */
export function reviewErrorTitle(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "Action response failed";
  // Ref routes type the code; thread routes leave it in the response body.
  const refusal =
    refusedSigned(isAomiError(error) ? error.code : undefined) ??
    refusedSigned(
      Object.keys(REFUSED_SIGNED).find((key) => message.includes(key)),
    );
  if (refusal) return refusal;
  const refused =
    /Transaction simulation failed: (?:Error processing Instruction \d+: )?([^.\n]+)/.exec(
      message,
    );
  return refused
    ? `The network refused the transaction: ${refused[1].trim()}.`
    : message;
}

/** A balance change's amount as the wallet shows it: a Solana scaled-UI
 * token (a tokenized stock) multiplies its raw amount for display. `raw`
 * says what moved underneath when that differs. */
export function shownAssetAmount(
  change: Pick<BalanceChange, "amount" | "uiMultiplier">,
  decimals?: number,
): { shown: string; raw?: string } {
  const amount = formatAssetAmount(change.amount, decimals);
  const multiplier = Number(change.uiMultiplier);
  if (
    !Number.isFinite(multiplier) ||
    multiplier <= 0 ||
    multiplier === 1 ||
    decimals == null
  )
    return { shown: amount };
  const shown = (Number(amount) * multiplier)
    .toFixed(decimals)
    .replace(/\.?0+$/, "");
  return {
    shown,
    raw: `${amount} raw × ${Number(multiplier.toPrecision(6))} display multiplier`,
  };
}

export function formatAssetAmount(amount: string, decimals?: number): string {
  const normalized = amount.trim();
  if (!normalized) return "0";
  if (normalized.includes(".") || decimals === undefined) return normalized;
  try {
    const negative = normalized.startsWith("-");
    const digits = (negative ? normalized.slice(1) : normalized).replace(
      /^0+(?=\d)/,
      "",
    );
    if (!/^\d+$/.test(digits)) return normalized;
    if (decimals === 0) return `${negative ? "-" : ""}${digits}`;
    const padded = digits.padStart(decimals + 1, "0");
    const whole = padded.slice(0, -decimals);
    const fraction = padded.slice(-decimals).replace(/0+$/, "");
    const value = fraction ? `${whole}.${fraction}` : whole;
    return `${negative ? "-" : ""}${value}`;
  } catch {
    return normalized;
  }
}

export function formatInteger(value: string): string {
  try {
    return new Intl.NumberFormat("en-US").format(BigInt(value));
  } catch {
    return value;
  }
}

export function assetFallback(asset: string): string {
  if (!asset || asset === "native") return "Asset";
  if (asset.startsWith("0x")) return shortAddress(asset, { head: 8, tail: 6 });
  // A Solana mint: base58, 32–44 characters.
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(asset)
    ? shortAddress(asset, { head: 4, tail: 4 })
    : asset;
}

export function firstEvmChainId(request: ActionRequest): number | undefined {
  if (request.type === "execute_evm") return request.transactions[0]?.chain_id;
  return request.type === "sign" ? request.chainId : undefined;
}
