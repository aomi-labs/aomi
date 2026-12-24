import type { FC, SVGProps } from "react";
import type { ActionRequest, CommitView } from "@aomi-labs/client";
import {
  AomiApiError,
  isAomiError,
  normalizeSolanaCluster,
  shortAddress,
} from "@aomi-labs/client";
import { getDefaultSvmNetworkLabel } from "@/wallet/catalog/svm-networks";
import { groupedExact, shownAmount } from "@aomi-labs/client/trace";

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
          ? "Expected NFT mint"
          : outgoing
            ? "NFT burn"
            : "NFT change"
        : incoming
          ? "Expected NFT transfer in"
          : outgoing
            ? "NFT transfer out"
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
          ? "Expected collectible mint"
          : outgoing
            ? "Collectible burn"
            : "Collectible change"
        : incoming
          ? "Expected collectible transfer in"
          : outgoing
            ? "Collectible transfer out"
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

  const value = `${incoming ? "+" : outgoing ? "−" : ""}${formatAssetAmount(change.amount, decimals)} ${symbol}`;
  if (change.debt) {
    return {
      verb: incoming
        ? "Debt increased"
        : outgoing
          ? "Debt reduced"
          : "Debt change",
      value,
    };
  }
  return {
    verb: incoming ? "You receive" : outgoing ? "You send" : "Wallet change",
    value,
  };
}

const isCollectionStandard = (standard: ApprovalChange["standard"]) =>
  ["erc721", "erc1155", "erc721_or_erc1155"].includes(standard);

/** What a permission covers, the first part of its row's line. */
export function approvalScope(approval: ApprovalChange): string {
  if (approval.kind === "operator")
    return approval.standard === "spl_token"
      ? "Token account ownership"
      : isCollectionStandard(approval.standard)
        ? "Entire collection"
        : "Permission";
  if (approval.kind === "token")
    return approval.standard === "erc721" ? "One NFT" : "Permission";
  return "Spending limit";
}

/** Base units need a token scale. Keep already-decimal values as given. */
export function validQuantity(
  amount: string | null | undefined,
  decimals?: number | null,
): amount is string {
  return (
    typeof amount === "string" &&
    /^\d+(?:\.\d+)?$/.test(amount) &&
    (decimals == null ||
      (Number.isInteger(decimals) && decimals >= 0 && decimals <= 255))
  );
}

/** A quantity and a change of authority are separate facts. In particular,
 * an SPL delegate can remain assigned with a spending limit of zero. */
export function approvalValue(approval: ApprovalChange): {
  limit?: string;
  revoked?: true;
  warning?: true;
} {
  const { kind, standard, approved, unlimited, amount, decimals, tokenId } =
    approval;
  const revoked = { limit: "Revoked", revoked: true } as const;
  if (
    !approval.spender.trim() ||
    (approved === false && unlimited) ||
    (standard === "spl_token" ? approval.chainId != null : !!approval.cluster)
  )
    return {};
  if (kind !== "allowance") {
    if (approved == null || amount != null) return {};
    if (kind === "token") {
      if (
        standard !== "erc721" ||
        !/^\d+$/.test(tokenId ?? "") ||
        unlimited ||
        approved === isZeroAddress(approval.spender)
      )
        return {};
      return approved
        ? { limit: "Allowed" }
        : { limit: "NFT approval cleared", revoked: true };
    }
    if (kind !== "operator" || tokenId != null) return {};
    if (standard === "spl_token")
      return approved ? { limit: "Full control", warning: true } : {};
    if (!isCollectionStandard(standard)) return {};
    return approved ? { limit: "Allowed", warning: true } : revoked;
  }

  if (
    (standard !== "erc20" && standard !== "spl_token") ||
    tokenId != null ||
    (amount != null && !validQuantity(amount, decimals))
  )
    return {};
  const zero = amount != null && !/[1-9]/.test(amount);
  if (approved === false) return amount == null || zero ? revoked : {};
  if (unlimited) return zero ? {} : { limit: "Unlimited", warning: true };
  if (amount == null) return {};
  if (zero) {
    if (standard === "spl_token") return { limit: "0" };
    return approved ? {} : revoked;
  }
  return {
    limit:
      decimals == null && !amount.includes(".")
        ? `${groupedExact(amount)} raw units`
        : groupedExact(formatAssetAmount(amount, decimals ?? undefined)),
  };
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

/** `exact`: the simulated amount in full; else cut like chips. */
export function formatFeeSummary(
  fees: Simulation["fees"],
  exact = false,
): string {
  const first = fees[0];
  if (!first) return "Unavailable";
  const decimals =
    first.decimals ?? (first.asset === "native" ? 18 : undefined);
  const symbol =
    first.symbol ??
    (first.asset === "native" ? "native" : assetFallback(first.asset));
  const suffix = fees.length > 1 ? ` + ${fees.length - 1} more` : "";
  const amount = formatAssetAmount(first.amount, decimals);
  return `${exact ? amount : shownAmount(amount)} ${symbol}${suffix}`;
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
  const code = isAomiError(error) ? error.code : undefined;
  if (
    code === "commit_internal_error" ||
    message.includes('"commit_internal_error"')
  )
    return "Couldn’t verify the transaction. Check your wallet before trying again.";
  const refusal =
    refusedSigned(code) ??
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

/** An amount for a review row: every whole digit, then four decimals (below
 * one, four significant digits). One that would read as zero stays exact. */
function reviewAmount(exact: string): string {
  const match = /^(\d+)\.(\d+)$/.exec(exact);
  if (!match) return groupedExact(exact);
  const [, whole, fraction] = match;
  const zeros = /^0*$/.test(whole) ? /^0*/.exec(fraction)![0].length : 0;
  const places = zeros + 4;
  if (fraction.length <= places || zeros === fraction.length)
    return groupedExact(exact);
  const kept = BigInt(whole + fraction.slice(0, places));
  const rounded = kept + BigInt(fraction[places]! >= "5" ? 1 : 0);
  return groupedExact(formatAssetAmount(rounded.toString(), places));
}

/** The amount as a review row shows it (`reviewAmount`), with `raw` the exact
 * one when that cut anything. A scaled-UI token also discloses the underlying
 * quantity. Multiply the two supplied decimals without a float round-trip. */
export function shownAssetAmount(
  change: Pick<BalanceChange, "amount" | "uiMultiplier">,
  decimals?: number,
): { shown: string; raw?: string } {
  const amount = formatAssetAmount(change.amount, decimals);
  const cut = (exact: string) => {
    const shown = reviewAmount(exact);
    return shown === groupedExact(exact) ? { shown } : { shown, raw: exact };
  };
  const multiplier = change.uiMultiplier;
  if (!multiplier || /^1(?:\.0+)?$/.test(multiplier)) return cut(amount);
  if (!validQuantity(multiplier) || !/[1-9]/.test(multiplier))
    return { shown: `${groupedExact(amount)} unscaled` };
  const scale = (value: string) => value.split(".")[1]?.length ?? 0;
  const product =
    BigInt(amount.replace(".", "")) * BigInt(multiplier.replace(".", ""));
  return {
    shown: reviewAmount(
      formatAssetAmount(product.toString(), scale(amount) + scale(multiplier)),
    ),
    raw: `${amount} raw × ${multiplier} display multiplier`,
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
