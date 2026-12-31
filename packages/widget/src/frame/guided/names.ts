import { referenceChain } from "@aomi-labs/client";
import { useRegistrySymbols } from "@/composer/capability-composer/tokens";
import type { Reading } from "./series";
import { tokenIn, withSymbol } from "./words";

const deploymentOf = ({ subject }: Reading) => {
  const token = tokenIn(subject);
  const chain = token && referenceChain(token.chain);
  return chain && { chain, address: token.address };
};

/** Names tokens the backend sent as addresses, from the token list the chat
 * already uses. A token that list does not have keeps its ids. */
export function useNamed<T extends { value: Reading }>(rows: readonly T[]) {
  const tokens = new Map(
    rows.flatMap(({ value }) => {
      const token = deploymentOf(value);
      return token ? [[`${token.chain}/${token.address}`, token] as const] : [];
    }),
  );
  const symbols = useRegistrySymbols([...tokens.values()]);
  const ids = [...tokens.keys()];
  return rows.map((row): T => {
    const token = deploymentOf(row.value);
    const symbol =
      token && symbols[ids.indexOf(`${token.chain}/${token.address}`)];
    return { ...row, value: withSymbol(row.value, symbol) };
  });
}
