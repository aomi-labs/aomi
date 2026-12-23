/** Where an asset lives on one chain; `address` is `NATIVE` for the chain's
 * own coin (ETH, SOL), as the host writes it (`eip155:8453/native`). */
export type TokenDeployment = {
  chain: string;
  address: string;
  decimals?: number;
};

export const NATIVE = "native";

/** One `/api/tokens/search` row: an asset in Aomi's registry and its
 * deployments on the chains Aomi supports (only the tagged one when the
 * search named a chain). */
export type TokenResult = {
  symbol: string;
  name: string;
  icon: string | null;
  deployments: TokenDeployment[];
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The search's rows; a row without a symbol or a deployment is dropped. */
export function parseTokenSearch(value: unknown): TokenResult[] {
  const rows = (value as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw): TokenResult[] => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const symbol = text(row.symbol);
    const deployments = Array.isArray(row.deployments)
      ? row.deployments.flatMap((entry): TokenDeployment[] => {
          const chain = text(entry?.chain);
          const address = text(entry?.address);
          const decimals = entry?.decimals;
          return chain && address
            ? [
                {
                  chain,
                  address,
                  ...(Number.isInteger(decimals) &&
                    decimals >= 0 &&
                    decimals <= 255 && { decimals }),
                },
              ]
            : [];
        })
      : [];
    if (!symbol || deployments.length === 0) return [];
    return [
      {
        symbol,
        name: text(row.name),
        icon: text(row.icon) || null,
        deployments,
      },
    ];
  });
}
