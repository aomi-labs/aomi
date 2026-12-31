import { useQueries } from "@tanstack/react-query";
import { Aomi } from "@aomi-labs/client";
import { parseTokenSearch } from "@aomi-labs/client/trace";
import { TokenIcon } from "@aomi-labs/widget/host-composition";
import { LoadingRows, Notice } from "@aomi-labs/widget/controls";

import { Chains } from "./chains";
import type { Package, PackageToken } from "./client";
import { usePackageTokens } from "./hooks";
import { Card, Mono, Row } from "./ui";

const aomi = new Aomi({ baseUrl: "", guest: false });

/** Aomi's own name and logo for the tokens a package takes from its list. */
function useRegistryTokens(tokens: PackageToken[]) {
  const listed = tokens.filter((token) => token.symbol === null);
  const found = useQueries({
    queries: listed.map((token) => {
      const address = Object.values(token.addresses)[0] ?? "";
      return {
        queryKey: ["build", "registry-token", address],
        enabled: Boolean(address),
        staleTime: Infinity,
        queryFn: async ({ signal }: { signal: AbortSignal }) =>
          parseTokenSearch(
            await aomi.raw.searchTokens({ q: address, limit: 1 }, { signal }),
          )[0] ?? null,
      };
    }),
  });
  return new Map(
    listed.map((token, index) => [token.label, found[index]?.data]),
  );
}

const iconRoute = (key?: string | null) =>
  key?.startsWith("token:")
    ? `/api/tokens/${encodeURIComponent(key.slice(6))}/icon`
    : null;

/**
 * The tokens of the live release as chats will show them: a receipt or share
 * wears the logo of what it holds, with the package's in the corner.
 */
export function TokensCard({ data, name }: { data: Package; name: string }) {
  const { data: tokens = [], error, isPending, refetch } = usePackageTokens(name);
  const registry = useRegistryTokens(tokens);
  if (isPending)
    return <LoadingRows label="Loading tokens" rows={2} />;
  if (error)
    return <Notice onRetry={() => void refetch()}>{error.message}</Notice>;
  if (!tokens.length) return null;
  const byLabel = new Map(tokens.map((token) => [token.label, token]));
  const logo = (token?: PackageToken) =>
    token && (token.icon ?? iconRoute(registry.get(token.label)?.icon));
  return (
    <Card
      title="Tokens"
      count={tokens.length}
      footer={
        data.verified
          ? undefined
          : "Only you see these names and logos, and only here. Chats show them once Aomi verifies the package."
      }
    >
      {tokens.map((token) => {
        const listed = registry.get(token.label);
        const symbol = token.symbol ?? listed?.symbol ?? token.label;
        const held = token.underlying
          ? byLabel.get(token.underlying)
          : undefined;
        return (
          <Row
            key={token.label}
            leading={
              <TokenIcon
                className="size-8"
                symbol={symbol}
                iconUrl={token.icon ?? logo(held) ?? logo(token)}
                badgeUrl={
                  token.underlying && !token.icon ? data.package.icon_url : null
                }
              />
            }
            label={symbol}
            hint={
              <>
                {token.name ?? listed?.name ?? "From Aomi’s token list"}
                {" · "}
                <Mono>{token.label}</Mono>
              </>
            }
          >
            <Chains chains={Object.keys(token.addresses)} compact />
          </Row>
        );
      })}
    </Card>
  );
}
