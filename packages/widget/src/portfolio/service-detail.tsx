"use client";

import { useState } from "react";
import {
  accountReference,
  resolveHolding,
  type ServiceReference,
} from "./service-reference";
import { addressKey, formatUsd, packageName } from "@aomi-labs/client/trace";
import { AomiButton } from "@/ui/aomi/button";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { Fact } from "@/ui/aomi/fact";
import { DetailSheet, DetailBody } from "./detail-sheet";
import { MarketSheet } from "./position-sheet";
import { TokenSheet } from "./token-sheet";
import { WalletLabel } from "./parts";
import type { PortfolioContextValue } from "./portfolio-context";
import {
  detailAmount,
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
  const openAccount = (row: Parameters<typeof accountReference>[0]) => {
    setSelected(undefined);
    portfolio.inspectService?.(accountReference(row));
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
        onAccount={openAccount}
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
  const asset = target.kind === "asset" ? target : undefined;
  const place =
    target.owner && match.places.length === 1 ? match.places[0] : undefined;
  return (
    <DetailSheet
      kind="account"
      wallet={false}
      mark={
        <ServiceMark
          location={location}
          icon={asset?.icon}
          symbol={asset?.symbol}
          className="size-7"
        />
      }
      title={asset?.symbol ?? serviceName(location)}
      description={asset ? serviceName(location) : "Account"}
      onClose={onClose}
    >
      {unavailable ? (
        <div className="type-meta text-aomi-muted flex flex-col items-start gap-3 py-4">
          {loading
            ? "Reading portfolio…"
            : portfolio.status === "failed"
              ? "Portfolio unavailable"
              : asset?.usage === "position" || asset?.position
                ? "This position isn’t in your current portfolio."
                : "This holding isn’t in your current portfolio."}
          {place &&
            portfolio.inspectService &&
            !loading &&
            portfolio.status !== "failed" && (
              <AomiButton size="sm" onClick={() => openAccount(place)}>
                View account
              </AomiButton>
            )}
        </div>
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
                        : detailAmount(row.token.amount)}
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
                        detailAmount(p.legs[0].amount)}{" "}
                      {p.legs[0]?.symbol}
                      {p.perp?.collateral_usd != null && (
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
