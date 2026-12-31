import { referenceChain } from "@aomi-labs/client";
import { useRegistrySymbols } from "@/composer/capability-composer/tokens";
import { gasToken } from "@/controls/network-metadata";
import type { Reading } from "./series";
import { tokenIn, withSymbol } from "./words";

const deploymentOf = ({ subject }: Reading) => {
  const token = tokenIn(subject);
  const chain = token && referenceChain(token.chain);
  return chain && { chain, address: token.address };
};

/** The coin a known chain pays its fees in. */
const nativeOf = ({ chain, address }: { chain: string; address: string }) =>
  address === "native" ? gasToken(chain) : undefined;

/** Names tokens the backend sent as addresses. A chain's own coin comes from the
 * chain's data and any other token from the token list the chat already uses.
 * A token that list does not have keeps its ids. */
export function useNamed<T extends { value: Reading }>(rows: readonly T[]) {
  const tokens = new Map(
    rows.flatMap(({ value }) => {
      const token = deploymentOf(value);
      return token && !nativeOf(token)
        ? [[`${token.chain}/${token.address}`, token] as const]
        : [];
    }),
  );
  const symbols = useRegistrySymbols([...tokens.values()]);
  const ids = [...tokens.keys()];
  return rows.map((row): T => {
    const token = deploymentOf(row.value);
    const symbol =
      token &&
      (nativeOf(token) ??
        symbols[ids.indexOf(`${token.chain}/${token.address}`)]);
    return { ...row, value: withSymbol(row.value, symbol) };
  });
}
