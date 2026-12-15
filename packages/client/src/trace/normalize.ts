import { SUPPORTED_CHAINS } from "../chains";

import type { FactRole, FactSource, ToolFact } from "./types";

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

export const asString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

export const asNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

export const asInteger = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
};

export const humanize = (value: string): string => {
  const readable = value
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
  if (!readable) return "Tool";
  return readable.charAt(0).toUpperCase() + readable.slice(1);
};

export const uniqueFacts = (facts: ToolFact[]): ToolFact[] => {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    // A package's label lists its skills; its id is what identifies it.
    const name =
      fact.kind === "package" ? fact.value : (fact.label ?? fact.value);
    const key = `${fact.kind}:${fact.role ?? ""}:${name}`;
    const normalized = key.toLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
};

const normalizeChainLabel = (value: string): string =>
  value.toLowerCase().replace(/[_-]+/g, " ").trim();

const chainInfoFromName = (name: string | undefined) => {
  if (!name) return undefined;
  const normalized = normalizeChainLabel(name);
  return SUPPORTED_CHAINS.find(
    (chain) =>
      normalizeChainLabel(chain.name) === normalized ||
      chain.ticker.toLowerCase() === normalized,
  );
};

// LI.FI names Solana by its own numeric id.
export const LIFI_SOLANA_CHAIN_ID = 1151111081099710;

export const chainFact = (
  chainId: unknown,
  chainName?: unknown,
  source: FactSource = "result",
): ToolFact | null => {
  const id = asNumber(chainId);
  const name = asString(chainName);
  const chain =
    id != null
      ? SUPPORTED_CHAINS.find((known) => known.id === id)
      : chainInfoFromName(name);
  const resolvedId = chain?.id ?? id;
  if (resolvedId == null && !name) return null;

  return {
    kind: "chain",
    value: resolvedId != null ? String(resolvedId) : (name ?? ""),
    label:
      chain?.name ??
      (name
        ? humanize(name)
        : id === LIFI_SOLANA_CHAIN_ID
          ? "Solana"
          : `chain ${id}`),
    source,
  };
};

export const chainFactFromRecord = (
  record: Record<string, unknown> | null | undefined,
  source: FactSource = "result",
): ToolFact | null => {
  if (!record) return null;
  return chainFact(
    record.chain_id,
    record.chain_name ?? record.chain ?? record.network,
    source,
  );
};

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const normalizeAddress = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const lower = value.toLowerCase();
  return /^0x[a-f0-9]{40}$/.test(lower) ? lower : null;
};

export const addressFact = (
  value: unknown,
  role: FactRole,
  source: FactSource = "result",
): ToolFact | null => {
  const address = normalizeAddress(value);
  if (!address) return null;
  return {
    kind: "address",
    role: address === ZERO_ADDRESS ? "null" : role,
    value: address,
    source,
  };
};

export const tokenFact = (
  symbol: unknown,
  source: FactSource = "result",
): ToolFact | null => {
  const value = asString(symbol);
  return value ? { kind: "token", value, source } : null;
};

export const amountFact = (
  value: unknown,
  unit?: string,
  source: FactSource = "result",
): ToolFact | null => {
  const raw =
    typeof value === "bigint"
      ? value.toString()
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : asString(value);
  if (!raw) return null;
  return {
    kind: "amount",
    value: raw,
    label: unit ? `${raw} ${unit}` : raw,
    source,
  };
};

/** The summed `value_usd` of priced holdings, both families' shape; nothing
 * when none is priced. */
export const usdTotalFact = (holdings: unknown[]): ToolFact | null => {
  const values = holdings
    .map((holding) => Number(asString(asRecord(holding)?.value_usd)))
    .filter(Number.isFinite);
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0).toFixed(2);
  return {
    kind: "amount",
    role: "secondary",
    value: total,
    label: `$${Number(total).toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
    source: "result",
  };
};

export const statusFact = (
  value: unknown,
  source: FactSource = "result",
): ToolFact | null => {
  if (value === true) return { kind: "status", value: "success", source };
  if (value === false) return { kind: "status", value: "failed", source };
  const raw = asString(value);
  if (!raw) return null;
  const normalized = raw.toLowerCase().replace(/[_-]+/g, " ");
  const statuses: Record<string, string> = {
    "pending approval": "pending_approval",
    "awaiting approval": "pending_approval",
    "attestation ready": "attestation_ready",
    "needs signature": "needs_signature",
    "awaiting broadcast": "awaiting_broadcast",
    pending: "pending",
    queued: "queued",
    staged: "staged",
    passed: "passed",
    success: "success",
    succeeded: "success",
    complete: "complete",
    completed: "complete",
    confirmed: "confirmed",
    submitted: "submitted",
    prepared: "prepared",
    incomplete: "incomplete",
    partial: "partial",
    refunded: "refunded",
    unknown: "unknown",
    failed: "failed",
    error: "failed",
    rejected: "rejected",
    expired: "expired",
    revoked: "revoked",
  };
  if (Object.hasOwn(statuses, normalized)) {
    return { kind: "status", value: statuses[normalized], source };
  }
  return { kind: "status", value: raw, label: humanize(raw), source };
};

export const selectorFact = (
  value: unknown,
  label?: string,
  source: FactSource = "decoded",
): ToolFact | null => {
  const selector =
    typeof value === "string" && value.startsWith("0x") && value.length >= 10
      ? value.slice(0, 10).toLowerCase()
      : null;
  return selector ? { kind: "selector", value: selector, label, source } : null;
};

export const calldataWord = (input: string, index: number): string | null => {
  const start = 10 + index * 64;
  const word = input.slice(start, start + 64);
  return word.length === 64 ? word : null;
};

export const addressFromWord = (word: string | null): string | null => {
  if (!word) return null;
  return normalizeAddress(`0x${word.slice(24)}`);
};

export const bigintFromWord = (word: string | null): string | null => {
  if (!word) return null;
  try {
    return BigInt(`0x${word}`).toString();
  } catch {
    return null;
  }
};

export const decodedValue = (result: Record<string, unknown>): unknown => {
  const decodedRoot = asRecord(result.result_decoded);
  const decoded = asRecord(decodedRoot?.decoded);
  return decoded?.decoded;
};

/** A bare host label: lowercase, without a leading `www.`. */
export const normalizeHost = (value: unknown): string | null =>
  asString(value)
    ?.trim()
    .toLowerCase()
    .replace(/^www\./, "") || null;

export const hostnameFromUrl = (value: unknown): string | null => {
  const text = asString(value)?.trim();
  if (!text) return null;
  try {
    // Requested URLs may omit the scheme ("example.com/page").
    const url = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
    return normalizeHost(new URL(url).hostname);
  } catch {
    return null;
  }
};
