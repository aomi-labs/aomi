import "@aomi-labs/widget/providers/privy";

import { createPortalAomi } from "@/lib/portal-client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildSiweMessage, buildWalletLinkMessage } from "@aomi-labs/client";
import { useAomiWalletKit } from "@aomi-labs/widget/host-composition";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "wagmi/chains";

type AccountSnapshot = unknown;

const testWalletOne = privateKeyToAccount(
  "0x59c6995e998f97a5a004497e5daeda6de8e6d222a939503eec87a6e0e17dc66b",
);
const testWalletTwo = privateKeyToAccount(
  "0x5de4111afa1a4b4a3f0bd92d46db4a8eeb68d5e6b1bb8a48e9e025f1e67b2f6d",
);
const testChainId = sepolia.id;

export function WidgetAuthE2EClient() {
  return <WidgetAuthE2EPanel />;
}

function WidgetAuthE2EPanel() {
  const walletKit = useAomiWalletKit();
  const [accountSnapshot, setAccountSnapshot] = useState<AccountSnapshot>(null);
  const [log, setLog] = useState<string[]>([]);
  const [pending, setPending] = useState<string | null>(null);

  const pushLog = useCallback((message: string) => {
    setLog((current) => [
      `${new Date().toISOString().slice(11, 19)} ${message}`,
      ...current.slice(0, 19),
    ]);
  }, []);

  const refreshAccount = useCallback(async () => {
    try {
      setAccountSnapshot(await createPortalAomi().account.getAccount());
    } catch (error) {
      setAccountSnapshot({
        error: error instanceof Error ? error.message : "refresh failed",
      });
    }
  }, []);

  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  const run = useCallback(
    async (label: string, action: () => Promise<void>) => {
      setPending(label);
      try {
        await action();
        pushLog(`${label}: ok`);
      } catch (error) {
        pushLog(
          `${label}: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
      } finally {
        await refreshAccount();
        setPending(null);
      }
    },
    [pushLog, refreshAccount],
  );

  const summary = useMemo(
    () => ({
      identity: walletKit.identity,
      accountStatus: walletKit.accountStatus,
      accountUser: walletKit.accountUser,
      linkedAccounts: walletKit.accountLinkedAccounts,
      accountWallets: walletKit.accountWallets,
      accounts: walletKit.accounts,
      wallets: walletKit.wallets,
    }),
    [walletKit],
  );

  const walletIds = walletKit.accountWallets?.map((wallet) => wallet.id) ?? [];

  const signInWithTestWallet = useCallback(async () => {
    const nonceResponse = await fetch("/api/auth/siwe/nonce", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({}),
    });
    const { nonce } = await readJsonOrThrow<{ nonce: string }>(
      nonceResponse,
      "SIWE nonce",
    );
    const message = buildSiweMessage({
      address: testWalletOne.address,
      chainId: testChainId,
      nonce,
      domain: window.location.host,
      uri: window.location.origin,
    });
    const signature = await testWalletOne.signMessage({ message });
    const verifyResponse = await fetch("/api/auth/siwe/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        message,
        signature,
      }),
    });
    if (!verifyResponse.ok) {
      await readJsonOrThrow(verifyResponse, "SIWE verify");
    }
    window.setTimeout(() => window.location.reload(), 250);
  }, []);

  const exchangeProviderToken = useCallback(async () => {
    const credential = await walletKit.getAccountCredential?.();
    if (!credential) {
      throw new Error("Privy did not return a credential");
    }
    const exchangePath = walletKit.accountUser
      ? "/v1/account/provider/exchange"
      : "/api/auth/aomi/provider/exchange";
    const response = await fetch(exchangePath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        provider: credential.provider,
        tokenKind: credential.tokenKind,
        providerToken: credential.providerToken,
      }),
    });
    const body = await readJsonOrThrow(response, "Privy provider exchange");
    pushLog(`provider exchange response: ${JSON.stringify(body)}`);
  }, [pushLog, walletKit]);

  const linkSecondTestWallet = useCallback(async () => {
    const account = createPortalAomi().account;
    const { nonce } = await account.getWalletLinkNonce({
      address: testWalletTwo.address,
      chainId: testChainId,
    });
    const message = buildWalletLinkMessage({
      address: testWalletTwo.address,
      chainId: testChainId,
      nonce,
      domain: window.location.host,
      uri: window.location.origin,
    });
    const signature = await testWalletTwo.signMessage({ message });
    const body = await account.linkWallet({
      family: "evm",
      address: testWalletTwo.address,
      chainId: testChainId,
      nonce,
      message,
      signature,
    });
    pushLog(`link second wallet response: ${JSON.stringify(body)}`);
  }, [pushLog]);

  return (
    <main className="h-screen overflow-auto bg-white p-6 type-row font-normal text-slate-950">
      <section className="mx-auto flex max-w-6xl flex-col gap-4">
        <header>
          <h1 className="type-title-page">Widget Auth E2E</h1>
          <p className="text-slate-600">
            Privy + account-backend harness for local verification.
          </p>
        </header>

        <div className="flex flex-wrap gap-2">
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("privy google login", async () => {
                await walletKit.connectSocial?.("google");
              })
            }
          >
            Privy Google Login
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("open account ui", async () => {
                await walletKit.openAccountUI?.({ family: "evm" });
              })
            }
          >
            Open Privy Account UI
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("refresh", async () => {
                await refreshAccount();
              })
            }
          >
            Refresh
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() => void run("test SIWE sign-in", signInWithTestWallet)}
          >
            Test SIWE Sign In
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("link second test wallet", linkSecondTestWallet)
            }
          >
            Link 2nd Test Wallet
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("exchange provider token", exchangeProviderToken)
            }
          >
            Exchange Privy Token
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("provider logout", async () => {
                await walletKit.disconnect?.({
                  family: "all",
                  providerSignOut: true,
                });
              })
            }
          >
            Provider Logout
          </button>
          <button
            className="rounded-control border px-3 py-2"
            disabled={!!pending}
            onClick={() =>
              void run("betterauth signout", async () => {
                await fetch("/api/auth/sign-out", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({}),
                });
              })
            }
          >
            BetterAuth Sign Out
          </button>
          <button
            className="rounded-control border border-red-300 px-3 py-2 text-red-700"
            disabled={!!pending}
            onClick={() =>
              void run("delete account", async () => {
                await walletKit.deleteAccount?.();
              })
            }
          >
            Delete Account
          </button>
        </div>

        {walletIds.length ? (
          <div className="flex flex-wrap gap-2">
            {walletIds.map((walletId) => (
              <button
                key={walletId}
                className="rounded-control border px-3 py-2"
                disabled={!!pending}
                onClick={() =>
                  void run(`unlink ${walletId}`, async () => {
                    await walletKit.unlinkLinkedWallet?.(walletId);
                  })
                }
              >
                Unlink {walletId.slice(0, 8)}
              </button>
            ))}
          </div>
        ) : null}

        {pending ? <div data-testid="pending">Pending: {pending}</div> : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <StateBlock title="Wallet Kit" value={summary} />
          <StateBlock title="Backend Account" value={accountSnapshot} />
        </div>

        <section>
          <h2 className="type-section-page mb-2">Log</h2>
          <pre className="min-h-24 overflow-auto rounded-card border bg-slate-50 p-3">
            {log.join("\n")}
          </pre>
        </section>
      </section>
    </main>
  );
}

async function readJsonOrThrow<T = unknown>(
  response: Response,
  label: string,
): Promise<T> {
  const text = await response.text();
  const body = text ? (JSON.parse(text) as T) : null;
  if (!response.ok) {
    throw new Error(`${label} failed: ${response.status} ${text}`);
  }
  return body as T;
}

function StateBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <section>
      <h2 className="type-section-page mb-2">{title}</h2>
      <pre className="max-h-[520px] overflow-auto rounded-card border bg-slate-50 p-3 type-meta">
        {JSON.stringify(value, null, 2)}
      </pre>
    </section>
  );
}
