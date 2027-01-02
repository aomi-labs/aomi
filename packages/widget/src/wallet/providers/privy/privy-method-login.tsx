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

/** Privy's hook runs any callback in the URL, even beside a new login. */
function clearCallback() {
  const url = new URL(window.location.href);
  if (!CALLBACK.some((name) => url.searchParams.has(name))) return;
  for (const name of CALLBACK) url.searchParams.delete(name);
  window.history.replaceState(window.history.state, "", url);
}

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
  const params = new URLSearchParams(window.location.search);
  const back = CALLBACK.every((name) => params.get(name));
  if (expires > Date.now()) return back ? "return" : "failed";
  return back ? "failed" : undefined;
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
  /** The Privy user whose missing wallets are being created. */
  const [creating, setCreating] = useState<string>();
  const [lateWallets, setLateWallets] = useState<string>();
  const clearError = useCallback(() => setError(undefined), []);
  const fail = useCallback(() => {
    clearCallback();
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
    clearCallback();
    setError(undefined);
    setCreating(undefined);
    setLateWallets(undefined);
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
    clearError,
    /** The Privy user who got a wallet after their account was exchanged. */
    lateWallets,
    /** Google came back, but its session or wallets are not ready to use. */
    finishing: step === "return" || step === "wallets",
    element: (
      <>
        {google || step === "email" ? (
          <PrivyLogin
            key={step}
            auth={auth}
            method={step}
            onLogin={(subject) => {
              setStep(google ? "wallets" : undefined);
              if (google) setCreating(subject);
            }}
            onError={() => {
              if (!google) return setStep(undefined);
              sessionStorage.removeItem(GOOGLE_KEY);
              fail();
            }}
          />
        ) : null}
        {creating ? (
          <CreateWallets
            key={creating}
            privy={privy}
            subject={creating}
            // A wallet that took too long must not cover the page again.
            onDone={(created) => {
              setCreating((now) => (now === creating ? undefined : now));
              if (step === "wallets") setStep("account");
              else if (created) setLateWallets(creating);
            }}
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

/**
 * Privy creates embedded wallets only in its own dialog, which Google skips.
 * Its create functions see the wallet frame only as it was when they rendered,
 * and wait for one that is not there yet only once. So start when the frame is
 * ready, and call the functions from the newest render.
 */
function CreateWallets({
  privy,
  subject,
  onDone,
}: {
  privy: PrivyAccessTokenHook;
  subject: string;
  onDone: (created: boolean) => void;
}) {
  const { auth, solana } = privySdk();
  const { createWallet: createEthereum } = auth.useCreateWallet();
  const { createWallet: createSolana, ready } = solana.useSolanaWallets();
  const user =
    privy.authenticated && privy.user?.id === subject ? privy.user : null;
  const latest = useRef({ user, createEthereum, createSolana, onDone });
  latest.current = { user, createEthereum, createSolana, onDone };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (!user || !ready || started.current) return;
    started.current = true;
    void (async () => {
      let created = false;
      for (const chain of ["ethereum", "solana"] as const) {
        const { user, createEthereum, createSolana } = latest.current;
        // Signed out or switched: never create a wallet for someone else.
        if (!user || !mounted.current) break;
        const exists = user.linkedAccounts.some(
          (account) =>
            account.type === "wallet" &&
            account.chainType === chain &&
            !account.imported &&
            account.walletClientType?.startsWith("privy"),
        );
        if (exists) continue;
        try {
          await (chain === "ethereum" ? createEthereum() : createSolana());
          created = true;
        } catch {
          // The account works without it, and the next login tries again.
          console.warn(`[aomi] Privy could not create a ${chain} wallet.`);
        }
      }
      latest.current.onDone(created);
    })();
  }, [user, ready]);
  return null;
}
