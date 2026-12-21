"use client";

import { useState } from "react";
import {
  accountReference,
  resolveHolding,
  type ServiceReference,
} from "./service-reference";
import { addressKey, formatUsd, packageName } from "@aomi-labs/client/trace";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { DetailSheet, DetailBody, Fact } from "./detail-sheet";
import { MarketSheet } from "./position-sheet";
import { TokenSheet } from "./token-sheet";
import { WalletLabel } from "./parts";
import type { PortfolioContextValue } from "./portfolio-context";
import {
  formatAmount,
  positionGroups,
  type ServiceAccountRow,
  type PositionRow,
  type TokenGroup,
} from "./model";

export default function ServiceDetail({
  target,
  portfolio,
  accounts,
  onClose,
}: {
  target: ServiceReference;
  portfolio: Pick<
    PortfolioContextValue,
    | "positions"
    | "tokens"
    | "status"
    | "updating"
    | "packageNames"
    | "ask"
    | "history"
    | "inspectService"
  >;
  accounts: ServiceAccountRow[];
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<{
    position?: string;
    token?: string;
  }>();
  const match = resolveHolding(target, portfolio, accounts);
  const position = selected
    ? match.positions.find((r) => r.position.key === selected.position)
    : match.position;
  const token = selected
    ? match.tokens.find((g) => g.group === selected.token)
    : match.token;
  const ask = (
    selection: PositionRow[] | TokenGroup,
    text?: string,
    walletId?: string,
  ) => {
    onClose();
    void portfolio.ask(selection, text, walletId);
  };
  if (position)
    return (
      <MarketSheet
        group={positionGroups([position])[0]!}
        names={portfolio.packageNames}
        onClose={onClose}
        onAsk={ask}
      />
    );
  if (token)
    return (
      <TokenSheet
        group={token}
        history={portfolio.history}
        balancesAt={token.serviceRows[0]?.token.updated_at ?? null}
        onAccount={(row) => {
          setSelected(undefined);
          portfolio.inspectService?.(accountReference(row));
        }}
        onClose={onClose}
        onAsk={ask}
      />
    );
  const location = match.places[0]?.location ?? {
    package: target.package,
    name: packageName(target.package, portfolio.packageNames),
    network: target.network,
  };
  const loading =
    portfolio.status === "loading" ||
    portfolio.updating ||
    portfolio.status === "idle";
  const unavailable =
    !!selected ||
    !match.places.length ||
    (target.kind === "asset" &&
      !match.positions.length &&
      !match.tokens.length);
  const description =
    target.kind === "account"
      ? "Account"
      : target.usage === "position"
        ? "Position"
        : "Asset";
  return (
    <DetailSheet
      kind="account"
      wallet={false}
      mark={<ServiceMark location={location} className="size-7" />}
      title={serviceName(location)}
      description={description}
      onClose={onClose}
    >
      {unavailable ? (
        <p className="type-meta text-aomi-muted py-4">
          {loading
            ? "Reading portfolio…"
            : portfolio.status === "failed"
              ? "Portfolio unavailable"
              : "This holding isn’t in your current portfolio."}
        </p>
      ) : (
        match.places.map(({ account, wallet, address, coverage }) => (
          <DetailBody
            key={[account.id, address].join("/")}
            label={account.label || "Account value"}
            value={
              account.equity_usd == null
                ? "Unpriced"
                : formatUsd(Number(account.equity_usd))
            }
            side={<WalletLabel wallet={wallet} address={address} />}
            summary={
              coverage === "failed" ? (
                <span className="type-meta text-aomi-muted">
                  Last known balances
                </span>
              ) : null
            }
          >
            {account.available_usd != null && (
              <Fact label="Available">
                {formatUsd(Number(account.available_usd))}
              </Fact>
            )}
            {match.tokens.map((group) => {
              const row = group.serviceRows.find(
                (r) =>
                  r.account.id === account.id &&
                  addressKey(r.address) === addressKey(address) &&
                  r.location.package === location.package &&
                  r.location.network === location.network,
              );
              return (
                row && (
                  <button
                    type="button"
                    className="hover:bg-aomi-fill-hover rounded-control w-full"
                    key={group.group}
                    onClick={() => setSelected({ token: group.group })}
                  >
                    <Fact label={group.symbol}>
                      <ServiceMark
                        location={location}
                        icon={group.icon}
                        symbol={group.symbol}
                        className="size-4"
                      />
                      {row.token.amount == null
                        ? "—"
                        : formatAmount(row.token.amount)}
                    </Fact>
                  </button>
                )
              );
            })}
            {match.positions
              .filter(
                (r) =>
                  r.position.account === account.id &&
                  addressKey(r.address) === addressKey(address),
              )
              .map(({ position: p }) => (
                <button
                  type="button"
                  className="hover:bg-aomi-fill-hover rounded-control w-full"
                  key={p.key}
                  onClick={() => setSelected({ position: p.key })}
                >
                  <Fact label={p.name || "Position"}>
                    <ServiceMark
                      location={location}
                      icon={p.legs[0]?.icon}
                      symbol={p.legs[0]?.symbol ?? undefined}
                      className="size-4"
                    />
                    <span>
                      {p.legs[0]?.amount != null &&
                        formatAmount(p.legs[0].amount)}{" "}
                      {p.legs[0]?.symbol}
                      {p.perp && (
                        <span className="text-aomi-muted block">
                          {formatUsd(p.perp.collateral_usd)} margin
                        </span>
                      )}
                    </span>
                  </Fact>
                </button>
              ))}
          </DetailBody>
        ))
      )}
    </DetailSheet>
  );
}
