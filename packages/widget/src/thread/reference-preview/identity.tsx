import { gasToken } from "@/controls/network-metadata";
import { EthereumIcon, SolanaIcon } from "@/icons/chain-icons";
import { EVM_EXPLORERS } from "../explorer-links";
import { useEffect } from "react";
import { shortAddress } from "@aomi-labs/client";
import { usePackagePickerItems } from "@/composer/capability-composer/catalog";
import {
  deploymentKey,
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import {
  formatUsd,
  NATIVE,
  type TokenDeployment,
  addressKey,
} from "@aomi-labs/client/trace";
import { isAccountHolding, tokenGroups, walletTotals } from "@/portfolio/model";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { PriceBlock } from "@/portfolio/token-sheet";
import { Header, Network, Row, Rows, type Mark } from "./card";
import { formatAmount } from "@/lib/format";
import { ArrowSquareOutIcon } from "@/icons/ui-icons";

export function PackageDetail({
  id,
  name,
  Icon,
}: {
  id: string;
  name: string;
  Icon: Mark;
}) {
  const item = usePackagePickerItems().find((item) => item.id === id);
  return (
    <>
      <Header Icon={Icon} title={name} detail={id} />
      {item?.description && (
        <div className="text-aomi-muted mt-2 line-clamp-3">
          {item.description}
        </div>
      )}
    </>
  );
}

export function TokenDetail({
  symbol,
  Icon,
  name,
  deployment,
  deployments,
  href,
  unverified,
}: {
  symbol: string;
  Icon: Mark;
  name?: string;
  deployment?: TokenDeployment;
  deployments?: TokenDeployment[];
  href?: string;
  unverified?: string;
}) {
  const portfolio = useOptionalPortfolio();
  const load = portfolio?.load;
  useEffect(() => {
    if (!unverified) load?.();
  }, [load, unverified]);
  // Registry identity, never ticker equality, decides which wallet balances
  // belong to the asset. A deployment reference narrows this to one chain.
  const allowed = new Set(
    (deployment ? [deployment] : (deployments ?? [])).map(deploymentKey),
  );
  const groups = unverified
    ? []
    : tokenGroups(
        (portfolio?.tokens ?? []).flatMap((group) =>
          group.rows.filter(
            (row) =>
              isAccountHolding(row) && allowed.has(deploymentKey(row.token)),
          ),
        ),
      );
  const held = groups.length === 1 ? groups[0] : undefined;
  const source =
    deployment ??
    held?.rows.find((r) => r.token.price)?.token ??
    (deployments?.length === 1 ? deployments[0] : undefined);
  const asset =
    source && !unverified ? source.chain + "/" + source.address : null;
  const address = deployment?.address;
  return (
    <>
      <Header
        Icon={Icon}
        title={name || held?.name || symbol}
        detail={
          deployment ? (
            <Network chain={deployment.chain} />
          ) : name && name !== symbol ? (
            symbol
          ) : undefined
        }
      />
      {unverified ? (
        <div className="text-aomi-muted mt-2">{unverified}</div>
      ) : (
        portfolio &&
        asset && (
          <div className="mt-2 empty:hidden">
            <PriceBlock
              key={asset}
              compact
              group={{ symbol, price: held?.price ?? null }}
              asset={asset}
              load={portfolio.history}
            />
          </div>
        )
      )}
      <Rows>
        {held?.amount != null && (
          <Row label="Wallet balance">
            {formatAmount(held.amount)} {symbol}
            {held.usd != null && (
              <span className="text-aomi-muted font-normal">
                {" "}
                · {formatUsd(held.usd)}
              </span>
            )}
          </Row>
        )}
        {address && address !== "native" && (
          <Row label="Address">
            {href ? (
              <a
                className="text-aomi-accent-strong hover:underline"
                target="_blank"
                rel="noopener noreferrer"
                href={href}
                title={address}
              >
                {shortAddress(address)}{" "}
                <ArrowSquareOutIcon aria-hidden className="inline size-3" />
              </a>
            ) : (
              shortAddress(address)
            )}
          </Row>
        )}
        {!deployment && !held && !!deployments?.length && (
          <Row label="Networks">{deployments.length}</Row>
        )}
      </Rows>
    </>
  );
}

function GasTokenIcon({ chain, symbol }: { chain: string; symbol: string }) {
  const token = useRegistryToken(symbol, { chain, address: NATIVE });
  const fallback =
    symbol === "ETH" ? EthereumIcon : symbol === "SOL" ? SolanaIcon : null;
  const Icon = token?.icon ? tokenMark(token.icon, symbol) : fallback;
  return Icon && <Icon className="size-[1em]" />;
}

export function NetworkDetail({
  chain,
  name,
  Icon,
}: {
  chain: string;
  name: string;
  Icon: Mark;
}) {
  const id = Number(chain.split(":")[1]);
  const ticker = gasToken(chain);
  const explorer =
    EVM_EXPLORERS[id]?.base ??
    (chain === "solana:mainnet" ? "https://solscan.io" : undefined);
  return (
    <>
      <Header Icon={Icon} title={name} detail={id ? "Network " + id : chain} />
      <Rows>
        {ticker && (
          <Row label="Gas token">
            <span className="inline-flex items-center gap-1 align-middle">
              <GasTokenIcon chain={chain} symbol={ticker} />
              {ticker}
            </span>
          </Row>
        )}
        {explorer && (
          <Row label="Explorer">
            <a
              className="text-aomi-accent-strong hover:underline"
              href={explorer}
              target="_blank"
              rel="noopener noreferrer"
            >
              {new URL(explorer).hostname}{" "}
              <ArrowSquareOutIcon aria-hidden className="inline size-3" />
            </a>
          </Row>
        )}
      </Rows>
    </>
  );
}

export function WalletDetail({
  address,
  name,
  Icon,
}: {
  address: string;
  name: string;
  Icon?: Mark;
}) {
  const portfolio = useOptionalPortfolio();
  const read = portfolio?.data?.wallets.find(
    (w) => addressKey(w.wallet) === addressKey(address),
  );
  const wallet = portfolio?.wallets.find(
    (w) =>
      w.walletIds?.length &&
      w.addresses.some((a) => addressKey(a) === addressKey(address)),
  );
  const total =
    wallet && read
      ? walletTotals({ wallets: [read] }, [wallet]).get(wallet.id)
      : undefined;
  const top =
    wallet && read
      ? tokenGroups(
          read.tokens.valued.map((token) => ({ token, wallet, address })),
        ).slice(0, 2)
      : [];
  return (
    <>
      <Header
        Icon={Icon}
        title={name}
        detail={<span title={address}>{shortAddress(address)}</span>}
      />
      {total != null && (
        <div className="type-title-page mt-2 font-medium tracking-tight tabular-nums">
          {formatUsd(total)}
          {!!read &&
            (read.unpriced > 0 ||
              read.chains.some((c) => c.coverage !== "full")) && (
              <span className="text-aomi-muted type-label ml-2 font-normal tracking-normal">
                Partial value
              </span>
            )}
        </div>
      )}
      <Rows>
        {top.map((t) => {
          const Coin = tokenMark(t.icon, t.symbol);
          return (
            t.amount != null && (
              <Row
                key={t.group}
                label={
                  <span className="inline-flex items-center gap-1">
                    <Coin className="size-3.5" />
                    {t.symbol}
                  </span>
                }
              >
                {formatAmount(t.amount)} {t.symbol}
              </Row>
            )
          );
        })}
      </Rows>
    </>
  );
}
