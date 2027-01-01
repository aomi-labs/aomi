import type { DisplayQuery } from "@aomi-labs/react";
import type {
  AomiAlerts,
  AomiAccountConnections,
  AomiAccountWallet,
  AomiAgentWallets,
  AomiRuleCatalog,
  AccountTransport,
} from "@aomi-labs/client";

/**
 * The agent wallets the user manages, archived ones included, and pause-all.
 * Kept under the `account-wallets` resource with every wallet list.
 */
export const agentWalletsQuery = (
  aomi: {
    account: AccountTransport;
  },
  includeDelegations = false,
): DisplayQuery<AomiAgentWallets> => ({
  resource: "account-wallets",
  parameters: [includeDelegations ? "manage" : "agent"],
  fetcher: (signal) =>
    aomi.account.wallets.agentWallets({ signal, includeDelegations }),
});

/** Every wallet the account has, one entry per address. */
export const accountWalletsQuery = (aomi: {
  account: AccountTransport;
}): DisplayQuery<AomiAccountWallet[]> => ({
  resource: "account-wallets",
  parameters: ["all"],
  fetcher: (signal) => aomi.account.wallets.listWallets({ signal }),
});

/** The portal, OAuth clients and Telegram bots that use the account. */
export const connectionsQuery = (aomi: {
  account: AccountTransport;
}): DisplayQuery<AomiAccountConnections> => ({
  resource: "connections",
  fetcher: (signal) => aomi.account.connections.list({ signal }),
});

/** The apps and tokens a wallet rule can name. */
export const ruleCatalogQuery = (aomi: {
  account: Pick<AccountTransport, "rules">;
}): DisplayQuery<AomiRuleCatalog> => ({
  resource: "rule-catalog",
  fetcher: (signal) => aomi.account.rules.catalog({ signal }),
});

/** Where the account's workflow alerts go. */
export const alertsQuery = (aomi: {
  account: AccountTransport;
}): DisplayQuery<AomiAlerts> => ({
  resource: "connections",
  parameters: ["alerts"],
  fetcher: (signal) => aomi.account.alerts.get({ signal }),
});
