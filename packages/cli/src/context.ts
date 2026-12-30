import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { createInterface } from "node:readline/promises";
import {
  Aomi,
  AomiError,
  AomiPolicySentError,
  PACKAGE_EVM_CHAINS,
  wildcardFamily,
  CLIENT_TYPE_TS_CLI,
  createGuestSessionProvider,
  isMessageCommit,
  normalizeSolanaCluster,
  oauth,
  UserState,
  wallet,
  type AgentCard,
  type AomiAuthStrategy,
  type AomiWalletStrategy,
  type AomiPolicySigner,
  type AgentTarget,
  type CommitRefView,
  isAomiError,
  type SvmCluster,
} from "@aomi-labs/client";
import { viemSigner } from "@aomi-labs/client/viem";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  type Chain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import bs58 from "bs58";
import * as chains from "viem/chains";
import { grants, loadState, updateState, type CliState } from "./state";
import { plain, plainText } from "./trace";

export const DEFAULT_BASE_URL = "https://aomi.chat";

/** Exit codes: 0 ok, 1 error, 2 usage, 3 needs approval or sign-in, 4 pending. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

/** One typed line; `otherwise` is the usage error without a terminal. */
async function ask(text: string, otherwise: string): Promise<string> {
  if (!process.stdin.isTTY) throw usage(otherwise);
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(text)).trim();
  } finally {
    rl.close();
  }
}

export const confirm = async (question: string): Promise<boolean> =>
  /^y(es)?$/i.test(
    await ask(`${question} [y/N] `, "Pass --yes outside a terminal"),
  );

export const usage = (message: string) => new CliError(message, 2);

/** What every command that talks to Aomi accepts. */
export type ConnectFlags = {
  backendUrl?: string;
  apiKey?: string;
  codeMode?: boolean;
  privateKey?: string;
  solanaPrivateKey?: string;
  cluster?: SvmCluster;
  rpcUrl?: string;
  chain?: number | "solana";
  /** The most one x402 payment may take, in atomic USDC. */
  maxPay?: string;
};

export const baseUrlOf = (flags: ConnectFlags, state = loadState()) =>
  (
    flags.backendUrl ??
    process.env.AOMI_BACKEND_URL ??
    state.baseUrl ??
    DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

/** Everything the CLI asks for at sign-in, so one approval covers it. */
const SCOPES = [
  "aomi:read",
  "aomi:act",
  "aomi:execute",
  "payments:submit",
  "account:packages:read",
  "account:packages:write",
  "account:credentials:read",
  "account:credentials:write",
  "account:transaction-safety:read",
  "account:transaction-safety:write",
  "account:credits:read",
  "account:credits:fund",
  "account:usage:read",
  "offline_access",
];

/** The saved device sign-in for this backend and its REST resource. */
async function heldGrant(baseUrl: string) {
  const issuer = `${baseUrl}/api/auth`;
  const resource = `${new URL(baseUrl).origin}/v1`;
  return (await grants.load()).find(
    (grant) => grant.issuer === issuer && grant.resource === resource,
  );
}

/** Where a sign-in shows its code: stderr, or a screen that draws it. */
export type ShowCode = (code: { url: string; code: string }) => void;

const codeOnStderr: ShowCode = ({ url, code }) => {
  process.stderr.write(`Open ${url}\nCode ${code}\n`);
};

/** The device sign-in, against the grants file. */
export async function deviceAuth(
  baseUrl: string,
  onCode: ShowCode = codeOnStderr,
): Promise<AomiAuthStrategy> {
  return oauth({
    clientName: `Aomi CLI · ${hostname()}`,
    scopes: SCOPES,
    store: grants,
    onCode,
    openBrowser: openUrl,
  });
}

async function signedIn(baseUrl: string): Promise<boolean> {
  return (await heldGrant(baseUrl)) !== undefined;
}

/** `--cluster`: any spelling of a Solana cluster. */
export function parseCluster(value: string): SvmCluster {
  const cluster = normalizeSolanaCluster(value);
  if (!cluster)
    throw usage(`Unknown cluster ${value}; use mainnet, devnet or testnet`);
  return cluster;
}

const clusterOf = (flags: { cluster?: SvmCluster }, state: CliState) =>
  flags.cluster ?? state.cluster ?? "solana:mainnet";

/**
 * A secret sent as a header, trimmed: one line of visible ASCII with no
 * spaces, else a refusal that names `what` and never the value (`fetch`
 * copies an invalid header value into its error).
 */
export function headerSecret(
  value: string | undefined,
  what: string,
): string | undefined {
  const secret = value?.trim();
  if (!secret) return undefined;
  if (!/^[\x21-\x7e]+$/.test(secret))
    throw usage(`${what} is malformed: it must be one line with no spaces`);
  return secret;
}

/** `--api-key` (or AOMI_API_KEY): a private agent's key, sent as a header. */
const agentKeyOf = (flags: ConnectFlags) =>
  headerSecret(flags.apiKey ?? process.env.AOMI_API_KEY, "The agent key");

/** `--private-key` (or AOMI_PRIVATE_KEY): signs in headlessly and signs. */
export function privateKeyOf(flags: ConnectFlags): `0x${string}` | undefined {
  const key = (flags.privateKey ?? process.env.AOMI_PRIVATE_KEY)?.trim();
  if (!key) return undefined;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key))
    throw usage("--private-key must be a 0x-prefixed 32-byte hex key");
  return key as `0x${string}`;
}

/** `--solana-private-key` (or AOMI_SOLANA_PRIVATE_KEY): the same, by SIWS. */
const solanaKeyOf = (flags: ConnectFlags) =>
  (flags.solanaPrivateKey ?? process.env.AOMI_SOLANA_PRIVATE_KEY)?.trim() ||
  undefined;

/**
 * The EVM key `connect` gave each client. A policy transaction is sent with
 * it, never with a key read again later: the saved one can change while the
 * owner is asked, and what was checked and shown is this one.
 */
const EVM_KEYS = new WeakMap<Aomi, Hex>();

/**
 * One `Aomi` for the command: signed in with `--private-key` (SIWE) or
 * `--solana-private-key` (SIWS), else with the device grant from
 * `aomi login`, else as a guest. The signer is the keys from the flags or
 * `aomi wallets signer set`.
 */
export async function connect(
  flags: ConnectFlags = {},
  onCode?: ShowCode,
): Promise<Aomi> {
  const state = loadState();
  const baseUrl = baseUrlOf(flags, state);
  const key = privateKeyOf(flags);
  const solanaKey = solanaKeyOf(flags);
  if (flags.chain === "solana" && key)
    throw usage(
      "--chain solana cannot be used with an EVM sign-in key; use --solana-private-key",
    );
  const evmKey =
    flags.chain === "solana"
      ? undefined
      : (key ?? (state.evmKey as `0x${string}` | undefined));
  const chainId = typeof flags.chain === "number" ? flags.chain : state.chain;
  const svmKey = solanaKey ?? state.svmKey;
  const cluster = clusterOf(flags, state);
  const rpc: Sending["rpc"] = new Map();
  const rpcOn = (chain: string) => {
    if (!rpc.has(chain)) throw new CliError(`No RPC checked for ${chain}`);
    return rpc.get(chain);
  };
  // Each signs for any chain and sends on that chain's own RPC.
  const evmClient = (id: number, rpcUrl?: string) =>
    createWalletClient({
      account: privateKeyToAccount(evmKey!),
      chain: chainOf(id),
      transport: http(rpcUrl),
    });
  // Loaded only when used: @solana/web3.js is heavy and warns on import.
  const solana = svmKey ? await import("@aomi-labs/client/solana") : undefined;
  const svmOn = (id: SvmCluster, rpcUrl?: string) =>
    solana!.solanaSigner(svmKey!, {
      cluster: id,
      rpcUrls: rpcUrl === undefined ? undefined : { [id]: rpcUrl },
    });
  const signer = {
    evm: evmKey
      ? {
          ...viemSigner(evmClient(chainId ?? 1)),
          broadcastTransaction: async (signed: string, id: number) => {
            const client = evmClient(id, rpcOn(`eip155:${id}`));
            // Read before the bytes go out: a failed read sent nothing.
            const on = await unsent(() => client.getChainId());
            if (on !== id)
              throw new CliError(
                `Not sent: the RPC sends on chain ${on}, the commit is on ${id}`,
              );
            const serializedTransaction = signed as Hex;
            return sent(
              () => client.sendRawTransaction({ serializedTransaction }),
              keccak256(serializedTransaction),
            );
          },
        }
      : undefined,
    svm: svmKey
      ? {
          ...svmOn(cluster),
          broadcastTransaction: async (signed: string, name: string) => {
            const chain = parseCluster(name);
            const url = rpcOn(chain);
            const { signature, blockhash } = await unsent(() =>
              solanaSigned(signed),
            );
            if (url !== undefined)
              await unsent(() => knowsBlock(url, blockhash, chain));
            return sent(
              () => svmOn(chain, url).broadcastTransaction!(signed, name),
              signature,
            );
          },
        }
      : undefined,
  };
  const open = (
    as:
      | { auth: AomiAuthStrategy | AomiWalletStrategy }
      | { guest: ReturnType<typeof persistedGuest> },
  ) => {
    const aomi = new Aomi({
      baseUrl,
      apiKey: agentKeyOf(flags),
      ...(signer.evm || signer.svm
        ? // At most 1 USDC per payment unless --max-pay says otherwise.
          { signer, paymentTerms: { amount: flags.maxPay ?? "1000000" } }
        : {}),
      ...as,
    });
    sending.set(aomi, { baseUrl, rpc });
    if (evmKey) EVM_KEYS.set(aomi, evmKey);
    return aomi;
  };
  if ((flags.codeMode || (!key && !solanaKey)) && (await signedIn(baseUrl)))
    return open({ auth: await deviceAuth(baseUrl, onCode) });
  if (key)
    return open({
      auth: wallet(privateKeyToAccount(key), {
        chainId,
      }),
    });
  if (solanaKey && signer.svm) return open({ auth: wallet(signer.svm) });
  return open({ guest: persistedGuest(baseUrl, state) });
}

/** Where the owner deploys a policy without this machine's key. */
const POLICY_PAGE = "Settings › Policies on Aomi";

/**
 * The local keys as the wallet that puts a policy on chain: the EVM key signs
 * typed data and sends a transaction itself, the Solana key signs and
 * broadcasts. A family with no key has no method.
 */
export function policySigner(
  aomi: Aomi,
  flags: ConnectFlags,
): AomiPolicySigner {
  const { evm, svm } = aomi.wallet ?? {};
  const key = EVM_KEYS.get(aomi);
  const { signTypedData } = evm ?? {};
  const { signTransaction, broadcastTransaction } = svm ?? {};
  return {
    evmAddress: evm?.address,
    solanaAddress: svm?.address,
    ...(signTypedData
      ? {
          signTypedData: async ({ typedData, chainId }) => {
            const signed = await signTypedData({ typedData, chainId });
            return typeof signed === "string" ? signed : signed.signature;
          },
        }
      : {}),
    ...(key
      ? {
          sendEvmTransaction: async ({ chainId, to, data, value }) => {
            // A local key sends a policy only to production, on a checked
            // RPC, and its errors never name that RPC: the same rules as a
            // commit.
            const url = await rpcChecked(
              aomi,
              flags,
              `eip155:${chainId}`,
              POLICY_PAGE,
            );
            const on = { chain: chainOf(chainId), transport: http(url) };
            const client = createWalletClient({
              account: privateKeyToAccount(key),
              ...on,
            });
            // Nothing leaves this machine until the signed bytes go out.
            const serializedTransaction = await unsent(async () =>
              client.signTransaction(
                await client.prepareTransactionRequest({
                  to: to as Hex,
                  data: data as Hex,
                  value: BigInt(value),
                }),
              ),
            );
            const hash = await sent(
              () => client.sendRawTransaction({ serializedTransaction }),
              keccak256(serializedTransaction),
            );
            // It is sent: with no receipt in time, the hash still goes back
            // and Aomi's read of the chain says whether it landed.
            const receipt = await createPublicClient(on)
              .waitForTransactionReceipt({ hash })
              .catch(() => null);
            if (receipt && receipt.status !== "success")
              throw new AomiPolicySentError(
                hash,
                new CliError(`The transaction reverted: ${hash}`),
              );
            return hash;
          },
        }
      : {}),
    ...(signTransaction && broadcastTransaction
      ? {
          sendSolanaTransaction: async ({ unsignedBase64, cluster }) => {
            // Production and a checked RPC, as for a commit; the broadcast
            // below is the signer's, which already hides the RPC in errors.
            await rpcChecked(aomi, flags, parseCluster(cluster), POLICY_PAGE);
            const signed = await signTransaction({
              transactionBase64: unsignedBase64,
              cluster,
            });
            const raw =
              typeof signed === "string" ? signed : signed.signedTransaction;
            if (!raw)
              throw new CliError("The local signer returned no transaction");
            return broadcastTransaction(raw, cluster);
          },
        }
      : {}),
  };
}

/** A connection's backend, and the RPC `rpcReady` passed per chain
 * (undefined is the public one): the only one it sends on. */
type Sending = { baseUrl: string; rpc: Map<string, string | undefined> };
const sending = new WeakMap<Aomi, Sending>();

/** Where public RPCs reach the chains the commits are on; elsewhere (a local
 * stack) they reach the real chain, which a signed copy would then be sent to. */
const PRODUCTION = new Set(["https://aomi.chat/", "https://api.aomi.dev/"]);

const chainKey = (family: string, ref: string) =>
  family === "svm" ? parseCluster(ref) : `eip155:${ref}`;

async function rpcCall(url: string, method: string, params: unknown[]) {
  const answer = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
    .then((response) => response.json() as Promise<{ result?: unknown }>)
    // Its URL may hold a key, so no error names it.
    .catch(() => undefined);
  if (!answer?.result) throw new CliError("The RPC doesn't answer");
  return answer.result;
}

/**
 * A signed Solana transaction's first signature (its id) and blockhash, read
 * in its own format: v1 (SIMD-0385) by its 0x81 prefix, since web3.js 1.x
 * cannot decode it, else v0 or legacy.
 */
async function solanaSigned(
  signed: string,
): Promise<{ signature: string; blockhash: string }> {
  const bytes = Buffer.from(signed, "base64");
  if (bytes[0] === 0x81) {
    // The message (0x81, a 3-byte header with the signer count first, a
    // 4-byte config mask, the blockhash, …), then one signature per signer.
    const first = bytes.length - (bytes[1] ?? 0) * 64;
    return {
      signature: bs58.encode(bytes.subarray(first, first + 64)),
      blockhash: bs58.encode(bytes.subarray(8, 40)),
    };
  }
  const { VersionedTransaction } = await import("@solana/web3.js");
  const { signatures, message } = VersionedTransaction.deserialize(bytes);
  return {
    signature: bs58.encode(signatures[0]!),
    blockhash: message.recentBlockhash,
  };
}

/** A Solana RPC is on the commit's chain, and no copy of it, when it knows
 * the block Aomi put in the transaction. */
async function knowsBlock(url: string, blockhash: string, chain: string) {
  const known = await rpcCall(url, "isBlockhashValid", [
    blockhash,
    { commitment: "processed" },
  ]);
  if (!(known as { value?: boolean }).value)
    throw new CliError(
      `Not sent: the RPC doesn't know the block Aomi built this on, so it isn't Aomi's ${chain}`,
    );
}

/** Error classes a failed send can name: viem's, web3.js's and the runtime's. */
const KNOWN_ERRORS = new Set([
  "AbortError",
  "ChainDisconnectedError",
  "ChainMismatchError",
  "ExecutionRevertedError",
  "FeeCapTooHighError",
  "FeeCapTooLowError",
  "HttpRequestError",
  "InsufficientFundsError",
  "InternalRpcError",
  "IntrinsicGasTooHighError",
  "IntrinsicGasTooLowError",
  "InvalidInputRpcError",
  "InvalidParamsRpcError",
  "InvalidRequestRpcError",
  "JsonRpcVersionUnsupportedError",
  "LimitExceededRpcError",
  "MethodNotFoundRpcError",
  "MethodNotSupportedRpcError",
  "NonceMaxValueError",
  "NonceTooHighError",
  "NonceTooLowError",
  "ParseRpcError",
  "ProviderDisconnectedError",
  "RangeError",
  "ResourceNotFoundRpcError",
  "ResourceUnavailableRpcError",
  "RpcRequestError",
  "SendTransactionError",
  "SolanaJSONRPCError",
  "SyntaxError",
  "TimeoutError",
  "TipAboveFeeCapError",
  "TransactionExecutionError",
  "TransactionExpiredBlockheightExceededError",
  "TransactionExpiredTimeoutError",
  "TransactionRejectedRpcError",
  "TransactionTypeNotSupportedError",
  "TypeError",
  "UnauthorizedProviderError",
  "UnknownNodeError",
  "UnknownRpcError",
  "UnsupportedProviderMethodError",
  "UserRejectedRequestError",
  "WebSocketRequestError",
]);

/** A JSON-RPC error code (the reserved range or EIP-1193's), or an HTTP status. */
const knownCode = (value: unknown) =>
  Number.isInteger(value) &&
  (((value as number) >= -32768 && (value as number) <= -32000) ||
    [4001, 4100, 4200, 4900, 4901].includes(value as number) ||
    ((value as number) >= 100 && (value as number) <= 599));

/**
 * What failed, as each error class in the cause chain and its numeric code,
 * both from a fixed list: an answer, an HTTP error body or a gateway's own
 * error fields can echo the RPC's URL, and with it a key.
 */
function described(error: unknown): string {
  const parts: string[] = [];
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    const { code, status } = cause as { code?: unknown; status?: unknown };
    const id = [code, status].find(knownCode);
    const name = cause.name === "Error" ? cause.constructor.name : cause.name;
    const label = KNOWN_ERRORS.has(name) ? name : "Error";
    const part = id === undefined ? label : `${label} ${String(id)}`;
    if (parts.at(-1) !== part) parts.push(part);
  }
  return parts.join(" › ") || "an unknown error";
}

/** A step before anything is broadcast: when it fails, nothing was sent. */
async function unsent<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(`Not sent: ${described(error)}`);
  }
}

/**
 * A broadcast of the transaction `id` (an EVM hash, a Solana signature).
 * Once the signed bytes reach the transport, every failure leaves the outcome
 * unknown: behind a proxy any answer can follow another node taking them.
 */
async function sent<T>(send: () => Promise<T>, id: string): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(
      `Broadcast outcome unknown: ${described(error)}. Look up ${id} before retrying`,
    );
  }
}

/**
 * Before a local key signs what this machine then sends: the RPC that sends
 * it. Signed bytes it cannot send would hold the nonce.
 */
export async function rpcReady(
  aomi: Aomi,
  flags: ConnectFlags,
  view: CommitRefView,
): Promise<void> {
  if (view.broadcaster !== "wallet" || isMessageCommit(view)) return;
  await rpcChecked(
    aomi,
    flags,
    chainKey(view.chain_family, view.chain_ref),
    view.sign_url ?? "its sign page",
  );
}

/**
 * The RPC this machine sends on for `chain` (undefined is the public one),
 * checked and kept: only a production Aomi, and an EVM RPC on that chain.
 * `elsewhere` is where a person can sign instead.
 */
async function rpcChecked(
  aomi: Aomi,
  flags: ConnectFlags,
  chain: string,
  elsewhere: string,
): Promise<string | undefined> {
  const { baseUrl, rpc } = sending.get(aomi)!;
  const url = (flags.rpcUrl ?? loadState().rpc?.[baseUrl]?.[chain])?.trim();
  // A copy has its chain's id and its blocks: nothing tells the copy's RPC
  // from the real chain's.
  if (!PRODUCTION.has(new URL(baseUrl).href))
    throw new CliError(
      `This Aomi is not production, so a key here sends nothing for ${chain}: use ${elsewhere}`,
      3,
    );
  // Only none at all means the public RPC, where production sends.
  if (url === "") throw usage(`The RPC URL for ${chain} is blank`);
  if (url && chain.startsWith("eip155:")) {
    const is = `eip155:${Number(await rpcCall(url, "eth_chainId", []))}`;
    if (is !== chain)
      throw new CliError(`The RPC is on ${is}, the commit on ${chain}`);
  }
  rpc.set(chain, url);
  if (url)
    updateState((state) => ({
      rpc: {
        ...state.rpc,
        [baseUrl]: { ...state.rpc?.[baseUrl], [chain]: url },
      },
    }));
  return url;
}

/** The agents you can name, as the Portal has them: the one your agent key opens. */
export async function agentsOf(
  flags: ConnectFlags,
  aomi: Aomi,
): Promise<AgentCard[]> {
  const key = agentKeyOf(flags);
  return key
    ? aomi.raw.resolveAgentKey(key).then(
        (card) => [card],
        () => [],
      )
    : [];
}

/** The guest bearer outlives the process, so its threads stay reachable. */
function persistedGuest(baseUrl: string, state: CliState) {
  const fresh = createGuestSessionProvider({ baseUrl });
  let saved = state.guest?.baseUrl === baseUrl ? state.guest.token : null;
  return Object.assign(
    async (options?: { forceRefresh?: boolean }) => {
      if (saved && !options?.forceRefresh) return saved;
      saved = await fresh(options);
      if (saved) updateState({ guest: { baseUrl, token: saved } });
      return saved;
    },
    {
      clear() {
        fresh.clear();
        updateState({ guest: undefined });
      },
    },
  );
}

function chainOf(id: number): Chain {
  return (
    Object.values(chains).find((chain) => chain.id === id) ?? {
      id,
      name: `Chain ${id}`,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [] } },
    }
  );
}

/** What a turn runs with: the thread, `--agent` (else Auto), model and wallet. */
export function turnOptions(
  aomi: Aomi,
  state: CliState,
  overrides: {
    thread?: string;
    agent?: string;
    model?: string;
    chain?: number | "solana";
    cluster?: SvmCluster;
    /** A new thread's wallet per family (`/wallet` before the first turn). */
    walletPick?: { evm?: string; svm?: string };
  } = {},
) {
  const target: AgentTarget = { agent: overrides.agent };
  const evm = aomi.wallet?.evm?.address;
  const svm = aomi.wallet?.svm?.address;
  const chainId = overrides.chain ?? state.chain;
  const userState = UserState.withExt(
    {
      ...(evm
        ? {
            evm: {
              address: evm,
              ...(typeof chainId === "number" ? { chain_id: chainId } : {}),
            },
          }
        : {}),
      ...(svm
        ? {
            svm: {
              address: svm,
              cluster: clusterOf(overrides, state),
              ...(aomi.wallet?.svm?.canSignV1Transaction
                ? { capabilities: ["can_sign_v1_transaction"] }
                : {}),
            },
          }
        : {}),
      ...(evm || svm ? { connection: { is_connected: true } } : {}),
      ...(overrides.walletPick ? { wallet_pick: overrides.walletPick } : {}),
    },
    "client_type",
    CLIENT_TYPE_TS_CLI,
  );
  return {
    sessionId:
      overrides.thread ??
      (!state.owner || state.owner === ownerOf(aomi)
        ? state.thread
        : undefined) ??
      randomUUID(),
    target,
    model: overrides.model ?? state.model,
    clientId: clientIdOf(state),
    userState,
  };
}

/** This process's signer addresses, EVM first. */
export const signerAddresses = (aomi: Aomi) =>
  [aomi.wallet?.evm?.address, aomi.wallet?.svm?.address].filter(
    (address): address is string => Boolean(address),
  );

/** Who a thread belongs to: another sign-in can't continue it. */
export const ownerOf = (aomi: Aomi) =>
  aomi.auth.mode === "wallet"
    ? `wallet:${signerAddresses(aomi)[0]}`
    : aomi.auth.mode;

/** The secrets vault id, made once. */
export function clientIdOf(state = loadState()): string {
  if (state.clientId) return state.clientId;
  const clientId = randomUUID();
  updateState({ clientId });
  return clientId;
}

/** `--max-pay 1.50` as atomic USDC (6 decimals). */
export function parseUsdc(value: string): string {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) throw usage(`--max-pay takes USDC such as 1.50, not ${value}`);
  return BigInt(match[1] + (match[2] ?? "").padEnd(6, "0")).toString();
}

/** Atomic USDC as `1.5`. */
function usdc(atomic: string): string {
  const padded = atomic.padStart(7, "0");
  const fraction = padded.slice(-6).replace(/0+$/, "");
  return padded.slice(0, -6) + (fraction ? `.${fraction}` : "");
}

export function parseChain(value: string): number | "solana" {
  const word = value.trim().toLowerCase();
  if (word === "solana") return word;
  const id =
    PACKAGE_EVM_CHAINS.get(word) ?? (/^\d+$/.test(word) ? Number(word) : NaN);
  if (!Number.isSafeInteger(id))
    throw usage(
      `Unknown chain ${value}; use a word such as base or an id such as 8453`,
    );
  return id;
}

export function libraryChain(value: string): string {
  const word = value.trim().toLowerCase();
  if (wildcardFamily(word) || word.startsWith("solana:")) return word;
  const id = parseChain(word);
  return (
    [...PACKAGE_EVM_CHAINS].find(([, chainId]) => chainId === id)?.[0] ??
    String(id)
  );
}

export function openUrl(url: string): void {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  spawn(command, args, { detached: true, stdio: "ignore" })
    .on("error", () => undefined)
    .unref();
}

export const out = (line = ""): void =>
  void process.stdout.write(`${plainText(line)}\n`);
export const err = (line = ""): void => void process.stderr.write(`${line}\n`);
export const json = (value: unknown, indent?: number): void =>
  void process.stdout.write(`${JSON.stringify(value, null, indent)}\n`);

/** Rows as aligned columns; the first row is the header. */
export function table(rows: string[][]): string[] {
  const widths = rows[0]!.map((_, column) =>
    Math.max(...rows.map((row) => row[column]!.length)),
  );
  return rows.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths[column]!))
      .join("  ")
      .trimEnd(),
  );
}

/** One line: the error, the server's reason, and what to do. */
export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return plainText(String(error));
  const { code, details, hint } = error as {
    code?: string;
    details?: { error?: { message?: string }; older_commit_ref?: string };
    hint?: string;
  };
  if (code === "commit_older_review_first")
    return plain(
      `An earlier review is still waiting. Sign or reject it first: aomi tx review ${details?.older_commit_ref ?? "<ref>"}`,
    );
  if (code === "commit_restage_needed")
    return "An earlier review was rejected, so this one is out of order. Ask again to prepare it fresh.";
  // A price above --max-pay is refused before signing; raising it consents.
  const asked = /asks (\d+) on .*; allowed at most (\d+)\)/.exec(error.message);
  if (asked && BigInt(asked[1]) > BigInt(asked[2]))
    return `This costs ${usdc(asked[1])} USDC, above --max-pay ${usdc(asked[2])}. Rerun with --max-pay ${usdc(asked[1])} to pay it.`;
  const reason = details?.error?.message;
  return plainText([error.message, reason, hint].filter(Boolean).join(": "));
}

/** Refusals a person settles elsewhere, whichever command met them. */
const SIGN_IN: Record<string, string> = {
  guest_account: "Sign in first: aomi login",
  scope_denied: "This sign-in can't do that; sign in again with aomi login",
};

/** `call`, its refusals in `words` by code; any other error as it is. */
export async function explained<T>(
  call: Promise<T>,
  words: Record<string, string> = {},
): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!isAomiError(error)) throw error;
    const elsewhere = error.code in SIGN_IN || error.code === "portal_required";
    const text = words[error.code] ?? SIGN_IN[error.code];
    throw text ? new CliError(text, elsewhere ? 3 : 1) : error;
  }
}

/** Unix seconds as this machine's date and time. */
export const localTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString();

/** An Aomi failure with the exit code it means here. */
export function exitCodeOf(error: unknown): number {
  if (error instanceof CliError) return error.exitCode;
  if (
    error instanceof AomiError &&
    (error.status === 401 ||
      ["insufficient_scope", "interaction_required", "invalid_token"].includes(
        error.code,
      ))
  )
    return 3;
  return 1;
}
