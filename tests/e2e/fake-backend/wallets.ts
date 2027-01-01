// An account's agent wallets as the backend serves them: making one, its
// Solana address that comes a little later, the daily limit, the stop on Solana
// wallets, pausing, archiving, balances and the owner's own Send.
import { createHash } from "node:crypto";
import type {
  AomiAgentWallet,
  AomiAgentWalletBalances,
  AomiAgentWalletCreate,
  AomiAgentWalletUpdate,
  AomiAgentWalletWithdraw,
} from "../../../packages/client/src/account/agent-wallets";
import type { AomiWalletFamily } from "../../../packages/client/src/types";

/** What `POST /__wallets` sets up. */
export type FakeWalletsSeed = {
  /** Replaces the account's wallets; what is left out is the first one's. */
  wallets?: Partial<AomiAgentWallet>[];
  /** Families where no wallet is made and nobody should pay in. */
  stopped?: AomiWalletFamily[];
  /** How many wallets the account made today. */
  madeToday?: number;
  /** How long a Solana wallet takes; a big number keeps it unmade. */
  makingMs?: number;
  balances?: AomiAgentWalletBalances;
};

export class FakeWalletsError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const DAILY_LIMIT = 5;
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function addressOf(id: string, family: AomiWalletFamily): string {
  const digest = createHash("sha256").update(`${id}:${family}`).digest("hex");
  if (family === "evm") return `0x${digest.slice(0, 40)}`;
  let text = "";
  for (let rest = BigInt(`0x${digest}`); rest > 0n; rest /= 58n)
    text = BASE58[Number(rest % 58n)] + text;
  return text;
}

/** The wallet every account starts with. */
export const FIRST_WALLET: AomiAgentWallet = {
  id: "6f1c2b8e-0000-4000-8000-000000000900" as AomiAgentWallet["id"],
  name: "Trading",
  paused: false,
  archived_at: null,
  agent: null,
  last_used_at: null,
  created_at: 1_760_000_000,
  addresses: [
    {
      family: "evm",
      address: "0x7a3f5e1d2c4b6a8901234567890abcdef012c41e",
      wallet_id: "w_900",
    },
  ],
  connections: [],
};

export class FakeWallets {
  private wallets: AomiAgentWallet[] = [structuredClone(FIRST_WALLET)];
  private readonly readyAt = new Map<string, number>();
  private stopped: AomiWalletFamily[] = [];
  private madeToday = 0;
  private makingMs = 6_000;
  private keys = 901;
  private held: AomiAgentWalletBalances = { networks: [] };

  seed({ wallets, stopped, madeToday, makingMs, balances }: FakeWalletsSeed) {
    if (wallets)
      this.wallets = wallets.map((wallet) => ({
        ...structuredClone(FIRST_WALLET),
        ...wallet,
      }));
    this.stopped = stopped ?? this.stopped;
    this.madeToday = madeToday ?? this.madeToday;
    this.makingMs = makingMs ?? this.makingMs;
    this.held = balances ?? this.held;
  }

  /** `GET /v1/account/agent-wallets`, without the account's pause all. */
  list() {
    for (const wallet of this.wallets) {
      const ready = this.readyAt.get(wallet.id);
      if (!wallet.pending || ready === undefined || ready > Date.now())
        continue;
      if (this.stopped.includes("svm")) continue;
      wallet.addresses.push(...wallet.pending.map((f) => this.key(wallet, f)));
      delete wallet.pending;
    }
    return {
      deposits_stopped: this.stopped,
      wallets: this.wallets.map((wallet) => ({
        ...wallet,
        addresses: wallet.addresses.map((address) => ({
          ...address,
          deposits_stopped: this.stopped.includes(address.family),
        })),
      })),
    };
  }

  /** `GET /v1/account/wallets`: one entry per address, archived ones left out. */
  entries() {
    return this.list()
      .wallets.filter(({ archived_at }) => archived_at === null)
      .flatMap((wallet) =>
        wallet.addresses.map(({ family, address, wallet_id }) => ({
          id: wallet_id,
          kind: "agent",
          family,
          address,
          label: wallet.name,
          custom_label: null,
          browser_app: null,
          provider: "privy",
          created_at: wallet.created_at,
          agent_wallet_id: wallet.id,
          maker_agent: null,
        })),
      );
  }

  find(id: string): AomiAgentWallet {
    const wallet = this.wallets.find((one) => one.id === id);
    if (!wallet) throw new FakeWalletsError(404, "agent_wallet_not_found");
    return wallet;
  }

  /** A create repeated with its id answers the wallet the first one made. */
  create({ id, name, families = ["evm", "svm"] }: AomiAgentWalletCreate) {
    const made = this.wallets.find((wallet) => wallet.id === id);
    if (made) return made;
    if (!name.trim() || name.trim().length > 60)
      throw new FakeWalletsError(400, "invalid_name");
    if (families.some((family) => this.stopped.includes(family)))
      throw new FakeWalletsError(409, "solana_wallets_stopped");
    if (this.madeToday >= DAILY_LIMIT)
      throw new FakeWalletsError(429, "agent_wallet_limit");
    this.madeToday += 1;
    const wallet: AomiAgentWallet = {
      ...structuredClone(FIRST_WALLET),
      id: (id ?? crypto.randomUUID()) as AomiAgentWallet["id"],
      name: name.trim(),
      created_at: Math.floor(Date.now() / 1000),
      addresses: [],
      ...(families.includes("svm") && { pending: ["svm"] }),
    };
    if (families.includes("evm"))
      wallet.addresses.push(this.key(wallet, "evm"));
    this.readyAt.set(wallet.id, Date.now() + this.makingMs);
    this.wallets.push(wallet);
    return wallet;
  }

  update(id: string, { name, paused, archived }: AomiAgentWalletUpdate) {
    const wallet = this.find(id);
    if (name !== undefined) wallet.name = name.trim();
    if (paused !== undefined) wallet.paused = paused;
    if (archived !== undefined)
      wallet.archived_at = archived ? Math.floor(Date.now() / 1000) : null;
    return wallet;
  }

  balances(id: string, family: AomiWalletFamily): AomiAgentWalletBalances {
    const { networks } = this.held;
    this.at(id, family);
    return {
      networks: networks.filter(
        ({ chain_id }) => (typeof chain_id === "number") === (family === "evm"),
      ),
    };
  }

  /** The commit the owner's Send waits on. No rule is asked. */
  withdraw(id: string, input: AomiAgentWalletWithdraw, ref: string) {
    const wallet = this.find(id);
    const { address } = this.at(id, input.family);
    const now = Math.floor(Date.now() / 1000);
    return {
      version: 2,
      commit_id: ref,
      thread_id: "owner-send",
      stage_id: "direct:send:0",
      chain_family: input.family,
      chain_ref: String(input.chain_id ?? "mainnet-beta"),
      signer: address,
      broadcaster: "hosted",
      state: "awaiting_approval",
      signing_mode: "auto",
      transaction_id: null,
      failure_code: null,
      batch: null,
      ...(input.family === "evm" && {
        max_network_fee: { amount: "0", payer: "sponsor" },
      }),
      wallet_attempt: null,
      action: null,
      approval: { state: "pending", client: "portal", expires_at: now + 3600 },
      review: {
        version: 2,
        revision: 1,
        digest: "send",
        request: {
          type: "execute_evm",
          transactions: input.assets.map(({ token, amount }) => ({
            chain_id: input.chain_id ?? 0,
            from: address,
            to: input.to,
            data: "0x",
            label: `Send ${amount} ${token}`,
            kind: "transfer",
          })),
          simulation: {
            status: "passed",
            balanceChanges: [],
            approvals: [],
            warnings: [],
            fees: [],
            guards: [],
            gas: null,
            logs: [],
          },
        },
        legs: [],
      },
      origin: "portal",
      origin_agent_id: null,
      initiator: "portal",
      notify: "portal",
      created_at: now,
      wallet_name: wallet.name,
    };
  }

  private at(id: string, family: AomiWalletFamily) {
    const found = this.find(id).addresses.find((one) => one.family === family);
    if (!found) throw new FakeWalletsError(404, "agent_wallet_family_missing");
    return found;
  }

  private key({ id }: AomiAgentWallet, family: AomiWalletFamily) {
    return {
      family,
      address: addressOf(id, family),
      wallet_id: `w_${this.keys++}`,
    };
  }
}
