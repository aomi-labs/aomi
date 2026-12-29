import {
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
  if (wallet.ask_mode === "instant") return "signs at once";
  return wallet.ask_mode === "ask_client"
    ? "you approve here"
    : "you approve on Aomi";
}

/** `aomi wallets`: the account's wallets, agent wallets first. */
export async function list(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const wallets: AomiAccountWallet[] = await aomi.account.wallets.list();
  if (flags.json) return wallets.forEach((item) => json(item));
  if (!wallets.length) return out("No wallets yet");
  table([
    ["ID", "NAME", "FAMILY", "ADDRESS", "SIGNS"],
    ...wallets.map((wallet) => [
      wallet.id,
      wallet.label,
      wallet.family,
      wallet.address,
      signsWith(wallet),
    ]),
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

const REFUSALS = {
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
    out(`${key.wallet_id}  ${key.family}  ${key.address}`);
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
