import { serviceLocation, type AomiServiceLocation } from "../service-location";
import type { AgentWalletId } from "../sdk/ids";
/**
 * Agent wallets the user manages: a name plus one hosted key per family,
 * created, renamed, paused, archived and restored from Settings, plus the
 * owner-only withdraw that works even while a wallet is paused or archived.
 *
 * Hand-written wire types for `/v1/account/agent-wallets` until the generated
 * client covers them:
 *   - `GET   /v1/account/agent-wallets`                   -> `AomiAgentWallets`
 *   - `POST  /v1/account/agent-wallets`                   -> `AomiAgentWallet`
 *   - `PATCH /v1/account/agent-wallets/:id`               -> `AomiAgentWallet`
 *   - `GET   /v1/account/agent-wallets/:id/balances`      -> `AomiAgentWalletBalances`
 *   - `POST  /v1/account/agent-wallets/:id/withdraw`      -> `{ ref }`
 *   - `POST  /v1/account/agent-wallets/:id/vault/withdraw/:step`
 *   - `POST  /v1/account/agent-wallets/:id/vault/remove-role/:step`
 * The owner's portal session makes every write. An OAuth client holding
 * `aomi:act` also creates, renames and archives, as the `aomi/wallets` chat
 * tools do; its trades from a wallet it made still wait for the owner on
 * Aomi until the owner sets the connection Instant.
 */
import {
  asRecord,
  numberOrNull,
  responseReader,
  stringValue,
} from "../internal/record";
import type { AomiWalletFamily } from "../types";
import type { AomiActiveWallet } from "./wallets";
import { askModeOf, type AomiAskMode } from "./ask-modes";

/** The agent that created a wallet and stays linked to it. */
export type AomiAgentWalletAgent = {
  id: number;
  name: string;
  label: string;
};

/** One address of an agent wallet; `wallet_id` is the `w_` id of its key. */
export type AomiAgentWalletAddress = {
  family: AomiWalletFamily;
  address: string;
  wallet_id: string;
  /**
   * Where this key's funds live when an on-chain policy holds them (the Swig
   * wallet address of a Solana key with active limits). Deposits go here.
   */
  operating_address?: string;
};

/** A connection with an ask mode set on the wallet. */
export type AomiAgentWalletConnection = {
  key: string;
  label: string;
  ask_mode: AomiAskMode;
};

/** A key acting for an owner elsewhere. It is never a deposit address. */
export type AomiAgentWalletDelegation = AomiServiceLocation & {
  owner: string;
  key_address: string;
  status: "pending" | "restricted" | "active" | "disabled" | "revoked";
  expires_at_ms: number;
  ask_only: boolean;
  account?: string;
  note?: string;
  recovery_url?: string;
};

export type AomiAgentWallet = {
  delegation?: AomiAgentWalletDelegation;
  /** The agent wallet id (a UUID). */
  id: AgentWalletId;
  name: string;
  paused: boolean;
  /** Unix seconds; archived wallets are hidden from chats and connections. */
  archived_at: number | null;
  /** The agent that made it ("made in"); information only. */
  agent: AomiAgentWalletAgent | null;
  /** Unix seconds. */
  last_used_at: number | null;
  /** Unix seconds. */
  created_at: number;
  addresses: AomiAgentWalletAddress[];
  /** Left out when it has none. An archived wallet without a key keeps its. */
  vaults?: AomiAgentWalletVault[];
  connections: AomiAgentWalletConnection[];
};

/**
 * A Swig wallet this agent wallet traded from. `owner` is the user's own
 * wallet: it alone signs to take funds out or to remove the agent's roles.
 */
export type AomiAgentWalletVault = {
  family: "svm";
  address: string;
  owner: string;
};

/**
 * Agent wallets, archived ones included, most recently used first.
 * `pause_all` is the account-wide pause (`PUT /v1/account/pause-all`).
 */
export type AomiAgentWallets = {
  pause_all: boolean;
  /** This client's own `key` in each wallet's `connections`. */
  connection?: string;
  wallets: AomiAgentWallet[];
};

export type AomiAgentWalletCreate = {
  /** Ask the wallet admin to enable Instant for this OAuth connection. */
  askMode?: "instant";
  /**
   * A UUID you pick and keep: a create repeated with it answers the wallet
   * the first one made, so a retry never makes a second. Another account's
   * id is a 409 `agent_wallet_id_taken`.
   */
  id?: string;
  name: string;
  families?: AomiWalletFamily[];
};

/** Omitted fields keep their value. */
export type AomiAgentWalletUpdate = {
  name?: string;
  paused?: boolean;
  archived?: boolean;
  /** Stop local use of this key. Revoking access at the service is separate. */
  disconnect?: true;
};

export type AomiAgentWalletAsset = {
  /** `native`, an ERC-20 address or an SPL mint. */
  token: string;
  symbol: string;
  decimals: number;
  amount: string;
  usd: string | null;
};

export type AomiAgentWalletNetwork = {
  /** An EVM chain id, or the Solana cluster name (`solana`). */
  chain_id: number | string;
  name: string;
  usd_total: string | null;
  assets: AomiAgentWalletAsset[];
  /** This network could not be read; the rest still are. */
  error: boolean;
};

/** Networks with funds first, then the empty ones. */
export type AomiAgentWalletBalances = {
  networks: AomiAgentWalletNetwork[];
  /** What each of its vaults holds; left out when it has none. */
  vaults?: AomiAgentWalletVaultBalance[];
};

export type AomiAgentWalletVaultBalance = AomiAgentWalletVault & {
  /**
   * `ready`: `owner` can sign for it. `absent`: not on chain. `root_mismatch`:
   * another wallet controls it. `unverified`: it could not be read.
   */
  state: "ready" | "absent" | "root_mismatch" | "unverified";
  networks: AomiAgentWalletNetwork[];
  /** The agent's permissions still on chain; `rule` is the policy each holds. */
  roles: { role_id: number; rule: string | null }[];
};

export type AomiAgentWalletWithdraw = {
  family: AomiWalletFamily;
  /** EVM only; a Solana withdraw leaves it out. */
  chain_id?: number;
  to: string;
  /** `amount` is a decimal string, or `max` (native keeps its gas). */
  assets: { token: string; amount: string }[];
};

/** The `w_` id of each of `wallet`'s keys, per family. */
export function agentWalletKeys(wallet: AomiAgentWallet): AomiActiveWallet {
  return Object.fromEntries(
    wallet.addresses.map((key) => [key.family, key.wallet_id]),
  );
}

export const agentWalletPaths = {
  list: "/v1/account/agent-wallets",
  wallet: (id: string) => `/v1/account/agent-wallets/${encodeURIComponent(id)}`,
  balances: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/balances`,
  withdraw: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/withdraw`,
  vault: (
    id: string,
    action: "withdraw" | "remove-role",
    step: "prepare" | "confirm",
  ) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/vault/${action}/${step}`,
} as const;

const { invalid, family, list, text } = responseReader("agent wallet");

export function parseAgentWallets(
  value: unknown,
  includeDelegations = false,
): AomiAgentWallets {
  const record = asRecord(value);
  if (!record) throw invalid("agent wallets must be an object");
  return {
    pause_all: record.pause_all === true,
    ...(typeof record.connection === "string" && {
      connection: record.connection,
    }),
    wallets: list(record.wallets, "wallets").flatMap(
      (wallet) => readWallet(wallet, includeDelegations) ?? [],
    ),
  };
}

function recoveryUrl(value: unknown) {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    // An invalid link must not prevent the owner from disconnecting locally.
  }
}

function parseDelegation(
  value: unknown,
): AomiAgentWalletDelegation | undefined {
  const entry = asRecord(value);
  const location = serviceLocation(entry);
  if (
    !entry ||
    !location ||
    (entry.status !== "pending" &&
      entry.status !== "restricted" &&
      entry.status !== "active" &&
      entry.status !== "disabled" &&
      entry.status !== "revoked") ||
    typeof entry.expires_at_ms !== "number" ||
    !Number.isSafeInteger(entry.expires_at_ms) ||
    typeof entry.owner !== "string" ||
    !entry.owner.trim() ||
    typeof entry.key_address !== "string" ||
    !entry.key_address.trim()
  )
    return;
  const account = stringValue(entry.account);
  const note = stringValue(entry.note);
  const recovery = recoveryUrl(entry.recovery_url);
  return {
    ...location,
    owner: entry.owner,
    key_address: entry.key_address,
    status: entry.status,
    expires_at_ms: entry.expires_at_ms,
    ask_only: entry.ask_only !== false,
    ...(account && { account }),
    ...(note && { note }),
    ...(recovery && { recovery_url: recovery }),
  };
}

export function parseAgentWallet(value: unknown): AomiAgentWallet {
  const wallet = readWallet(value, true);
  if (!wallet) throw invalid("unsupported wallet delegation");
  return wallet;
}

function readWallet(
  value: unknown,
  includeDelegations: boolean,
): AomiAgentWallet | null {
  const record = asRecord(value);
  if (!record) throw invalid("wallet must be an object");
  const agent = asRecord(record.agent);
  const delegation = includeDelegations
    ? parseDelegation(record.delegation)
    : undefined;
  // A key in an unknown state must never become a funded wallet.
  if (record.delegation != null && !delegation) return null;
  const vaults = delegation ? [] : list(record.vaults, "vaults").map(readVault);
  return {
    ...(delegation && { delegation }),
    id: text(record.id, "wallet.id"),
    name: text(record.name, "wallet.name"),
    paused: record.paused === true,
    archived_at: numberOrNull(record.archived_at),
    agent:
      agent && typeof agent.id === "number"
        ? {
            id: agent.id,
            name: text(agent.name, "agent.name"),
            label: stringValue(agent.label) ?? text(agent.name, "agent.name"),
          }
        : null,
    last_used_at: numberOrNull(record.last_used_at),
    created_at: numberOrNull(record.created_at) ?? 0,
    addresses: delegation
      ? []
      : list(record.addresses, "addresses").map((entry) => {
          const address = asRecord(entry);
          const operating = stringValue(address?.operating_address);
          return {
            family: family(address?.family),
            address: text(address?.address, "address.address"),
            wallet_id: text(address?.wallet_id, "address.wallet_id"),
            ...(operating ? { operating_address: operating } : {}),
          };
        }),
    ...(vaults.length && { vaults }),
    connections: list(record.connections, "connections").map((entry) => {
      const connection = asRecord(entry);
      const key = text(connection?.key, "connection.key");
      return {
        key,
        label: stringValue(connection?.label) ?? key,
        ask_mode: askModeOf(connection?.ask_mode),
      };
    }),
  };
}

export function parseAgentWalletBalances(
  value: unknown,
): AomiAgentWalletBalances {
  const record = asRecord(value);
  const vaults = list(record?.vaults, "vaults").map(
    (entry): AomiAgentWalletVaultBalance => {
      const vault = asRecord(entry);
      const { state } = vault ?? {};
      return {
        ...readVault(entry),
        // A state this client does not know is not one to sign for.
        state:
          state === "ready" || state === "absent" || state === "root_mismatch"
            ? state
            : "unverified",
        networks: readNetworks(vault?.networks),
        roles: list(vault?.roles, "vault.roles").map((item) => {
          const role = asRecord(item);
          if (typeof role?.role_id !== "number")
            throw invalid("vault.role must carry a role_id");
          return {
            role_id: role.role_id,
            rule: stringValue(role.rule) ?? null,
          };
        }),
      };
    },
  );
  return {
    networks: readNetworks(record?.networks),
    ...(vaults.length && { vaults }),
  };
}

function readVault(value: unknown): AomiAgentWalletVault {
  const vault = asRecord(value);
  if (vault?.family !== "svm") throw invalid("unsupported vault family");
  return {
    family: "svm",
    address: text(vault.address, "vault.address"),
    owner: text(vault.owner, "vault.owner"),
  };
}

function readNetworks(value: unknown): AomiAgentWalletNetwork[] {
  return list(value, "networks").map((entry) => {
    const network = asRecord(entry);
    const chainId =
      typeof network?.chain_id === "number"
        ? network.chain_id
        : stringValue(network?.chain_id);
    if (!network || chainId === undefined)
      throw invalid("network must carry a chain_id");
    return {
      chain_id: chainId,
      name: stringValue(network.name) ?? String(chainId),
      usd_total: stringValue(network.usd_total) ?? null,
      assets: list(network.assets, "assets").map((item) => {
        const asset = asRecord(item);
        return {
          token: text(asset?.token, "asset.token"),
          symbol: stringValue(asset?.symbol) ?? "",
          decimals: typeof asset?.decimals === "number" ? asset.decimals : 0,
          amount: stringValue(asset?.amount) ?? "0",
          usd: stringValue(asset?.usd) ?? null,
        };
      }),
      error: network.error === true,
    };
  });
}
