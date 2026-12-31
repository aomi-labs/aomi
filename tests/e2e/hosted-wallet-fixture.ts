import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import type { TypedDataDefinition } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const portalRequire = createRequire(
  new URL("../../apps/portal/package.json", import.meta.url),
);
const bs58 = portalRequire("bs58").default as {
  decode(value: string): Uint8Array;
  encode(value: Uint8Array): string;
};
const nacl = portalRequire("tweetnacl") as {
  sign: {
    keyPair: {
      fromSeed(value: Uint8Array): {
        publicKey: Uint8Array;
        secretKey: Uint8Array;
      };
      fromSecretKey(value: Uint8Array): {
        publicKey: Uint8Array;
        secretKey: Uint8Array;
      };
    };
    detached(message: Uint8Array, secretKey: Uint8Array): Uint8Array;
  };
};

export const BURN_ADDRESS = "0x0000000000000000000000000000000000000000";
export const ONE_WEI_DISPLAY = "0.000000000000000001";
export type WalletFamily = "evm" | "svm";

export const walletChoice = {
  evm: "aomi-sign-in-choice-evm-metamask",
  svm: "aomi-sign-in-choice-svm-phantom",
} as const;

const HOSTED_TEST_PORTALS = new Set(["staging.aomi.chat", "rc.aomi.chat"]);

export function hostedPortalUrl(): string {
  const raw = process.env.AOMI_HOSTED_E2E_PORTAL_URL;
  if (!raw) throw new Error("AOMI_HOSTED_E2E_PORTAL_URL is required");
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Hosted Portal URL must be an HTTPS origin");
  }
  // Test Portals only: staging and ChatRC. Never production.
  if (!HOSTED_TEST_PORTALS.has(url.hostname))
    throw new Error(
      "Hosted wallet E2E only permits the trusted staging and ChatRC Portals",
    );
  return url.origin;
}

function evmAccount(privateKey = process.env.AOMI_HOSTED_E2E_EVM_PRIVATE_KEY) {
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error(
      "AOMI_HOSTED_E2E_EVM_PRIVATE_KEY must be a disposable 32-byte test key",
    );
  }
  return privateKeyToAccount(privateKey as `0x${string}`);
}

export function hostedEvmAddress(): string {
  return evmAccount().address;
}

function svmAccount(raw = process.env.AOMI_HOSTED_E2E_SVM_SECRET_KEY) {
  if (!raw)
    throw new Error("AOMI_HOSTED_E2E_SVM_SECRET_KEY is required for SIWS");
  const bytes = raw.trim().startsWith("[")
    ? Uint8Array.from(JSON.parse(raw) as number[])
    : bs58.decode(raw);
  if (bytes.length !== 32 && bytes.length !== 64)
    throw new Error("SIWS key must contain 32 seed or 64 secret-key bytes");
  const keyPair =
    bytes.length === 32
      ? nacl.sign.keyPair.fromSeed(bytes)
      : nacl.sign.keyPair.fromSecretKey(bytes);
  return {
    address: bs58.encode(keyPair.publicKey),
    secretKey: keyPair.secretKey,
  };
}

export async function installHostedWallet(
  page: Page,
  family: WalletFamily,
  chainId = 84532,
) {
  const portal = hostedPortalUrl();
  return installBrowserWallet(page, {
    family,
    chainId,
    pageOrigin: portal,
    evmPrivateKeys:
      family === "evm"
        ? [process.env.AOMI_HOSTED_E2E_EVM_PRIVATE_KEY!]
        : undefined,
    svmSecretKey:
      family === "svm" ? process.env.AOMI_HOSTED_E2E_SVM_SECRET_KEY : undefined,
  });
}

const isLoopback = (origin: string) =>
  ["127.0.0.1", "localhost"].includes(new URL(origin).hostname);

type BrowserWallet = Awaited<ReturnType<typeof installWallet>>;

/** Pages that already carry a fixture wallet; a page installs one only once. */
const installed = new WeakMap<Page, BrowserWallet>();

/**
 * Inject the fixture wallet into `page` from its next navigation on. A page
 * that already has one keeps it, so a test can install before it navigates
 * and a helper may ask again.
 */
export async function installBrowserWallet(
  page: Page,
  options: Parameters<typeof installWallet>[1],
): Promise<BrowserWallet> {
  const existing = installed.get(page);
  if (existing) return existing;
  const wallet = await installWallet(page, options);
  installed.set(page, wallet);
  return wallet;
}

async function installWallet(
  page: Page,
  options: {
    family: WalletFamily;
    pageOrigin: string;
    chainId?: number;
    evmPrivateKeys?: string[];
    /** A second browser wallet, Rabby, with this key. */
    rabbyPrivateKey?: string;
    svmSecretKey?: string;
    rejectSignatures?: boolean;
    /** Against the fake backend only: the EVM wallet switches chains, and signs
     * the messages that backend makes up for on-chain protection. */
    fakeProtection?: boolean;
  },
) {
  const family = options.family;
  if (options.fakeProtection && !isLoopback(options.pageOrigin))
    throw new Error("Only a local Portal may ask for protection signatures");
  const chainId = options.chainId ?? 84532;
  const accounts =
    family === "evm"
      ? (options.evmPrivateKeys ?? []).map((key) => evmAccount(key))
      : [svmAccount(options.svmSecretKey)];
  if (accounts.length === 0) throw new Error("Wallet fixture has no accounts");
  const address = accounts[0].address;
  const rabby =
    options.rabbyPrivateKey && family === "evm"
      ? evmAccount(options.rabbyPrivateKey)
      : undefined;
  const blocked: string[] = [];
  let signatures = 0;
  let rejects = 0;

  await page.exposeBinding(
    "__aomiHostedWallet",
    async (
      { frame },
      request: {
        kind: "evm-sign" | "evm-typed" | "svm-sign" | "blocked";
        message?: string;
        signer?: string;
        method?: string;
      },
    ) => {
      if (frame.url() && new URL(frame.url()).origin !== options.pageOrigin) {
        throw new Error("Wallet request came from another origin");
      }
      if (request.kind === "blocked") {
        blocked.push(request.method ?? "unknown execution");
        throw new Error(
          "Transaction signing and broadcasting are forbidden in hosted wallet E2E",
        );
      }
      const message = request.message ?? "";
      if (request.kind === "evm-typed") {
        const typed = JSON.parse(message) as TypedDataDefinition;
        const signer = [...accounts, ...(rabby ? [rabby] : [])].find(
          ({ address }) =>
            address.toLowerCase() === request.signer?.toLowerCase(),
        );
        if (
          !options.fakeProtection ||
          typed.domain?.name !== "Fake protection" ||
          !signer
        )
          throw new Error("Only the fake backend's own messages may be signed");
        if (rejects > 0) {
          rejects--;
          throw new Error("User rejected the request.");
        }
        signatures++;
        return (signer as ReturnType<typeof evmAccount>).signTypedData(typed);
      }
      if (options.rejectSignatures) {
        throw new Error("User rejected the wallet signature");
      }
      // First-party challenges use the Portal origin; widget challenges are
      // intentionally bound to the embedding page origin.
      const challengeHost = new URL(options.pageOrigin).host;
      if (
        (!message.startsWith(
          `${challengeHost} wants you to sign in with your `,
        ) &&
          !message.startsWith(
            `${challengeHost} wants to link this wallet to your Aomi account:`,
          )) ||
        !message.includes(`URI: ${options.pageOrigin}`) ||
        !message.includes("Nonce:")
      ) {
        throw new Error(
          "Only this page's origin-bound challenge may be signed",
        );
      }
      signatures++;
      if (family === "evm" && request.kind === "evm-sign") {
        const signer = [...accounts, ...(rabby ? [rabby] : [])].find(
          (candidate) =>
            message.toLowerCase().includes(candidate.address.toLowerCase()),
        );
        if (!signer) throw new Error("Sign-in challenge address mismatch");
        return (signer as ReturnType<typeof evmAccount>).signMessage({
          message,
        });
      }
      if (family === "svm" && request.kind === "svm-sign") {
        if (!message.includes(address))
          throw new Error("Sign-in challenge address mismatch");
        return Array.from(
          nacl.sign.detached(
            new TextEncoder().encode(message),
            (accounts[0] as ReturnType<typeof svmAccount>).secretKey,
          ),
        );
      }
      throw new Error("Wallet family and signature request disagree");
    },
  );

  await page.addInitScript(
    ({ family, addresses: own, rabbyAddress, chainId: first, local }) => {
      type WalletBridge = (request: {
        kind: string;
        message?: string;
        signer?: string;
        method?: string;
      }) => Promise<unknown>;
      // Pinned, unless the page is a local one with the fake backend.
      let chainId = first;
      const bridge = (window as unknown as { __aomiHostedWallet: WalletBridge })
        .__aomiHostedWallet;
      const memory = (key: string) => {
        const storageKey = `__aomi_browser_contract_wallet_${key}`;
        const rememberedAddress = (() => {
          try {
            return window.sessionStorage.getItem(storageKey);
          } catch {
            return null;
          }
        })();
        const rememberAddress = (value: string | null) => {
          try {
            if (value) window.sessionStorage.setItem(storageKey, value);
            else window.sessionStorage.removeItem(storageKey);
          } catch {
            // An opaque initial document has no storage; the real page does.
          }
        };
        return { rememberedAddress, rememberAddress };
      };
      const installEvm = (
        addresses: string[],
        key: string,
        info: { uuid: string; name: string; rdns: string },
      ) => {
        const { rememberedAddress, rememberAddress } = memory(key);
        const main = info.name === "MetaMask";
        const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
        let activeIndex = Math.max(
          0,
          addresses.indexOf(rememberedAddress ?? ""),
        );
        let connected = rememberedAddress !== null;
        const activeAddress = () => addresses[activeIndex];
        const emit = (name: string, value: unknown) =>
          listeners.get(name)?.forEach((listener) => listener(value));
        const provider = {
          ...(main ? { isMetaMask: true } : { isRabby: true }),
          isConnected: () => connected,
          on(name: string, listener: (...args: unknown[]) => void) {
            const set = listeners.get(name) ?? new Set();
            set.add(listener);
            listeners.set(name, set);
            return provider;
          },
          removeListener(name: string, listener: (...args: unknown[]) => void) {
            listeners.get(name)?.delete(listener);
            return provider;
          },
          async request({
            method,
            params,
          }: {
            method: string;
            params?: unknown[];
          }) {
            if (method === "eth_chainId") return `0x${chainId.toString(16)}`;
            if (method === "net_version") return String(chainId);
            if (method === "eth_accounts")
              return connected ? [activeAddress()] : [];
            if (method === "eth_requestAccounts") {
              connected = true;
              rememberAddress(activeAddress());
              emit("connect", { chainId: `0x${chainId.toString(16)}` });
              emit("accountsChanged", [activeAddress()]);
              return [activeAddress()];
            }
            if (
              method === "wallet_requestPermissions" ||
              method === "wallet_getPermissions"
            )
              return [{ parentCapability: "eth_accounts", caveats: [] }];
            if (method === "wallet_getCapabilities") return {};
            if (method === "wallet_switchEthereumChain" && local) {
              const next = (params?.[0] as { chainId: string }).chainId;
              chainId = Number(next);
              emit("chainChanged", next);
              return null;
            }
            if (method === "eth_signTypedData_v4" && local)
              return bridge({
                kind: "evm-typed",
                signer: String(params?.[0]),
                message: String(params?.[1]),
              });
            if (method === "wallet_switchEthereumChain") {
              if (
                (params?.[0] as { chainId?: string })?.chainId !==
                `0x${chainId.toString(16)}`
              )
                throw new Error("Test wallet is pinned to its staging chain");
              return null;
            }
            if (method === "personal_sign") {
              const raw = String(params?.[0] ?? "");
              const bytes = raw.startsWith("0x")
                ? Uint8Array.from(
                    raw
                      .slice(2)
                      .match(/../g)
                      ?.map((byte) => parseInt(byte, 16)) ?? [],
                  )
                : new TextEncoder().encode(raw);
              return bridge({
                kind: "evm-sign",
                message: new TextDecoder().decode(bytes),
              });
            }
            return bridge({ kind: "blocked", method });
          },
        };
        if (main) {
          Object.defineProperty(window, "ethereum", {
            configurable: true,
            value: provider,
          });
          Object.defineProperty(window, "__aomiWalletFixtureSwitch", {
            configurable: true,
            value: (index: number) => {
              if (
                !Number.isInteger(index) ||
                index < 0 ||
                index >= addresses.length
              )
                throw new Error("Wallet fixture account index is out of range");
              activeIndex = index;
              connected = true;
              rememberAddress(activeAddress());
              emit("accountsChanged", [activeAddress()]);
            },
          });
        }
        const announce = () =>
          window.dispatchEvent(
            new CustomEvent("eip6963:announceProvider", {
              detail: {
                info: {
                  ...info,
                  icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=",
                },
                provider,
              },
            }),
          );
        window.addEventListener("eip6963:requestProvider", announce);
        announce();
      };
      if (family === "evm") {
        installEvm(own, "evm", {
          uuid: "a0b1c2d3-e4f5-4678-9000-000000000001",
          name: "MetaMask",
          rdns: "io.metamask",
        });
        if (rabbyAddress)
          installEvm([rabbyAddress], "evm-rabby", {
            uuid: "a0b1c2d3-e4f5-4678-9000-000000000002",
            name: "Rabby Wallet",
            rdns: "io.rabby",
          });
        return;
      }

      const { rememberedAddress, rememberAddress } = memory(family);
      const address = own[0];
      const publicKey = Uint8Array.from(addressBytes(address));
      const account = Object.freeze({
        address,
        publicKey,
        chains: ["solana:devnet", "solana:mainnet", "solana:testnet"],
        features: ["solana:signMessage", "solana:signTransaction"],
      });
      const listeners = new Set<(event: { accounts: unknown[] }) => void>();
      const wallet = {
        version: "1.0.0",
        name: "Phantom",
        icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=",
        chains: account.chains,
        accounts:
          rememberedAddress === address
            ? [account]
            : ([] as (typeof account)[]),
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => {
              wallet.accounts = [account];
              rememberAddress(address);
              listeners.forEach((listener) =>
                listener({ accounts: wallet.accounts }),
              );
              return { accounts: wallet.accounts };
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              wallet.accounts = [];
              rememberAddress(null);
              listeners.forEach((listener) => listener({ accounts: [] }));
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (
              _event: string,
              listener: (event: { accounts: unknown[] }) => void,
            ) => {
              listeners.add(listener);
              return () => listeners.delete(listener);
            },
          },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async (...inputs: Array<{ message: Uint8Array }>) =>
              Promise.all(
                inputs.map(async (input) => ({
                  signedMessage: input.message,
                  signature: Uint8Array.from(
                    (await bridge({
                      kind: "svm-sign",
                      message: new TextDecoder().decode(input.message),
                    })) as number[],
                  ),
                })),
              ),
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: ["legacy", 0],
            signTransaction: async () =>
              bridge({ kind: "blocked", method: "solana:signTransaction" }),
          },
        },
      };
      window.addEventListener("wallet-standard:app-ready", ((
        event: CustomEvent<{ register: (...wallets: unknown[]) => void }>,
      ) => {
        event.detail.register(wallet);
      }) as EventListener);
      // Wallet Standard also supports the app loading before the wallet.
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", {
          detail: (api: { register: (...wallets: unknown[]) => void }) =>
            api.register(wallet),
        }),
      );

      function addressBytes(value: string): number[] {
        const alphabet =
          "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
        let number = 0n;
        for (const digit of value)
          number = number * 58n + BigInt(alphabet.indexOf(digit));
        const out = Array.from({ length: 32 }, () => 0);
        for (let i = 31; i >= 0; i--) {
          out[i] = Number(number & 255n);
          number >>= 8n;
        }
        return out;
      }
    },
    {
      family,
      addresses: accounts.map((account) => account.address),
      rabbyAddress: rabby?.address,
      chainId,
      local: options.fakeProtection ?? false,
    },
  );

  return {
    address,
    addresses: accounts.map((account) => account.address),
    blocked,
    /** The next protection signature is refused in the wallet. */
    rejectNext: () => {
      rejects++;
    },
    switchAccount: async (index: number) => {
      await page.evaluate((nextIndex) => {
        (
          window as unknown as {
            __aomiWalletFixtureSwitch?: (value: number) => void;
          }
        ).__aomiWalletFixtureSwitch?.(nextIndex);
      }, index);
    },
    get signatureCount() {
      return signatures;
    },
  };
}
