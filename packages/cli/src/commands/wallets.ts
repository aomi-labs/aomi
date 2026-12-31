import {
  serviceName,
  shortAddress,
  type Aomi,
  type AomiAccountWallet,
  type AomiAgentWallet,
  type AomiWalletFamily,
} from "@aomi-labs/client";
import { privateKeyToAccount } from "viem/accounts";
import {
  CliError,
  confirm,
  connect,
  explained,
  json,
  out,
  table,
  usage,
  type ConnectFlags,
} from "../context";
import { loadState, updateState } from "../state";
import { plain } from "../trace";

type Flags = ConnectFlags & { json?: boolean };
const solana = async () =>
  (await import("@aomi-labs/client/solana")).solanaSigner;

/** How a wallet signs what the agent prepares, in a few words. */
export function signsWith(wallet: AomiAccountWallet): string {
  if (wallet.kind !== "agent") {
    // A wallet that signed in by message has only its protocol's name.
    if (!wallet.browser_app && /^siw[es]$/.test(wallet.provider ?? ""))
      return "you sign in your wallet";
    const app = wallet.browser_app ?? wallet.provider ?? wallet.label;
    return `you sign in ${app.charAt(0).toUpperCase()}${app.slice(1)}`;
  }
  return MODES[wallet.ask_mode ?? "ask_aomi"];
}

const MODES = {
  instant: "signs at once",
  ask_client: "you approve here",
  ask_aomi: "you approve on Aomi",
};

/** A key that trades for an owner's account on an exchange. */
function tradingKey(
  wallet: AomiAgentWallet,
  own: { connection?: string; pause_all?: boolean },
): string[] {
  const { delegation: key, connections, paused, id } = wallet;
  if (!key) return [];
  const mode = connections.find(
    (entry) => entry.key === own.connection,
  )?.ask_mode;
  const until = new Date(key.expires_at_ms).toISOString().slice(0, 10);
  return [
    id,
    serviceName(key),
    "trading key",
    key.owner,
    paused || own.pause_all
      ? "paused"
      : key.status === "active" && key.expires_at_ms <= Date.now()
        ? "expired"
        : key.status === "active"
          ? `${MODES[mode ?? "ask_aomi"]} until ${until}`
          : key.status,
  ];
}

/** `aomi wallets`: the account's wallets, agent wallets first, then trading keys. */
export async function list(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const [wallets, agent] = await Promise.all([
    aomi.account.wallets.list(),
    aomi.auth.mode === "guest"
      ? { pause_all: false, wallets: [], deposits_stopped: [] as AomiWalletFamily[] }
      : aomi.account.wallets.agentWallets({ includeDelegations: true }),
  ]);
  const keys = agent.wallets.filter((wallet) => wallet.delegation);
  const making = agent.wallets.filter(
    (wallet) => wallet.archived_at === null && wallet.pending,
  );
  const stopped = new Set(
    agent.wallets
      .flatMap(({ addresses }) => addresses)
      .filter((address) => address.deposits_stopped)
      .map(({ wallet_id }) => wallet_id),
  );
  if (flags.json)
    return [...wallets, ...making, ...keys].forEach((item) => json(item));
  if (!wallets.length && !making.length && !keys.length)
    return out("No wallets yet");
  table([
    ["ID", "NAME", "FAMILY", "ADDRESS", "SIGNS"],
    ...wallets.map((wallet) => [
      wallet.id,
      wallet.label,
      wallet.family,
      stopped.has(wallet.id)
        ? `${wallet.address} (${DEPOSITS_STOPPED})`
        : wallet.address,
      signsWith(wallet),
    ]),
    ...making.flatMap((wallet) =>
      wallet.pending!.map((family) => [
        wallet.id,
        wallet.name,
        family,
        agent.deposits_stopped.includes(family) ? "stopped" : "being made",
        "",
      ]),
    ),
    ...keys.map((wallet) => tradingKey(wallet, agent)),
  ]).forEach((line) => out(line));
}

export async function balance(flags: Flags, id: string): Promise<void> {
  const aomi = await connect(flags);
  const { networks } = await aomi.account.wallets.balance(id);
  if (flags.json) return networks.forEach((item) => json(item));
  for (const network of networks) {
    if (network.error) {
      out(`${network.name}  unavailable`);
      continue;
    }
    for (const asset of network.assets)
      out(
        `${network.name}  ${asset.amount} ${asset.symbol}${asset.usd ? `  $${asset.usd}` : ""}`,
      );
  }
}

const DEPOSITS_STOPPED = "deposits stopped, don't send here";

const REFUSALS = {
  agent_wallet_limit: "You can make 5 agent wallets a day; try again tomorrow",
  solana_wallets_stopped:
    "New Solana wallets are stopped for now; use --family evm",
  invalid_name: "A wallet's name has 1 to 60 characters",
  agent_wallet_unavailable: "Aomi can't make agent wallets right now",
  agent_wallet_provider_error: "The key provider didn't answer; try again",
  agent_wallet_busy:
    "A trade from this wallet is still open; settle or reject it first: aomi tx",
  delegation_wallet_scope:
    "This wallet acts for another service; manage it in Settings on Aomi",
};

function printAgentWallet(flags: Flags, verb: string, wallet: AomiAgentWallet) {
  if (flags.json) return json(wallet);
  out(`${verb} ${wallet.name}`);
  for (const key of wallet.addresses)
    out(
      `${key.wallet_id}  ${key.family}  ${key.address}${key.deposits_stopped ? ` (${DEPOSITS_STOPPED})` : ""}`,
    );
  for (const family of wallet.pending ?? [])
    out(`${family}  being made; see aomi wallets`);
}

/** The agent wallet behind one of its `w_` ids, with every key it has. */
async function agentWallet(aomi: Aomi, id: string): Promise<AomiAgentWallet> {
  const { wallets } = await explained(
    aomi.account.wallets.agentWallets(),
    REFUSALS,
  );
  const found = wallets.find(
    (wallet) =>
      wallet.id === id || wallet.addresses.some((key) => key.wallet_id === id),
  );
  if (!found) throw new CliError(`No agent wallet ${id}; see aomi wallets`);
  return found;
}

export async function create(
  flags: Flags & { family?: AomiWalletFamily },
  name: string,
): Promise<void> {
  const aomi = await connect(flags);
  const made = await explained(
    aomi.account.wallets.createAgentWallet({
      name,
      families: flags.family && [flags.family],
    }),
    REFUSALS,
  );
  printAgentWallet(flags, "Created", made);
}

export async function rename(
  flags: Flags,
  id: string,
  name: string,
): Promise<void> {
  const aomi = await connect(flags);
  const wallet = await agentWallet(aomi, id);
  const renamed = await explained(
    aomi.account.wallets.updateAgentWallet(wallet.id, { name }),
    REFUSALS,
  );
  printAgentWallet(flags, "Renamed to", renamed);
}

/** Hide an agent wallet from chats. Only the Portal can bring it back. */
export async function archive(
  flags: Flags & { yes?: boolean },
  id: string,
): Promise<void> {
  const aomi = await connect(flags);
  const wallet = await agentWallet(aomi, id);
  const keys = wallet.addresses.map((key) => shortAddress(key.address));
  const question = `Archive ${wallet.name} (${keys.join(", ")})? Its funds stay in it, and only Settings on Aomi can restore it.`;
  if (!flags.yes && !(await confirm(plain(question))))
    throw new CliError("Not archived");
  const archived = await explained(
    aomi.account.wallets.updateAgentWallet(wallet.id, { archived: true }),
    REFUSALS,
  );
  printAgentWallet(flags, "Archived", archived);
}

/** Make `id` the wallet the current thread trades with. */
export async function use(flags: Flags, id: string): Promise<void> {
  const aomi = await connect(flags);
  const thread = loadState().thread ?? crypto.randomUUID();
  const result = await aomi.account.wallets.use(id, { thread });
  updateState({ thread });
  if (flags.json) return json(result);
  out(`Using ${id} in thread ${thread}`);
}

/** This machine's own keys, which sign what the agent prepares. */
export async function signer(flags: Flags): Promise<void> {
  const state = loadState();
  const evm = state.evmKey
    ? privateKeyToAccount(state.evmKey as `0x${string}`).address
    : undefined;
  const svm = state.svmKey ? (await solana())(state.svmKey).address : undefined;
  if (flags.json) return json({ evm, svm, cluster: state.cluster });
  if (!evm && !svm)
    return out("No local signer; aomi wallets signer set <key>");
  if (evm) out(`EVM     ${evm}`);
  if (svm) out(`Solana  ${svm} (${state.cluster ?? "solana:mainnet"})`);
}

export async function setSigner(
  flags: Flags & { solana?: string },
  evm?: string,
): Promise<void> {
  if (!evm && !flags.solana) throw usage("Pass an EVM key, or --solana <key>");
  if (evm && !/^0x[0-9a-fA-F]{64}$/.test(evm))
    throw usage("The EVM key must be 0x-prefixed 32-byte hex");
  if (flags.solana) (await solana())(flags.solana);
  updateState({
    ...(evm ? { evmKey: evm } : {}),
    ...(flags.solana ? { svmKey: flags.solana } : {}),
    ...(flags.cluster ? { cluster: flags.cluster } : {}),
  });
  await signer(flags);
}

export async function clearSigner(): Promise<void> {
  updateState({ evmKey: undefined, svmKey: undefined, cluster: undefined });
  out("Local signer removed");
}
