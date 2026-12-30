import {
  serviceName,
  type AomiAccountWallet,
  type AomiAgentWallet,
} from "@aomi-labs/client";
import { privateKeyToAccount } from "viem/accounts";
import {
  connect,
  json,
  out,
  table,
  usage,
  type ConnectFlags,
} from "../context";
import { loadState, updateState } from "../state";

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
      ? { pause_all: false, wallets: [] }
      : aomi.account.wallets.agentWallets({ includeDelegations: true }),
  ]);
  const keys = agent.wallets.filter((wallet) => wallet.delegation);
  if (flags.json) return [...wallets, ...keys].forEach((item) => json(item));
  if (!wallets.length && !keys.length) return out("No wallets yet");
  table([
    ["ID", "NAME", "FAMILY", "ADDRESS", "SIGNS"],
    ...wallets.map((wallet) => [
      wallet.id,
      wallet.label,
      wallet.family,
      wallet.address,
      signsWith(wallet),
    ]),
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
