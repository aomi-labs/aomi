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
 *   - `GET   /v1/account/agent-wallets/:id/trading-exposure` -> `AomiTradingExposure`
 *   - `POST  /v1/account/agent-wallets/:id/withdraw`      -> `{ ref }`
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

/** A scoped trading key belongs to a funded owner. Its own address can
 * never be selected as an account or used to receive funds. */
export type AomiTradingWallet = {
  package: "aomi/hyperliquid" | "aomi/lighter";
  owner: string;
  key_address: string | null;
  network: "mainnet" | "testnet";
  status: "pending" | "restricted" | "active" | "disabled" | "revoked";
  expires_at_ms: number;
  account: number | null;
  slot: number | null;
  markets: number[];
  ask_only: boolean;
};

/** Public venue state for the owner's account, including manual trades. */
export type AomiTradingExposure = {
  open_orders: number;
  pending_orders: number;
  positions: { market: string; side: "long" | "short"; size: string }[];
  allowed_markets: string[];
};

export type AomiAgentWallet = {
  trading?: AomiTradingWallet;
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
  connections: AomiAgentWalletConnection[];
};

/**
 * Agent wallets, archived ones included, most recently used first.
 * `pause_all` is the account-wide pause (`PUT /v1/account/pause-all`).
 */
export type AomiAgentWallets = {
  pause_all: boolean;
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
  /** Disable local trading immediately. Venue revocation is separate. */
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
export type AomiAgentWalletBalances = { networks: AomiAgentWalletNetwork[] };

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
  exposure: (id: string) => agentWalletPaths.wallet(id) + "/trading-exposure",
  withdraw: (id: string) =>
    `/v1/account/agent-wallets/${encodeURIComponent(id)}/withdraw`,
} as const;

const { invalid, family, list, text } = responseReader("agent wallet");

export function parseAgentWallets(
  value: unknown,
  includeTrading = false,
): AomiAgentWallets {
  const record = asRecord(value);
  if (!record) throw invalid("agent wallets must be an object");
  return {
    pause_all: record.pause_all === true,
    wallets: list(record.wallets, "wallets").flatMap(
      (wallet) => readWallet(wallet, includeTrading) ?? [],
    ),
  };
}

export function parseTradingExposure(value: unknown): AomiTradingExposure {
  const b = asRecord(value);
  // An incomplete snapshot must not turn into a reassuring zero.
  if (!b || !Array.isArray(b.positions) || !Array.isArray(b.allowed_markets))
    throw invalid("missing trading exposure");
  const count = (n: unknown) => {
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)
      throw invalid("invalid order count");
    return n;
  };
  return {
    open_orders: count(b.open_orders),
    pending_orders: count(b.pending_orders),
    allowed_markets: b.allowed_markets.map((m) => text(m, "market")),
    positions: b.positions.map((row) => {
      const p = asRecord(row);
      if (!p || (p.side !== "long" && p.side !== "short"))
        throw invalid("invalid position side");
      return {
        market: text(p.market, "market"),
        side: p.side,
        size: text(p.size, "size"),
      };
    }),
  };
}

function parseTrading(value: unknown): AomiTradingWallet | null {
  const b = asRecord(value);
  if (
    !b ||
    (b.package !== "aomi/hyperliquid" && b.package !== "aomi/lighter") ||
    (b.network !== "testnet" && b.network !== "mainnet") ||
    (b.status !== "pending" &&
      b.status !== "restricted" &&
      b.status !== "active" &&
      b.status !== "disabled" &&
      b.status !== "revoked")
  )
    return null;
  if (
    typeof b.expires_at_ms !== "number" ||
    !Number.isSafeInteger(b.expires_at_ms) ||
    typeof b.owner !== "string" ||
    !/^0x[0-9a-f]{40}$/i.test(b.owner)
  ) {
    throw invalid("invalid trading wallet");
  }
  return {
    package: b.package,
    owner: b.owner,
    key_address: stringValue(b.key_address) ?? null,
    network: b.network,
    status: b.status,
    expires_at_ms: b.expires_at_ms,
    account: numberOrNull(b.account),
    slot: numberOrNull(b.slot),
    markets: list(b.markets, "markets").map((id) => {
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0)
        throw invalid("invalid trading market");
      return id;
    }),
    ask_only: b.ask_only !== false,
  };
}

export function parseAgentWallet(value: unknown): AomiAgentWallet {
  const wallet = readWallet(value, true);
  if (!wallet) throw invalid("unsupported trading wallet");
  return wallet;
}

function readWallet(
  value: unknown,
  includeTrading: boolean,
): AomiAgentWallet | null {
  const record = asRecord(value);
  if (!record) throw invalid("wallet must be an object");
  const agent = asRecord(record.agent);
  // A newer package or state must never fall back to a general wallet.
  const trading =
    includeTrading && record.trading != null
      ? parseTrading(record.trading)
      : null;
  if (record.trading != null && !trading) return null;
  return {
    ...(trading && { trading }),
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
    addresses: trading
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
  return {
    networks: list(asRecord(value)?.networks, "networks").map((entry) => {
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
    }),
  };
}
