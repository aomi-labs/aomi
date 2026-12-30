import { SignInOptions } from "@/components/providers/sign-in-options";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AccountGraphApiError,
  withBrowserSessionTransition,
  type AccountGraphResponse,
} from "@aomi-labs/client";
import {
  AomiButton,
  AomiSheet,
  AomiWalletKitContextProvider,
  LoadingPane,
  Notice,
  SheetHeader,
  sheetBody,
  useAomiWalletKit,
} from "@aomi-labs/widget/host-composition";
import { CatchBoundary } from "@tanstack/react-router";
import { createPortalAomi } from "@/lib/portal-client";

const GOOGLE_KEY = "aomi.oauth.google";
const cancelled = "Sign-in didn’t finish. Try again or choose another method.";
const PrivyLogin = lazy(() => import("./privy-login"));
type Methods = { google_oauth?: boolean; email_auth?: boolean };
type PendingGoogle = {
  id: string;
  path: string;
  query: string;
  expires: number;
  guestId?: string;
};
type Login = {
  method: "google" | "email" | "return";
  id?: string;
  startedAt: number;
  controller: AbortController;
};

const newLogin = (method: Login["method"], id?: string): Login => ({
  method,
  id,
  startedAt: performance.now(),
  controller: new AbortController(),
});

const guestSession = (account?: AccountGraphResponse | null) =>
  account?.guest && account.session?.carrier === "better_auth"
    ? account.session.betterAuthUserId
    : undefined;

const replaceUrl = (url: string) =>
  History.prototype.replaceState.call(history, history.state, "", url);

export function beginGoogle(path: string, query: string, guestId?: string) {
  const id = crypto.randomUUID();
  const exp = Number(new URLSearchParams(query).get("exp"));
  const expires = Math.min(
    Date.now() + 10 * 60_000,
    exp ? exp * 1000 : Infinity,
  );
  if (expires <= Date.now()) throw new Error("Request expired");
  sessionStorage.setItem(
    GOOGLE_KEY,
    JSON.stringify({ id, path, query, expires, guestId }),
  );
  // Privy sends the current URL as its return address; only the nonce leaves Portal.
  try {
    replaceUrl(`${path}?aomi_login=${id}`);
  } catch (error) {
    sessionStorage.removeItem(GOOGLE_KEY);
    throw error;
  }
  return id;
}

export function takeGoogle(path: string, id: string): PendingGoogle | null {
  try {
    const pending: PendingGoogle | null = JSON.parse(
      sessionStorage.getItem(GOOGLE_KEY) ?? "null",
    );
    if (!pending || pending.id !== id || pending.path !== path) return null;
    sessionStorage.removeItem(GOOGLE_KEY);
    return pending.expires > Date.now() &&
      typeof pending.query === "string" &&
      new URLSearchParams(pending.query).get("client_id")
      ? pending
      : null;
  } catch {
    return null;
  }
}

/** Only a cookie read can open review. A provider login never enters Add mode. */
export function OAuthAccount({
  appId,
  path,
  query,
  children,
  openWallets,
}: {
  appId: string;
  path: string;
  query: string;
  children: ReactNode;
  openWallets: () => void;
}) {
  const empty = useAomiWalletKit();
  const [account, setAccount] = useState<AccountGraphResponse | null>();
  const [error, setError] = useState<string>();
  const [methods, setMethods] = useState<Methods | null>();
  const [login, setLogin] = useState<Login>();
  const params = useMemo(() => new URLSearchParams(query), [query]);
  const [restart, setRestart] = useState(() => {
    const exp = params.get("exp");
    return exp !== null && Number(exp) * 1000 <= Date.now();
  });
  const [revision, retry] = useState(0);
  const active = useRef<Login | undefined>(undefined);
  const pending = useRef<PendingGoogle | null | undefined>(undefined);
  const returning = params.get("aomi_login");
  const guestId = guestSession(account);

  useEffect(() => {
    if (restart) return;
    const controller = new AbortController();
    const { signal } = controller;
    if (returning && pending.current === undefined)
      pending.current = takeGoogle(path, returning);
    void createPortalAomi(
      AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    )
      .account.getAccount()
      .then(async (result) => {
        if (signal.aborted) return;
        if (returning) {
          const saved = pending.current;
          if (
            !saved ||
            (result.user && !result.guest) ||
            saved.guestId !== guestSession(result)
          )
            return setRestart(true);
          if (
            !appId ||
            params.get("privy_oauth_provider") !== "google" ||
            !params.get("privy_oauth_state") ||
            !params.get("privy_oauth_code")
          ) {
            window.location.replace(`${path}?${saved.query}#login-cancelled`);
            return;
          }
          setLogin((active.current = newLogin("return")));
        } else if (appId && (!result.user || result.guest)) {
          const config: Methods | null = await fetch(
            `https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}`,
            {
              headers: { "privy-app-id": appId },
              referrerPolicy: "no-referrer",
              signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
            },
          )
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => null);
          if (signal.aborted) return;
          setMethods(config);
        }
        setAccount(result);
      })
      .catch(() => {
        if (!signal.aborted) setAccount(null);
      });
    return () => {
      controller.abort();
      active.current?.controller.abort();
      active.current = undefined;
    };
  }, [appId, path, params, restart, returning, revision]);

  function finish(attempt: Login, outcome: "verified" | "failed") {
    attempt.controller.abort();
    performance.measure?.(`oauth.login.${outcome}`, {
      start: attempt.startedAt,
    });
    active.current = undefined;
    if (attempt.id) {
      takeGoogle(path, attempt.id);
      replaceUrl(`${path}?${query}`);
    }
    setLogin(undefined);
  }

  function stop(attempt: Login, message = cancelled) {
    if (active.current !== attempt) return;
    finish(attempt, "failed");
    if (pending.current) {
      window.location.replace(
        `${path}?${pending.current.query}#login-cancelled`,
      );
      return;
    }
    setError(message);
  }

  const timeout = useEffectEvent(stop);
  useEffect(() => {
    if (!login) return;
    const timer = window.setTimeout(
      () => timeout(login),
      login.method === "email" ? 300_000 : 30_000,
    );
    return () => window.clearTimeout(timer);
  }, [login]);

  function start(method: "google" | "email") {
    if (active.current) return;
    let id: string | undefined;
    if (method === "google") {
      try {
        id = beginGoogle(path, query, guestId);
      } catch {
        throw new Error(
          "Google sign-in needs tab storage and a current request. Try another method.",
        );
      }
    }
    setError(undefined);
    setLogin((active.current = newLogin(method, id)));
  }

  async function exchange(
    attempt: Login,
    subject: string,
    providerToken: string,
    tokenKind: string,
  ) {
    if (active.current !== attempt) return;
    const failRestart = () => {
      finish(attempt, "failed");
      setRestart(true);
    };
    try {
      const { signal } = attempt.controller;
      const session = createPortalAomi(signal).account;
      const verify = async () => {
        const before = await session.getAccount();
        if (active.current !== attempt) return;
        if (
          (before.user && !before.guest) ||
          guestSession(before) !== guestId ||
          (pending.current && pending.current.expires <= Date.now())
        )
          return failRestart();
        const result = await session.exchangeProviderCredential(
          {
            provider: "privy",
            providerToken,
            tokenKind,
            expectedSubject: subject,
          },
          { newSession: true },
        );
        if (result.status !== "linked" || !result.account?.user)
          throw new Error();
        const verified = await session.getAccount();
        if (active.current !== attempt) return;
        if (verified.guest || !verified.user)
          return stop(
            attempt,
            "Couldn’t verify this account. Check your cookies and try again.",
          );
        if (
          verified.user.id !== result.account.user.id ||
          !verified.linkedAccounts.some(
            (link) => link.provider === "privy" && link.subject === subject,
          )
        )
          return failRestart();
        finish(attempt, "verified");
        if (pending.current) {
          window.location.replace(
            `${path === "/oauth/authorize" ? "/api/auth/oauth2/authorize" : path}?${pending.current.query}`,
          );
          return;
        }
        setAccount(verified);
      };
      await withBrowserSessionTransition(async () => {
        if (navigator.locks)
          await navigator.locks.request("aomi.oauth.login", { signal }, verify);
        else await verify();
      });
    } catch (cause) {
      stop(
        attempt,
        cause instanceof AccountGraphApiError && cause.status === 409
          ? "This sign-in matches another account. Use your original sign-in method."
          : undefined,
      );
    }
  }

  if (restart || (!returning && !params.get("client_id")))
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader
          title="This sign-in ended"
          onClose={() => window.close()}
        />
        <div className={sheetBody}>
          <Notice>
            It expired or your account changed. Start again from your app.
          </Notice>
          <AomiButton onClick={() => window.close()}>Close window</AomiButton>
        </div>
      </AomiSheet>
    );
  async function refreshAccount() {
    setMethods(undefined);
    setAccount(undefined);
    retry((n) => n + 1);
  }
  if (returning && account === null)
    return <AomiButton onClick={refreshAccount}>Retry</AomiButton>;
  const loading = (
    <LoadingPane label="Signing in" className="absolute inset-0" />
  );
  if (login) {
    const cancel = () => stop(login);
    return (
      <CatchBoundary
        getResetKey={() => login}
        onCatch={cancel}
        errorComponent={() => null}
      >
        {loading}
        <Suspense fallback={null}>
          <PrivyLogin
            appId={appId}
            method={login.method}
            onError={cancel}
            onCredential={(subject, token, kind) =>
              void exchange(login, subject, token, kind)
            }
          />
        </Suspense>
      </CatchBoundary>
    );
  }
  if (returning || account === undefined) return loading;

  return (
    <AomiWalletKitContextProvider
      value={{
        ...empty,
        accountStatus: account ? "ready" : "error",
        accountUser: account?.guest ? undefined : (account?.user ?? undefined),
        accountGuest: account?.guest,
        accountGuestUserId: guestId,
        accountLinkedAccounts: account?.linkedAccounts,
        accountWallets: account?.wallets,
        accountError:
          error ??
          (typeof window !== "undefined" &&
          window.location.hash === "#login-cancelled"
            ? cancelled
            : undefined),
        refreshAccount,
        signOutAccount: async () => {
          await createPortalAomi().account.signOut();
          await refreshAccount();
        },
      }}
    >
      <SignInOptions
        google={
          methods?.google_oauth === true ? () => start("google") : undefined
        }
        email={methods?.email_auth === true ? () => start("email") : undefined}
        retry={methods === null ? refreshAccount : undefined}
        wallet={openWallets}
      >
        {children}
      </SignInOptions>
    </AomiWalletKitContextProvider>
  );
}
