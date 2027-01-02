"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PrivyAccessTokenHook } from "./privy-auth";
import { PrivyLogin, type PrivyLoginProps } from "./privy-login";
import { privySdk } from "./privy-sdk";

// Only a host's own rows need these, so other hosts never load them.
const LoadingPane = lazy(() =>
  import("@/ui/aomi/loading-pane").then((module) => ({
    default: module.LoadingPane,
  })),
);
const openPicker = () =>
  void import("@/wallet/picker/wallet-picker-context").then((module) =>
    module.requestWalletPickerOpen(),
  );

const GOOGLE_KEY = "aomi.privy.google";
const GOOGLE_MS = 10 * 60_000;
const SETTLE_MS = 15_000;
const CALLBACK = [
  "privy_oauth_code",
  "privy_oauth_state",
  "privy_oauth_provider",
];

/** Only a Google login this tab started, once and in time, may finish here. */
function takeGoogleReturn(): "return" | "failed" | undefined {
  let expires: number;
  try {
    expires = Number(sessionStorage.getItem(GOOGLE_KEY));
    sessionStorage.removeItem(GOOGLE_KEY);
  } catch {
    return;
  }
  if (!expires) return;
  const url = new URL(window.location.href);
  const back = CALLBACK.every((name) => url.searchParams.get(name));
  if (expires > Date.now()) return back ? "return" : "failed";
  if (!back) return;
  for (const name of CALLBACK) url.searchParams.delete(name);
  window.history.replaceState(window.history.state, "", url);
  return "failed";
}

/**
 * The host's "Continue with Google" and "Continue with email". Idle unless a
 * host names one of them, so other hosts keep Privy's own dialog untouched.
 */
export function usePrivyMethodLogin(privy: PrivyAccessTokenHook) {
  const { auth } = privySdk();
  const [step, setStep] = useState<
    PrivyLoginProps["method"] | "wallets" | "account"
  >();
  const [error, setError] = useState<string>();
  const fail = useCallback(() => {
    setStep(undefined);
    setError("Sign-in didn’t finish. Try again or choose another method.");
    openPicker();
  }, []);
  useEffect(() => {
    const result = takeGoogleReturn();
    if (result === "return") setStep(result);
    else if (result) fail();
  }, [fail]);
  useEffect(() => {
    if (step !== "wallets" && step !== "account") return;
    const timer = window.setTimeout(
      () => setStep(step === "wallets" ? "account" : undefined),
      SETTLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [step]);

  const start = useCallback((method: "google" | "email") => {
    if (method === "google")
      sessionStorage.setItem(GOOGLE_KEY, String(Date.now() + GOOGLE_MS));
    setError(undefined);
    setStep(method);
  }, []);
  const settle = useCallback(
    () => setStep((current) => (current === "account" ? undefined : current)),
    [],
  );

  const google = step === "google" || step === "return";
  return {
    start,
    settle,
    error,
    /** Google came back, but its session or wallets are not ready to use. */
    finishing: step === "return" || step === "wallets",
    element: (
      <>
        {google || step === "email" ? (
          <PrivyLogin
            key={step}
            auth={auth}
            method={step}
            onLogin={() => setStep(google ? "wallets" : undefined)}
            onError={() => {
              if (!google) return setStep(undefined);
              sessionStorage.removeItem(GOOGLE_KEY);
              fail();
            }}
          />
        ) : null}
        {step === "wallets" ? (
          <CreateWallets
            privy={privy}
            // A wallet that took too long must not cover the page again.
            onDone={() =>
              setStep((current) =>
                current === "wallets" ? "account" : current,
              )
            }
          />
        ) : null}
        {step === "return" || step === "wallets" || step === "account" ? (
          <div className="bg-aomi-bg fixed inset-0 z-50 flex">
            <Suspense fallback={null}>
              <LoadingPane label="Signing in" />
            </Suspense>
          </div>
        ) : null}
      </>
    ),
  };
}

/** Privy creates embedded wallets only in its own dialog, which Google skips. */
function CreateWallets({
  privy,
  onDone,
}: {
  privy: PrivyAccessTokenHook;
  onDone: () => void;
}) {
  const { auth, solana } = privySdk();
  const create = {
    ethereum: auth.useCreateWallet().createWallet,
    solana: solana.useSolanaWallets().createWallet,
  };
  const started = useRef(false);
  const user = privy.authenticated ? privy.user : null;
  useEffect(() => {
    if (!user || started.current) return;
    started.current = true;
    void (async () => {
      for (const chain of ["ethereum", "solana"] as const) {
        const exists = user.linkedAccounts.some(
          (account) =>
            account.type === "wallet" &&
            account.chainType === chain &&
            !account.imported &&
            account.walletClientType?.startsWith("privy"),
        );
        // The account works without it, and the next login tries again.
        if (!exists)
          await create[chain]().catch(() =>
            console.warn(`[aomi] Privy could not create a ${chain} wallet.`),
          );
      }
      onDone();
    })();
  }, [user]);
  return null;
}
