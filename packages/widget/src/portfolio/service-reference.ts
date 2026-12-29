import type { DisplayChip } from "@aomi-labs/client";
import { addressKey } from "@aomi-labs/client/trace";
import {
  serviceGroup,
  type PortfolioView,
  type ServiceAccountRow,
} from "./model";

export type ServiceReference =
  | Extract<DisplayChip, { kind: "asset" }>
  | Omit<Extract<DisplayChip, { kind: "account" }>, "icon">;

export function accountReference({
  location,
  account,
  address,
}: Pick<
  ServiceAccountRow,
  "location" | "account" | "address"
>): ServiceReference {
  return {
    kind: "account",
    package: location.package,
    network: location.network,
    owner: address,
    account: account.id,
    label: location.name,
  };
}

type AccountTarget = {
  package: string;
  network: string;
  owner?: string;
  account?: string;
};

function matches(
  target: AccountTarget,
  owner: string,
  location: Pick<AccountTarget, "package" | "network"> | null | undefined,
  account?: string | null,
) {
  return (
    location?.package === target.package &&
    location.network === target.network &&
    (!target.owner || addressKey(owner) === addressKey(target.owner)) &&
    (!target.account || target.account === account)
  );
}

export function accountPositions(
  target: AccountTarget,
  rows: PortfolioView["positions"],
) {
  return rows.filter(({ address, position }) =>
    matches(target, address, position.location, position.account),
  );
}

type Holdings = Pick<PortfolioView, "positions" | "tokens">;

/** A trace can refer to an old, closed position. Never substitute another
 * account, a similarly named token or a holding for a derivative. */
export function resolveHolding(
  target: ServiceReference,
  portfolio: Holdings,
  accounts: ServiceAccountRow[],
) {
  const places = accounts.filter(({ address, location, account }) =>
    matches(target, address, location, account.id),
  );
  const derivative =
    target.kind === "asset" &&
    (!!target.position || target.usage === "position");
  const owned = accountPositions(target, portfolio.positions);
  const positions =
    target.kind === "account"
      ? owned
      : owned.filter(({ position }) => {
          if (target.position) return position.key === target.position;
          if (target.usage === "balance" || target.usage === "margin")
            return false;
          return (
            !!target.asset &&
            position.legs.some(
              (leg) =>
                leg.asset === target.asset &&
                !!leg.icon &&
                leg.symbol === target.symbol,
            )
          );
        });
  const position =
    derivative && positions.length === 1 ? positions[0] : undefined;
  const tokens = derivative
    ? []
    : portfolio.tokens.filter((group) =>
        group.serviceRows.some(
          ({ location, address, account }) =>
            matches(target, address, location, account.id) &&
            (target.kind === "account" ||
              (!!target.asset &&
                group.group === serviceGroup(location, target.asset, "") &&
                group.symbol === target.symbol)),
        ),
      );
  const token =
    target.kind === "asset" && tokens.length === 1 ? tokens[0] : undefined;
  return { places, positions, tokens, position, token };
}
