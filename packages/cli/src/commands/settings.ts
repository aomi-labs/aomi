import { CHAIN_NAMES, SUPPORTED_CHAIN_IDS } from "@aomi-labs/client";
import {
  baseUrlOf,
  clientIdOf,
  connect,
  json,
  err,
  out,
  usage,
  type ConnectFlags,
} from "../context";
import { loadState, updateState } from "../state";
import { readSecret } from "./packages";

type Flags = ConnectFlags & { json?: boolean };

const threadOf = () => loadState().thread ?? crypto.randomUUID();

export async function models(flags: Flags): Promise<void> {
  const aomi = await connect(flags);
  const current = loadState().model;
  const names = await aomi.raw.getModels(threadOf());
  if (flags.json) return names.forEach((name) => json(name));
  for (const name of names) out(`${name === current ? "*" : " "} ${name}`);
}

export async function setModel(_flags: Flags, model: string): Promise<void> {
  updateState({ model });
  out(`Model ${model}`);
}

export async function currentModel(): Promise<void> {
  out(loadState().model ?? "(the backend default)");
}

export async function chains(flags: Flags): Promise<void> {
  const current = loadState().chain;
  for (const id of SUPPORTED_CHAIN_IDS)
    if (flags.json) json({ id, name: CHAIN_NAMES[id] });
    else
      out(
        `${id === current ? "*" : " "} ${String(id).padEnd(9)} ${CHAIN_NAMES[id]}`,
      );
}

export async function setChain(
  _flags: Flags,
  chain: number | "solana",
): Promise<void> {
  if (chain === "solana")
    throw usage(
      "chain set configures the default EVM chain; use --cluster for Solana",
    );
  if (!(SUPPORTED_CHAIN_IDS as readonly number[]).includes(chain))
    throw usage(`Unsupported chain ${chain}; aomi chain list`);
  updateState({ chain });
  out(`Chain ${chain} (${CHAIN_NAMES[chain]})`);
}

export async function currentChain(): Promise<void> {
  const chain = loadState().chain;
  out(chain ? `${chain} (${CHAIN_NAMES[chain] ?? "unknown"})` : "(none)");
}

/** The secrets vault holds both: provider keys are `BYOK:<provider>`. */
async function vault(flags: Flags) {
  const aomi = await connect(flags);
  return {
    store: aomi.account.keys,
    scope: { thread: threadOf(), clientId: clientIdOf() },
  };
}

const BYOK = "BYOK:";

export async function keys(flags: Flags): Promise<void> {
  const { store, scope } = await vault(flags);
  const names = (await store.list(scope)).filter((name) =>
    name.startsWith(BYOK),
  );
  for (const name of names) {
    const provider = name.slice(BYOK.length);
    if (flags.json) json(provider);
    else out(provider);
  }
  if (!names.length && !flags.json)
    out("No model keys; aomi model-keys set <provider>");
}

/** Your own provider key (e.g. `anthropic`), read from stdin or a hidden prompt. */
export async function setKey(flags: Flags, provider: string): Promise<void> {
  const key = await readSecret(`${provider} key: `);
  const { store, scope } = await vault(flags);
  await store.set({ [`${BYOK}${provider}`]: key }, scope);
  out(`${provider} key saved`);
}

export async function removeKey(flags: Flags, provider: string): Promise<void> {
  const { store, scope } = await vault(flags);
  await store.remove(`${BYOK}${provider}`, scope);
  out(`${provider} key removed`);
}

export async function secrets(flags: Flags): Promise<void> {
  const { store, scope } = await vault(flags);
  const names = (await store.list(scope)).filter(
    (name) => !name.startsWith(BYOK),
  );
  for (const name of names) flags.json ? json(name) : out(name);
}

/** Session secrets from one hidden prompt or stdin line per name. */
export async function addSecrets(
  flags: Flags,
  ...names: string[]
): Promise<void> {
  if (!names.length || names.some((name) => !name || name.startsWith("=")))
    throw usage("Expected a secret name");
  if (names.some((name) => name.includes("=")))
    err("values in argv end up in shell history; pipe them on stdin");
  const count = names.filter((name) => !name.includes("=")).length;
  const lines =
    count && !process.stdin.isTTY
      ? (await readSecret("")).split(/\r?\n/)
      : undefined;
  if (lines && lines.length !== count)
    throw usage("Pipe one value per name on stdin");
  const entries: [string, string][] = [];
  for (const arg of names) {
    const at = arg.indexOf("=");
    const name = at < 0 ? arg : arg.slice(0, at);
    const value =
      at >= 0
        ? arg.slice(at + 1)
        : lines
          ? lines.shift()!
          : await readSecret(name + ": ");
    if (!value) throw usage("empty value");
    entries.push([name, value]);
  }
  const secrets = Object.fromEntries(entries);
  const { store, scope } = await vault(flags);
  const handles = await store.set(secrets, scope);
  for (const [name, handle] of Object.entries(handles))
    out(`${name}  ${handle}`);
}

export async function clearSecrets(flags: Flags): Promise<void> {
  const { store, scope } = await vault(flags);
  await store.clear(scope);
  out("Secrets cleared");
}

export async function config(flags: Flags): Promise<void> {
  const state = loadState();
  const view = {
    backend: baseUrlOf(flags, state),
    thread: state.thread ?? null,
    model: state.model ?? null,
    chain: state.chain ?? null,
  };
  if (flags.json) return json(view);
  for (const [key, value] of Object.entries(view))
    out(`${key.padEnd(8)} ${value ?? "-"}`);
}

export async function setBackend(_flags: Flags, url: string): Promise<void> {
  const baseUrl = new URL(url).origin;
  updateState({ baseUrl, thread: undefined });
  out(`Backend ${baseUrl}`);
}
