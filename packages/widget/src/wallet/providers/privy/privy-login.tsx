"use client";

import { useEffect, useRef, useState } from "react";
import type { AomiAccountCredential } from "@/wallet/types";
import type { PrivySdk } from "./privy-sdk";

export type PrivyLoginProps = {
  /** `return` finishes a Google login that came back to this page. */
  method: "google" | "email" | "return";
  onLogin: (subject: string, credential: AomiAccountCredential) => void;
  onError: () => void;
};
type PrivyAuth = Pick<PrivySdk, "auth">;

/** Prefer Privy's signed identity token; an access token is the fallback. */
export async function privyCredential(
  identityToken: string | null | undefined,
  getAccessToken?: () => Promise<string | null>,
): Promise<AomiAccountCredential | null> {
  const identity = identityToken?.trim();
  const providerToken = identity || (await getAccessToken?.())?.trim();
  return providerToken
    ? {
        provider: "privy",
        tokenKind: identity ? "identity_token" : "access_token",
        providerToken,
      }
    : null;
}

/** Privy for one login only: no wallets are created and none are connected. */
export function PrivyAccountLogin({
  auth,
  appId,
  ...props
}: PrivyLoginProps & PrivyAuth & { appId: string }) {
  return (
    <auth.PrivyProvider
      appId={appId}
      config={{
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "off" },
        },
        externalWallets: { walletConnect: { enabled: false } },
      }}
    >
      <PrivyLogin auth={auth} {...props} />
    </auth.PrivyProvider>
  );
}

/**
 * One Google or email login. Google leaves for Google's own page; email opens
 * Privy's dialog. Mount it per attempt, inside a Privy provider.
 */
export function PrivyLogin({ auth, ...props }: PrivyLoginProps & PrivyAuth) {
  const { method, onError } = props;
  const { ready, authenticated, logout } = auth.usePrivy();
  const [clear, setClear] = useState(false);
  const clearing = useRef(false);
  const fail = useRef(onError);
  fail.current = onError;
  // Once its dialog is open, an email login may take as long as it needs.
  const limited = method !== "email" || !clear;
  useEffect(() => {
    if (!limited) return;
    const timer = window.setTimeout(
      () => fail.current(),
      ready ? 30_000 : 15_000,
    );
    return () => window.clearTimeout(timer);
  }, [ready, limited]);
  useEffect(() => {
    if (!ready || clear || clearing.current) return;
    // An old SDK session must not choose the account, and Privy would link a
    // returning Google login to it instead of signing in.
    if (!authenticated) setClear(true);
    else if (method === "return") fail.current();
    else {
      // Privy reports the logout early, and its last step closes any dialog.
      clearing.current = true;
      void logout().then(
        () => setClear(true),
        () => fail.current(),
      );
    }
  }, [ready, clear, authenticated, method, logout]);
  return clear ? <Attempt auth={auth} {...props} /> : null;
}

function Attempt({
  auth,
  method,
  onLogin,
  onError,
}: PrivyLoginProps & PrivyAuth) {
  const { getAccessToken } = auth.usePrivy();
  const { identityToken } = auth.useIdentityToken();
  const [subject, setSubject] = useState<string>();
  const started = useRef(false);
  const delivered = useRef(false);
  const latest = useRef({ onLogin, onError });
  latest.current = { onLogin, onError };
  const callbacks = {
    onComplete: (login: {
      user: { id: string };
      wasAlreadyAuthenticated: boolean;
    }) => {
      if (!login.wasAlreadyAuthenticated) setSubject(login.user.id);
    },
    onError: () => latest.current.onError(),
  };
  const { login } = auth.useLogin(method === "email" ? callbacks : undefined);
  const { initOAuth, state } = auth.useLoginWithOAuth(
    method === "email" ? undefined : callbacks,
  );
  useEffect(() => {
    if (method === "return" || started.current) return;
    started.current = true;
    if (method === "email") login({ loginMethods: ["email"] });
    else
      void initOAuth({ provider: "google" }).catch(() =>
        latest.current.onError(),
      );
  }, [method, login, initOAuth]);
  // A callback with the wrong state fails here without calling onError.
  const refused = method === "return" && state.status === "error";
  useEffect(() => {
    if (refused) latest.current.onError();
  }, [refused]);
  // Privy publishes the tokens with the login, so the next render has them.
  useEffect(() => {
    if (!subject || delivered.current) return;
    delivered.current = true;
    void privyCredential(identityToken, getAccessToken).then(
      (credential) =>
        credential
          ? latest.current.onLogin(subject, credential)
          : latest.current.onError(),
      () => latest.current.onError(),
    );
  }, [subject, identityToken, getAccessToken]);
  return null;
}
