import type { WalletCapabilities } from "./wagmi-hooks";
import { walletDebug } from "@/wallet/wallet-debug";

/** EIP-1193 `request` of the connected wallet's own provider. */
export type CapabilityRequest = (args: {
  method: "wallet_getCapabilities";
  params: readonly unknown[];
}) => Promise<unknown>;

export type CapabilityMap = NonNullable<WalletCapabilities>;

/** A probe that answered: the wallet's per-chain capabilities, or no EIP-5792. */
export type CapabilityProbe = {
  capabilities: CapabilityMap;
  unsupported?: true;
};

// A provider can refuse a bundle even after advertising support. Suppress
// immediate repeats, but let a later request use an upgraded account.
const refusedUntil = new Map<string, number>();
const listeners = new Set<() => void>();
let revision = 0;
export const batchRevision = () => revision;
export function subscribeBatchAvailability(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function batchChanged() {
  revision++;
  for (const listener of listeners) listener();
}
const batchKey = (provider: string, chainId: number, account: string) =>
  `${provider}:${chainId}:${account.toLowerCase()}`;
export function markNoBatch(
  provider: string,
  chainId: number,
  account: string,
) {
  const key = batchKey(provider, chainId, account);
  const until = Date.now() + 30_000;
  refusedUntil.set(key, until);
  batchChanged();
  setTimeout(() => {
    if (refusedUntil.get(key) !== until) return;
    refusedUntil.delete(key);
    batchChanged();
  }, 30_000);
}
export function knownNoBatch(
  provider: string,
  chainId: number,
  account: string,
) {
  return (
    (refusedUntil.get(batchKey(provider, chainId, account)) ?? 0) > Date.now()
  );
}

/** JSON-RPC -32601 / "method not found" / Rabby's "doesn't has corresponding handler". */
export function isMethodNotFound(error: unknown): boolean {
  const seen = new Set<unknown>();
  for (let e: unknown = error; e && typeof e === "object" && !seen.has(e); ) {
    seen.add(e);
    const { code, message, cause } = e as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (code === -32601 || code === "-32601") return true;
    if (
      typeof message === "string" &&
      /method not found|method (?:is )?not supported|corresponding handler|method does not exist/i.test(
        message,
      )
    )
      return true;
    e = cause;
  }
  return false;
}

/** `0x2105`, `8453` and `eip155:8453` all name Base. */
export function capabilityChainId(key: string): number | undefined {
  const raw = key.startsWith("eip155:") ? key.slice(7) : key;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id >= 0 ? id : undefined;
}

/** Re-key a raw `wallet_getCapabilities` answer by decimal chain id. */
export function normalizeCapabilityKeys(raw: unknown): CapabilityMap {
  const out: CapabilityMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw)) {
    const id = capabilityChainId(key);
    if (id !== undefined && value && typeof value === "object")
      out[String(id)] = value as CapabilityMap[string];
  }
  return out;
}

/**
 * Ask the wallet for its capabilities. EIP-5792 v2 wallets (MetaMask) take
 * `[address, [chainIdHex, ...]]`; a wallet that rejects that form gets the
 * bare `[address]`. -32601 means the wallet has no EIP-5792 at all.
 */
export async function probeWalletCapabilities(args: {
  request: CapabilityRequest;
  address: string;
  chainIds: readonly number[];
}): Promise<CapabilityProbe> {
  const { request, address, chainIds } = args;
  const ask = (params: readonly unknown[]) =>
    request({ method: "wallet_getCapabilities", params });
  let raw: unknown;
  try {
    raw = await ask([address, chainIds.map((id) => `0x${id.toString(16)}`)]);
  } catch (error) {
    if (isMethodNotFound(error)) return { capabilities: {}, unsupported: true };
    walletDebug("aa:capabilities-2arg-rejected", { error: describe(error) });
    try {
      raw = await ask([address]);
    } catch (fallback) {
      if (isMethodNotFound(fallback))
        return { capabilities: {}, unsupported: true };
      throw fallback;
    }
  }
  return { capabilities: normalizeCapabilityKeys(raw) };
}

export const describe = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
