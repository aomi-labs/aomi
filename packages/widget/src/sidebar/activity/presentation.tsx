import { createContext, type FC, type SVGProps } from "react";
import type { ActionRequest, CommitView } from "@aomi-labs/client";
import { AomiApiError, isAomiError, shortAddress } from "@aomi-labs/client";
import { shownAmount } from "@aomi-labs/client/trace";
import { tokenChainLabel } from "@/lib/format";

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
/** The network named once beside a request's heading; what is inside then
 * names only a different one. */
export const SaidNetwork = createContext<string | undefined>(undefined);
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
    return `Estimated gas · ${Number(simulation.gas.units).toLocaleString("en-US")} units`;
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
          ? `${incoming ? "From" : "To"} ${shortAddress(change.counterparty)}`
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
          ? `${incoming ? "From" : "To"} ${shortAddress(change.counterparty)}`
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

/** What a permission lets its spender do, after the spender's name. */
export function approvalScope(approval: ApprovalChange): string {
  const can = isRevokedApproval(approval) ? "can no longer" : "can";
  if (approval.kind === "operator") return `${can} move the whole collection`;
  if (approval.kind === "token") return `${can} move this NFT`;
  return `${can} spend${isUnlimited(approval) ? " all of it" : ""}`;
}

/** Only the backend's `unlimited` flag reads as no limit; a finite cap,
 * however large, shows its number. */
export const isUnlimited = (approval: ApprovalChange) =>
  approval.kind === "allowance" &&
  Boolean(approval.unlimited) &&
  !isRevokedApproval(approval);

/** A permission's value at its row's end: the spending limit (rounded up
 * like chips, since it is a cap; in full when `exact`), "No limit",
 * "Revoked", or "Allowed" for NFT access. */
export function approvalLimit(approval: ApprovalChange, exact = false): string {
  if (isRevokedApproval(approval)) return "Revoked";
  if (approval.kind !== "allowance") return "Allowed";
  if (isUnlimited(approval)) return "No limit";
  // A cap nobody could read is never a cap of nothing.
  if (approval.amount == null) return "Limit unknown";
  const amount = formatAssetAmount(
    approval.amount,
    approval.decimals ?? undefined,
  );
  return exact ? amount : shownAmount(amount, "up");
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

export function balanceChangeNetwork(
  change: BalanceChange,
  request: ActionRequest,
): string | undefined {
  if (change.cluster) return tokenChainLabel(`solana:${change.cluster}`);
  const chainId = change.chainId ?? firstEvmChainId(request);
  return chainId ? tokenChainLabel(`eip155:${chainId}`) : undefined;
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

/** A balance change's amount as the wallet shows it: a Solana scaled-UI
 * token (a tokenized stock) multiplies its raw amount for display. `raw`
 * says what moved underneath when that differs, else the exact amount when
 * `shown` rounds it (`shownAmount`, the rule chips follow). */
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
  ) {
    const shown = shownAmount(amount);
    return shown === amount ? { shown } : { shown, raw: amount };
  }
  return {
    shown: shownAmount((Number(amount) * multiplier).toFixed(decimals)),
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

export function assetFallback(asset: string): string {
  if (!asset || asset === "native") return "Asset";
  if (asset.startsWith("0x")) return shortAddress(asset);
  // A Solana mint: base58, 32–44 characters.
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(asset)
    ? shortAddress(asset)
    : asset;
}

export function firstEvmChainId(request: ActionRequest): number | undefined {
  if (request.type === "execute_evm") return request.transactions[0]?.chain_id;
  return request.type === "sign" ? request.chainId : undefined;
}
