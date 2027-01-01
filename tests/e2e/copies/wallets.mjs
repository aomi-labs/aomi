/**
 * A fake MetaMask and a fake Phantom for a stack on local chain copies
 * (`scripts/copies.py` in product-mono). They sign whatever the page asks for,
 * so they refuse to exist unless the page and every chain are on this machine.
 */
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const require = createRequire(
  new URL("../../../packages/cli/package.json", import.meta.url),
);
const bs58 = require("bs58").default;
const nacl = require("tweetnacl");

const REFUSED = "User rejected the request.";
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
const local = (url) => {
  if (!LOOPBACK.has(new URL(url).hostname))
    throw new Error(`The test wallets only work with local copies: ${url}`);
  return url;
};
const icon =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=";

/**
 * Keys made from a secret of this machine: what they sign would also be valid
 * on the real chains, so nobody else may know them and nothing may be on them.
 */
export const walletSeed = (secret, name, family) => {
  if (!secret) throw new Error("The test wallets need a secret of their own");
  return createHmac("sha256", secret).update(`${name}:${family}`).digest();
};

function compactLength(bytes, at) {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++];
    value |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) return [value, at];
  }
}

/** A v1 transaction (SIMD-0385): its signatures come after the message. */
function signBigSolana(signed, pair) {
  const slots = signed[1];
  const end = signed.length - 64 * slots;
  const message = signed.subarray(0, end);
  for (let slot = 0; slot < slots; slot++) {
    const key = message.subarray(42 + 32 * slot, 42 + 32 * (slot + 1));
    if (Buffer.compare(key, pair.publicKey)) continue;
    signed.set(nacl.sign.detached(message, pair.secretKey), end + 64 * slot);
    return signed;
  }
  throw new Error("This wallet is not a signer of the transaction");
}

/** The same transaction with this key's signature in its place. */
function signSolana(transaction, pair) {
  const signed = Uint8Array.from(transaction);
  if (signed[0] === 0x81) return signBigSolana(signed, pair);
  const [slots, first] = compactLength(signed, 0);
  const message = signed.subarray(first + 64 * slots);
  const header = message[0] & 0x80 ? 1 : 0;
  const [, keys] = compactLength(message, header + 3);
  for (let slot = 0; slot < slots; slot++) {
    const key = message.subarray(keys + 32 * slot, keys + 32 * (slot + 1));
    if (Buffer.compare(key, pair.publicKey)) continue;
    signed.set(nacl.sign.detached(message, pair.secretKey), first + 64 * slot);
    return signed;
  }
  throw new Error("This wallet is not a signer of the transaction");
}

/**
 * @param {import("playwright").BrowserContext} context
 * @param {{ origin: string, evm: Record<string, string>, solana: string, secret: string, name?: string, chainId?: number, bigSolana?: boolean }} options
 *   `evm` maps chain numbers to the copies' URLs. The same `secret` and `name`
 *   are the same wallets. `bigSolana`: the Solana wallet says it can sign v1
 *   transactions. No wallet is known to, so only for what comes after that.
 */
export async function installWallets(context, options) {
  const origin = new URL(local(options.origin)).origin;
  Object.values(options.evm).forEach(local);
  local(options.solana);
  const name = options.name ?? "tester";
  const account = privateKeyToAccount(
    `0x${walletSeed(options.secret, name, "evm").toString("hex")}`,
  );
  const pair = nacl.sign.keyPair.fromSeed(
    walletSeed(options.secret, name, "solana"),
  );
  const solanaAddress = bs58.encode(pair.publicKey);
  /** Every request that asked the person for something, for the tests to read. */
  const asked = [];
  let refusals = 0;

  const ask = (method, detail) => {
    asked.push({ method, detail });
    if (refusals > 0) {
      refusals--;
      throw new Error(REFUSED);
    }
  };
  const copy = (chainId) => {
    const url = options.evm[chainId];
    if (!url) throw new Error(`No local copy of chain ${chainId}`);
    const chain = defineChain({
      id: chainId,
      name: `copy of ${chainId}`,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [url] } },
    });
    return { chain, transport: http(url) };
  };
  const rpc = async (url, method, params) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const reply = await response.json();
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  };

  const handlers = {
    async evm({ method, params = [], chainId }) {
      if (method === "personal_sign") {
        ask(method, params[0]);
        return account.signMessage({
          message: /^0x/.test(params[0]) ? { raw: params[0] } : params[0],
        });
      }
      if (method === "eth_signTypedData_v4") {
        const typed = JSON.parse(params[1]);
        ask(method, typed);
        delete typed.types.EIP712Domain;
        return account.signTypedData(typed);
      }
      if (method === "eth_sendTransaction") {
        const {
          from: _from,
          gas,
          gasPrice: _price,
          nonce: _nonce,
          ...call
        } = params[0];
        ask(method, params[0]);
        const client = createWalletClient({ account, ...copy(chainId) });
        return client.sendTransaction({
          to: call.to,
          data: call.data ?? call.input,
          value: call.value ? BigInt(call.value) : undefined,
          gas: gas ? BigInt(gas) : undefined,
        });
      }
      if (
        !/^(eth_(get|call|estimateGas|blockNumber|feeHistory|gasPrice|maxPriority)|web3_)/.test(
          method,
        )
      )
        throw new Error(`The test wallet does not know ${method}`);
      return createPublicClient(copy(chainId)).request({ method, params });
    },
    async "svm-message"({ bytes }) {
      ask("solana:signMessage", Buffer.from(bytes).toString());
      return [...nacl.sign.detached(Uint8Array.from(bytes), pair.secretKey)];
    },
    async "svm-sign"({ bytes }) {
      ask("solana:signTransaction", bytes.length);
      return [...signSolana(bytes, pair)];
    },
    async "svm-send"({ bytes }) {
      ask("solana:signAndSendTransaction", bytes.length);
      const signature = await rpc(options.solana, "sendTransaction", [
        Buffer.from(signSolana(bytes, pair)).toString("base64"),
        { encoding: "base64" },
      ]);
      return [...bs58.decode(signature)];
    },
  };

  await context.exposeBinding(
    "__copiesWallet",
    async ({ frame }, kind, request) => {
      if (new URL(frame.url()).origin !== origin)
        throw new Error("A wallet request came from another page");
      return handlers[kind](request);
    },
  );

  await context.addInitScript(
    ({
      evmAddress,
      solanaAddress,
      publicKey,
      firstChain,
      icon,
      refused,
      bigSolana,
    }) => {
      // An error loses its code on the way here, and 4001 is how a page knows
      // that a person said no.
      const bridge = async (...request) => {
        try {
          return await window.__copiesWallet(...request);
        } catch (error) {
          if (String(error?.message).includes(refused)) error.code = 4001;
          throw error;
        }
      };
      const memory = {
        get: (key) => {
          try {
            return window.localStorage.getItem(`__copies_${key}`);
          } catch {
            return null;
          }
        },
        set: (key, value) => {
          try {
            if (value === null)
              window.localStorage.removeItem(`__copies_${key}`);
            else window.localStorage.setItem(`__copies_${key}`, value);
          } catch {
            // The first empty document has no storage.
          }
        },
      };

      const listeners = new Map();
      const emit = (event, value) =>
        listeners.get(event)?.forEach((listener) => listener(value));
      const chain = () => Number(memory.get("chain") ?? firstChain);
      const hex = (value) => `0x${value.toString(16)}`;
      const provider = {
        isMetaMask: true,
        isConnected: () => true,
        on(event, listener) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event).add(listener);
          return provider;
        },
        removeListener(event, listener) {
          listeners.get(event)?.delete(listener);
          return provider;
        },
        async request({ method, params }) {
          switch (method) {
            case "eth_chainId":
              return hex(chain());
            case "net_version":
              return String(chain());
            case "eth_accounts":
              return memory.get("evm") ? [evmAddress] : [];
            case "eth_requestAccounts":
              memory.set("evm", "1");
              emit("connect", { chainId: hex(chain()) });
              emit("accountsChanged", [evmAddress]);
              return [evmAddress];
            case "wallet_requestPermissions":
            case "wallet_getPermissions":
              return [{ parentCapability: "eth_accounts", caveats: [] }];
            case "wallet_revokePermissions":
              memory.set("evm", null);
              emit("accountsChanged", []);
              return null;
            case "wallet_getCapabilities":
              return {};
            case "wallet_switchEthereumChain":
              memory.set("chain", String(Number(params[0].chainId)));
              emit("chainChanged", hex(chain()));
              return null;
            default:
              return bridge("evm", { method, params, chainId: chain() });
          }
        },
      };
      Object.defineProperty(window, "ethereum", {
        configurable: true,
        value: provider,
      });
      const announce = () =>
        window.dispatchEvent(
          new CustomEvent("eip6963:announceProvider", {
            detail: Object.freeze({
              info: {
                uuid: "a0b1c2d3-e4f5-4678-9000-000000000001",
                name: "MetaMask",
                rdns: "io.metamask",
                icon,
              },
              provider,
            }),
          }),
        );
      window.addEventListener("eip6963:requestProvider", announce);
      announce();

      const account = Object.freeze({
        address: solanaAddress,
        publicKey: Uint8Array.from(publicKey),
        chains: ["solana:mainnet"],
        features: [
          "solana:signMessage",
          "solana:signTransaction",
          "solana:signAndSendTransaction",
        ],
      });
      const changes = new Set();
      const each =
        (kind, field) =>
        async (...inputs) => {
          const results = [];
          for (const input of inputs)
            results.push(
              Uint8Array.from(await bridge(kind, { bytes: [...input[field]] })),
            );
          return results;
        };
      const versions = bigSolana ? ["legacy", 0, 1] : ["legacy", 0];
      const wallet = {
        version: "1.0.0",
        name: "Phantom",
        icon,
        chains: account.chains,
        accounts: memory.get("svm") ? [account] : [],
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async (input) => {
              if (!input?.silent) memory.set("svm", "1");
              wallet.accounts = memory.get("svm") ? [account] : [];
              changes.forEach((listener) =>
                listener({ accounts: wallet.accounts }),
              );
              return { accounts: wallet.accounts };
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              memory.set("svm", null);
              wallet.accounts = [];
              changes.forEach((listener) => listener({ accounts: [] }));
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (_event, listener) => {
              changes.add(listener);
              return () => changes.delete(listener);
            },
          },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async (...inputs) =>
              (await each("svm-message", "message")(...inputs)).map(
                (signature, at) => ({
                  signedMessage: inputs[at].message,
                  signature,
                }),
              ),
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: versions,
            signTransaction: async (...inputs) =>
              (await each("svm-sign", "transaction")(...inputs)).map(
                (signedTransaction) => ({ signedTransaction }),
              ),
          },
          "solana:signAndSendTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: versions,
            signAndSendTransaction: async (...inputs) =>
              (await each("svm-send", "transaction")(...inputs)).map(
                (signature) => ({ signature }),
              ),
          },
        },
      };
      const register = (api) => api.register(wallet);
      window.addEventListener("wallet-standard:app-ready", (event) =>
        register(event.detail),
      );
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", {
          detail: register,
        }),
      );
    },
    {
      evmAddress: account.address,
      solanaAddress,
      publicKey: [...pair.publicKey],
      refused: REFUSED,
      bigSolana: Boolean(options.bigSolana),
      firstChain: options.chainId ?? 8453,
      icon,
    },
  );

  return {
    evmAddress: account.address,
    solanaAddress,
    asked,
    /** Say no to the next request. */
    refuseNext: () => {
      refusals++;
    },
  };
}
