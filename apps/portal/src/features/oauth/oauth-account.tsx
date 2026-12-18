import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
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
  AomiWalletKitContextProvider,
  LoadingPane,
  useAomiWalletKit,
  WalletSignInOptionsContext,
} from "@aomi-labs/widget/host-composition";
import { createPortalAomi } from "@/lib/portal-client";
import { beginGoogle, takeGoogle } from "./login-attempt";

const PrivyLogin = lazy(() => import("./privy-login"));
type Methods = { google_oauth?: boolean; email_auth?: boolean };
type Login = {
  method: "google" | "email" | "return";
  id?: string;
  startedAt: number;
};

function guestSession(account?: AccountGraphResponse) {
  return account?.guest && account.session?.carrier === "better_auth"
    ? account.session.betterAuthUserId
    : undefined;
}

class LoginBoundary extends Component<{
  children: ReactNode;
  onError: () => void;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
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
  const [client] = useState(() => createPortalAomi().account);
  const [account, setAccount] = useState<AccountGraphResponse>();
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string>();
  const [methods, setMethods] = useState<Methods | null>();
  const [login, setLogin] = useState<Login>();
  const active = useRef<Login | undefined>(undefined);
  const exchanging = useRef(false);
  const pending = useRef<ReturnType<typeof takeGoogle> | undefined>(undefined);
  const params = new URLSearchParams(query);
  const returning = params.get("aomi_login");
  const guestId = guestSession(account);
  const [restart, setRestart] = useState(false);
  const [revision, retry] = useState(0);

  useEffect(() => {
    let live = true;
    const timeout = window.setTimeout(() => {
      live = false;
      setFailed(true);
    }, 20_000);
    if (returning && pending.current === undefined)
      pending.current = takeGoogle(path, returning);
    void client
      .getAccount()
      .then((result) => {
        window.clearTimeout(timeout);
        if (!live) return;
        if (returning) {
          const saved = pending.current;
          if (
            !saved ||
            (result.user && !result.guest) ||
            saved.guestId !== guestSession(result)
          )
            return setRestart(true);
          const callback = new URLSearchParams(query);
          if (
            !appId ||
            callback.get("privy_oauth_provider") !== "google" ||
            !callback.get("privy_oauth_state") ||
            !callback.get("privy_oauth_code")
          ) {
            window.location.replace(`${path}?${saved.query}#login-cancelled`);
            return;
          }
          active.current = { method: "return", startedAt: performance.now() };
          setLogin(active.current);
        }
        setAccount(result);
      })
      .catch(() => {
        window.clearTimeout(timeout);
        if (live) setFailed(true);
      });
    return () => {
      window.clearTimeout(timeout);
      live = false;
      active.current = undefined;
    };
  }, [appId, client, path, query, returning, revision]);

  const signedOut = account && (!account.user || account.guest);
  useEffect(() => {
    if (!signedOut || !appId || returning) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      setMethods(null);
    }, 10_000);
    void fetch(
      `https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}`,
      {
        headers: { "privy-app-id": appId },
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const config: Methods = await response.json();
        if (!controller.signal.aborted) setMethods(config);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMethods(null);
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [appId, signedOut, returning]);

  function finish(attempt: Login, outcome: "verified" | "failed") {
    performance.measure?.(`oauth.login.${outcome}`, {
      start: attempt.startedAt,
    });
    active.current = undefined;
    exchanging.current = false;
    if (attempt.id) {
      takeGoogle(path, attempt.id);
      History.prototype.replaceState.call(
        history,
        history.state,
        "",
        `${path}?${query}`,
      );
    }
    setLogin(undefined);
  }

  function stop(
    attempt: Login,
    message = "Sign-in didn’t finish. Try again or choose another method.",
  ) {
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
    active.current = { method, id, startedAt: performance.now() };
    setLogin(active.current);
  }

  async function exchange(
    attempt: Login,
    subject: string,
    providerToken: string,
    tokenKind: string,
  ) {
    if (active.current !== attempt || exchanging.current) return;
    exchanging.current = true;
    try {
      const verify = async () => {
        const before = await client.getAccount();
        if (active.current !== attempt) return;
        if (
          (before.user && !before.guest) ||
          guestSession(before) !== guestId ||
          (pending.current && pending.current.expires <= Date.now())
        ) {
          finish(attempt, "failed");
          setRestart(true);
          return;
        }
        const result = await client.exchangeProviderCredential(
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
        const verified = await client.getAccount();
        if (active.current !== attempt) return;
        if (
          verified.guest ||
          verified.user?.id !== result.account.user.id ||
          !verified.linkedAccounts.some(
            (link) => link.provider === "privy" && link.subject === subject,
          )
        ) {
          if (verified.user && !verified.guest) {
            finish(attempt, "failed");
            setRestart(true);
            return;
          }
          stop(
            attempt,
            "Couldn’t verify this account. Check your cookies and try again.",
          );
          return;
        }
        finish(attempt, "verified");
        if (pending.current) {
          window.location.replace(
            `${path === "/oauth/authorize" ? "/api/auth/oauth2/authorize" : path}?${pending.current.query}`,
          );
          return;
        }
        setAccount(verified);
      };
      await withBrowserSessionTransition(() =>
        navigator.locks
          ? navigator.locks.request("aomi.oauth.login", verify)
          : verify(),
      );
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
      <p role="alert">
        This sign-in expired or your account changed. Start again from your app.
      </p>
    );
  async function refreshAccount() {
    setFailed(false);
    setMethods(undefined);
    setAccount(undefined);
    retry((n) => n + 1);
  }
  if (returning && failed)
    return <AomiButton onClick={refreshAccount}>Retry</AomiButton>;

  const options = [];
  if (methods === null)
    options.push({
      id: "retry",
      label: "Retry loading sign-in methods",
      connect: refreshAccount,
    });
  if (methods?.google_oauth === true)
    options.push({
      id: "google",
      label: "Continue with Google",
      connect: async () => start("google"),
    });
  if (methods?.email_auth === true)
    options.push({
      id: "email",
      label: "Continue with email",
      connect: async () => start("email"),
    });
  options.push({
    id: "wallet",
    label: "Use a wallet",
    connect: async () => openWallets(),
  });
  return (
    <>
      {login && appId && (
        <LoginBoundary onError={() => stop(login)}>
          <Suspense fallback={null}>
            <PrivyLogin
              appId={appId}
              method={login.method}
              onError={() => stop(login)}
              onCredential={(subject, token, kind) =>
                void exchange(login, subject, token, kind)
              }
            />
          </Suspense>
        </LoginBoundary>
      )}
      {returning || login ? (
        <LoadingPane label="Signing in" className="absolute inset-0" />
      ) : (
        <AomiWalletKitContextProvider
          value={{
            ...empty,
            accountStatus: failed
              ? "error"
              : !account || (signedOut && appId && methods === undefined)
                ? "loading"
                : "ready",
            accountUser: account?.guest
              ? undefined
              : (account?.user ?? undefined),
            accountGuest: account?.guest,
            accountGuestUserId: guestId,
            accountLinkedAccounts: account?.linkedAccounts,
            accountWallets: account?.wallets,
            accountError:
              error ??
              (typeof window !== "undefined" &&
              window.location.hash === "#login-cancelled"
                ? "Sign-in didn’t finish. Try again or choose another method."
                : undefined),
            refreshAccount,
            signOutAccount: async () => {
              await client.signOut();
              await refreshAccount();
            },
          }}
        >
          <WalletSignInOptionsContext.Provider
            value={options.map((option) => ({
              ...option,
              family: "multichain",
              kind: "social",
              status: "available",
            }))}
          >
            {children}
          </WalletSignInOptionsContext.Provider>
        </AomiWalletKitContextProvider>
      )}
    </>
  );
}
