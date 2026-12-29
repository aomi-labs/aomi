import { asRecord } from "../internal/record";
import { parseChainId } from "../wallet-utils";
import type { EvmWallet } from "./types";

/**
 * Typed data whose EIP-712 domain names `chainId`, a chain the wallet says it
 * has no network for. The domain only separates signatures there, so the
 * wallet signs it from the network it is on.
 */
export function isDomainOnlyChain(
  wallet: EvmWallet,
  typedData: Record<string, unknown>,
  chainId: number,
): boolean {
  return (
    wallet.supportsChain?.(chainId) === false &&
    parseChainId(asRecord(typedData.domain)?.chainId) === chainId
  );
}
