import { useEffect, useRef } from "react";
import {
  PrivyProvider,
  getIdentityToken,
  useLogin,
  useLoginWithOAuth,
  usePrivy,
} from "@privy-io/react-auth";

type LoginProps = {
  method: "google" | "email" | "return";
  onCredential: (
    subject: string,
    token: string,
    kind: "access_token" | "identity_token",
  ) => void;
  onError: () => void;
};

export default function PrivyLogin({
  appId,
  ...props
}: LoginProps & { appId: string }) {
  return (
    <PrivyProvider
      appId={appId}
      config={{
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "off" },
        },
        externalWallets: { walletConnect: { enabled: false } },
      }}
    >
      <Login {...props} />
    </PrivyProvider>
  );
}

function Login({ method, onCredential, onError }: LoginProps) {
  const { ready, getAccessToken, authenticated, logout } = usePrivy();
  const started = useRef(false);
  const completed = useRef(false);
  const callbacks = {
    onComplete: async ({
      user,
      wasAlreadyAuthenticated,
    }: {
      user: { id: string };
      wasAlreadyAuthenticated: boolean;
    }) => {
      if (completed.current || wasAlreadyAuthenticated) return;
      completed.current = true;
      try {
        const identity = await getIdentityToken();
        const token = identity || (await getAccessToken());
        if (!token) return onError();
        onCredential(
          user.id,
          token,
          identity ? "identity_token" : "access_token",
        );
      } catch {
        onError();
      }
    },
    onError,
  };
  const { login } = useLogin(method === "email" ? callbacks : undefined);
  const { initOAuth } = useLoginWithOAuth(
    method === "email" ? undefined : callbacks,
  );
  const clearing = useRef(false);
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(onError, 15_000);
    return () => window.clearTimeout(timer);
  }, [ready, onError]);
  useEffect(() => {
    if (!ready || method === "return" || started.current) return;
    // An old SDK session must not silently choose the account after a switch.
    if (authenticated) {
      if (!clearing.current) {
        clearing.current = true;
        void logout().catch(onError);
      }
      return;
    }
    started.current = true;
    if (method === "google")
      void initOAuth({ provider: "google" }).catch(onError);
    else login({ loginMethods: ["email"] });
  }, [ready, method, authenticated, logout, login, initOAuth, onError]);
  return null;
}
