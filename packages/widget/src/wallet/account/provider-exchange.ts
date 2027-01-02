"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSheetChannel } from "../picker/picker-context";
import { useWidgetStorage } from "@/lib/widget-storage";
import type { AuthRuntime } from "../composer/types";
import {
  AccountGraphApiError,
  withBrowserSessionTransition,
  type AomiAccount,
} from "@aomi-labs/client";
import {
  mergeOfferFrom,
  type AccountConflict,
  type AccountRuntime,
  type AomiBackendAccountResponse,
} from "./types";
import { exchangeProviderSession, hasLogin } from "./exchange-session";

const FAILED_EXCHANGE_RETRY_MS = 30_000;
const LINK_INTENT_MS = 5 * 60_000;

type LinkIntent = {
  accountId: string;
  provider: string;
  instanceId?: string;
  expiresAt: number;
};

// Session storage keeps the intent across a login that leaves the page
// (an OAuth redirect) and returns.
function readLinkIntent(key: string): LinkIntent | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as LinkIntent) : null;
  } catch {
    return null;
  }
}

function writeLinkIntent(key: string, intent: LinkIntent | null) {
  try {
    if (intent) sessionStorage.setItem(key, JSON.stringify(intent));
    else sessionStorage.removeItem(key);
  } catch {
    // Storage can be unavailable; the click still works within this page.
  }
}

const signedInAs = (
  auth: Pick<AuthRuntime, "provider" | "instanceId" | "subject">,
) => JSON.stringify([auth.provider, auth.instanceId, auth.subject]);

const attemptFor = (
  account: AomiBackendAccountResponse | null,
  auth: AuthRuntime,
) =>
  `${account?.user && !account.guest ? "link" : "session"}:${account?.user?.id ?? "new"}:${signedInAs(auth)}`;

/**
 * Turn a host sign-in (Privy) into an Aomi account session: link the
 * provider to the current account after an explicit login, or create one.
 * Restored SDK sessions never add a login to an existing account. Each
 * login is tried once; a failure waits 30 seconds before it is tried again,
 * and a credential the user signed out of is not used again.
 */
export function useProviderCredentialExchange(input: {
  enabled: boolean;
  auth: AuthRuntime;
  status: AccountRuntime["status"];
  account: AomiBackendAccountResponse | null;
  accountClient: Pick<AomiAccount, "getAccount" | "exchangeProviderCredential">;
  onAccount: (account: AomiBackendAccountResponse) => void;
  onFailure: () => void;
}) {
  const { enabled, auth, status, account, accountClient } = input;
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState<AccountConflict>();
  const channel = useSheetChannel();
  const afterLogin = useRef<((id: string) => void) | undefined>(undefined);
  const signedOutSubject = useRef<string | null>(null);
  const previousUser = useRef<boolean | undefined>(undefined);
  const [resume, setResume] = useState(0);
  const inFlight = useRef<string | null>(null);
  const [sessionBusy, setSessionBusy] = useState(false);
  const exchanged = useRef<string | null>(null);
  const failed = useRef<{
    attempt: string;
    at: number;
    staleTokenTail?: string;
  } | null>(null);
  const linkKey = useWidgetStorage()
    .withPrincipal(JSON.stringify([auth.provider, auth.instanceId]))
    .key("providerLinkIntent");
  const pendingLink = useRef<LinkIntent | null | undefined>(undefined);
  if (pendingLink.current === undefined)
    pendingLink.current = readLinkIntent(linkKey);
  const setPendingLink = useCallback(
    (intent: LinkIntent | null) => {
      pendingLink.current = intent;
      writeLinkIntent(linkKey, intent);
    },
    [linkKey],
  );
  const latest = useRef(input);
  latest.current = input;

  useEffect(
    () => () => {
      inFlight.current = null;
    },
    [],
  );

  const loginProvider = useCallback(
    async (reason: string, step?: string) => {
      const current = latest.current;
      const confirm = channel?.providerLogin;
      if (channel) channel.providerLogin = undefined;
      afterLogin.current = undefined;
      if (!current.auth.login)
        throw new Error("Wallet provider sign-in is not ready.");
      // A newly selected provider may still be loading the browser account.
      const target =
        current.enabled && current.status === "loading"
          ? await current.accountClient.getAccount()
          : current.account;
      if (target?.guest && confirm) {
        afterLogin.current = (id) => {
          const { auth, account } = latest.current;
          if (
            auth.provider === current.auth.provider &&
            auth.instanceId === current.auth.instanceId &&
            account?.guest &&
            account.user?.id === target.user?.id
          )
            confirm(id);
        };
      }
      const intent =
        target?.user && !target.guest
          ? {
              accountId: target.user.id,
              provider: current.auth.provider,
              instanceId: current.auth.instanceId,
              expiresAt: Date.now() + LINK_INTENT_MS,
            }
          : null;
      const resumeSession =
        !intent &&
        current.auth.status === "authenticated" &&
        (signedOutSubject.current === signedInAs(current.auth) ||
          failed.current?.attempt === attemptFor(target, current.auth));
      signedOutSubject.current = null;
      setPendingLink(intent);
      current.auth.clearError?.();
      exchanged.current = null;
      failed.current = null;
      // Privy is already signed in after another tab dropped only the cookie.
      // Its login modal is a no-op, so explicitly resume the exchange.
      if (resumeSession) {
        setResume((value) => value + 1);
        return;
      }
      try {
        if (step === undefined) await current.auth.login(reason);
        else await current.auth.login(reason, step);
      } catch (cause) {
        afterLogin.current = undefined;
        if (pendingLink.current === intent) setPendingLink(null);
        throw cause;
      }
    },
    [channel, setPendingLink],
  );

  // Dismissing a provider's own modal cancels the purpose of that login.
  const modalOpen = useRef(auth.modalOpen);
  useEffect(() => {
    if (modalOpen.current && !auth.modalOpen && auth.status !== "authenticated")
      afterLogin.current = undefined;
    modalOpen.current = auth.modalOpen;
  }, [auth.modalOpen, auth.status]);

  const reset = useCallback(() => {
    inFlight.current = null;
    exchanged.current = null;
    failed.current = null;
    setError(undefined);
    setConflict(undefined);
  }, []);

  useEffect(() => {
    if (auth.status === "authenticated") return;
    if (auth.status === "unauthenticated") signedOutSubject.current = null;
    reset();
  }, [auth.status, auth.subject, reset]);

  useEffect(() => {
    // A cookie logout in another tab must survive provider token rotation.
    if (enabled && status === "ready") {
      const signedIn = Boolean(account?.user && !account.guest);
      if (
        previousUser.current &&
        !signedIn &&
        auth.status === "authenticated"
      ) {
        signedOutSubject.current = signedInAs(auth);
        reset();
      }
      // A signed-out page got an account, by any login. One restored on load
      // keeps the error of a login that just came back to it.
      if (previousUser.current === false && signedIn) auth.clearError?.();
      previousUser.current = signedIn;
    }
    // Wait for the account: while it loads, a signed-in browser looks signed
    // out and the exchange would replace its session.
    if (!enabled || status !== "ready" || auth.status !== "authenticated")
      return;
    if (!auth.getCredential || sessionBusy) return;
    const { subject } = auth;
    if (!subject) return;
    let cancelled = false;
    void (async () => {
      // Privy can report a subject before its token is readable, without
      // another render. Only retry that read, never the exchange request.
      const hasAccount = Boolean(account?.user) && account?.guest !== true;
      const confirm = afterLogin.current;
      let credential = await auth.getCredential?.().catch(() => null);
      for (const delay of [250, 500, 1000, 2000, 4000]) {
        if (credential || cancelled || hasAccount || auth.provider !== "privy")
          break;
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (cancelled || signedOutSubject.current === signedInAs(auth)) return;
        credential = await auth.getCredential?.().catch(() => null);
      }
      if (!credential || credential.provider !== auth.provider || cancelled)
        return;
      if (
        (!account?.user || account.guest) &&
        signedOutSubject.current === signedInAs(auth)
      )
        return;
      // One attempt per login, not per token: Privy hands over an access
      // token and then an identity token for the same login, and a second
      // exchange would mint a second merge offer for the same account.
      const attempt = attemptFor(account, auth);

      if (
        inFlight.current === attempt ||
        exchanged.current === attempt ||
        (failed.current?.attempt === attempt &&
          Date.now() - failed.current.at < FAILED_EXCHANGE_RETRY_MS &&
          (failed.current.staleTokenTail === undefined ||
            failed.current.staleTokenTail ===
              credential.providerToken.slice(-32)))
      )
        return;
      const intent = pendingLink.current;
      const explicitLink = Boolean(
        intent &&
        intent.accountId === account?.user?.id &&
        intent.provider === auth.provider &&
        intent.instanceId === auth.instanceId &&
        intent.expiresAt > Date.now(),
      );
      if (!explicitLink) setPendingLink(null);
      if (hasAccount && account) {
        if (hasLogin(account, auth.provider, subject)) {
          exchanged.current = attempt;
          return;
        }
        // SDK restore is not permission to add someone else's login.
        if (!explicitLink) {
          exchanged.current = attempt;
          await auth.logout?.().catch(() => undefined);
          return;
        }
      }
      setPendingLink(null);
      inFlight.current = attempt;
      if (!hasAccount) setSessionBusy(true);
      // Token refreshes can change the auth object during a request. Only
      // the same subject and the same original account can finish it.
      const current = () =>
        inFlight.current === attempt &&
        latest.current.enabled &&
        latest.current.accountClient === accountClient &&
        latest.current.auth.status === "authenticated" &&
        signedInAs(latest.current.auth) === signedInAs(auth) &&
        latest.current.account?.user?.id === account?.user?.id &&
        latest.current.account?.guest === account?.guest;
      try {
        setError(undefined);
        setConflict(undefined);
        const exchange = () =>
          exchangeProviderSession(accountClient, credential, {
            subject,
            linkAccountId: hasAccount ? account?.user?.id : undefined,
            current,
          });
        const verified = hasAccount
          ? await exchange()
          : await withBrowserSessionTransition(exchange);
        if (!verified || !current()) return;
        if (typeof verified === "string" || !verified.user)
          throw new Error("Invalid provider session");
        exchanged.current = attempt;
        if (!hasAccount && confirm && afterLogin.current === confirm) {
          afterLogin.current = undefined;
          confirm(verified.user.id);
        }
        latest.current.onAccount(verified);
      } catch (cause) {
        if (!current()) return;
        afterLogin.current = undefined;
        const mergeOffer = mergeOfferFrom(cause);
        if (mergeOffer) {
          // The merge sheet answers this; don't offer it again on every refresh.
          exchanged.current = attempt;
          // Keep the click's intent: once merged, the login may still need
          // linking, or another account may hold the rest of it.
          if (explicitLink && intent) setPendingLink(intent);
          setConflict({
            code: "already_linked_to_another_account",
            signalType: null,
            provider: auth.provider,
            mergeOffer,
          });
          return;
        }
        // The SDK may publish the new subject before its token. Only back
        // off that stale credential, keeping the subject check on every retry.
        const stale =
          cause instanceof AccountGraphApiError &&
          cause.status === 409 &&
          cause.message === "provider_session_changed";
        failed.current = {
          attempt,
          at: Date.now(),
          staleTokenTail: stale
            ? credential.providerToken.slice(-32)
            : undefined,
        };
        if (
          cause instanceof AccountGraphApiError &&
          cause.status === 409 &&
          cause.code === "already_linked_to_another_account"
        ) {
          const signal = (cause.body as { signalType?: unknown } | undefined)
            ?.signalType;
          const signalType =
            signal === "wallet" || signal === "identity" || signal === "email"
              ? signal
              : null;
          const method =
            signalType === "identity"
              ? "sign-in method"
              : (signalType ?? "login");
          setError(`This ${method} already signs in to another Aomi account.`);
          setConflict({
            code: "already_linked_to_another_account",
            signalType,
            provider: auth.provider,
          });
        } else {
          setConflict(undefined);
          setError("Aomi sign-in failed. Try again.");
        }
        latest.current.onFailure();
      } finally {
        if (inFlight.current === attempt) inFlight.current = null;
        if (!hasAccount) setSessionBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    account?.guest,
    account?.user,
    account?.linkedAccounts,
    accountClient,
    auth,
    enabled,
    sessionBusy,
    resume,
    reset,
    status,
  ]);

  // The account already has this login, so no exchange would run again. Linking
  // it once more to the same account lets the server add the late wallets.
  const syncedWallets = useRef(false);
  useEffect(() => {
    const accountId = account?.guest ? undefined : account?.user?.id;
    const { subject } = auth;
    if (!auth.lateWallets) syncedWallets.current = false;
    if (
      !auth.lateWallets ||
      syncedWallets.current ||
      !enabled ||
      status !== "ready" ||
      auth.status !== "authenticated" ||
      !account ||
      !accountId ||
      !subject ||
      !hasLogin(account, auth.provider, subject)
    )
      return;
    syncedWallets.current = true;
    const current = () =>
      latest.current.enabled &&
      latest.current.accountClient === accountClient &&
      latest.current.auth.status === "authenticated" &&
      signedInAs(latest.current.auth) === signedInAs(auth) &&
      latest.current.account?.user?.id === accountId;
    void (async () => {
      const credential = await auth.getCredential?.();
      if (!credential || credential.provider !== auth.provider) return;
      const verified = await exchangeProviderSession(
        accountClient,
        credential,
        { subject, linkAccountId: accountId, current },
      );
      if (verified && typeof verified !== "string" && current())
        latest.current.onAccount(verified);
    })().catch(() =>
      console.warn("[aomi] A new wallet was not added to the account yet."),
    );
  }, [account, accountClient, auth, enabled, status]);

  /** Forget exchange state; the current host credential is not used again. */
  const forgetCredential = useCallback(async () => {
    setPendingLink(null);
    if (auth.status === "authenticated")
      signedOutSubject.current = signedInAs(auth);
    reset();
  }, [auth, reset]);

  return {
    error: error ?? auth.error,
    conflict,
    forgetCredential,
    resumeAfterMerge: reset,
    loginProvider: auth.login ? loginProvider : undefined,
  };
}
