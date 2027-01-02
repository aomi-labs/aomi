import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ReactNode } from "react";
import { AccountGraphApiError } from "@aomi-labs/client";
import { ExtUserProvider } from "@aomi-labs/react";
import {
  AomiWalletKitContextProvider,
  useAomiWalletKit,
} from "@aomi-labs/widget/host-composition";
import { SignInOptions } from "@/components/providers/sign-in-options";
import { StandalonePage } from "@/components/shell/standalone-page";
import { WalletProviders } from "@/components/providers/wallet-providers";
import { OAuthAuthorizeClient } from "./oauth-authorize-client";
import { beginGoogle, takeGoogle } from "./oauth-account";

const mocks = vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "test-app");
  return {
    getAccount: vi.fn(),
    sessionSignal: vi.fn(),
    exchangeProviderCredential: vi.fn(),
    initOAuth: vi.fn(),
    login: vi.fn(),
    token: "verified-token",
    state: "initial",
    onComplete: vi.fn(),
    onError: vi.fn(),
    ready: true,
    query:
      "client_id=host&code_challenge=pkce&resource=agent%2Fname&state=a%2Bb&sig=signed",
  };
});
vi.mock("@/lib/navigation", () => ({
  usePathname: () => "/oauth/authorize",
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/portal-client", () => ({
  createPortalAomi: (signal?: AbortSignal) => {
    if (signal) mocks.sessionSignal(signal);
    return { account: mocks };
  },
}));
// The widget owns the one Privy SDK, so this is the copy its login loads.
vi.mock(
  "../../../../../packages/widget/node_modules/@privy-io/react-auth",
  () => ({
    PrivyProvider: ({
      children,
      config,
    }: {
      children: ReactNode;
      config: unknown;
    }) => {
      expect(config).toMatchObject({
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "off" },
        },
      });
      return children;
    },
    usePrivy: () => ({ ready: mocks.ready, authenticated: false }),
    useLogin: (callbacks: typeof mocks) => {
      if (callbacks) Object.assign(mocks, callbacks);
      return { login: mocks.login };
    },
    useLoginWithOAuth: (callbacks: typeof mocks) => {
      if (callbacks) Object.assign(mocks, callbacks);
      return { initOAuth: mocks.initOAuth, state: { status: mocks.state } };
    },
    useIdentityToken: () => ({ identityToken: mocks.token }),
  }),
);

const signedOut = {
  user: null,
  session: null,
  wallets: [],
  linkedAccounts: [],
};
const account = {
  user: { id: "owner" },
  wallets: [],
  linkedAccounts: [
    { provider: "privy", subject: "did:privy:user" },
    { provider: "other-provider", subject: "other" },
  ],
};
const completion = {
  user: { id: "did:privy:user" },
  wasAlreadyAuthenticated: false,
};
const path = "/oauth/authorize";
const query = mocks.query;
const replace = vi.fn();

const page = () => (
  <WalletProviders>
    <OAuthAuthorizeClient />
  </WalletProviders>
);
const mount = () => render(page());
async function emailLogin() {
  const view = mount();
  fireEvent.click(await screen.findByText("Continue with email"));
  await waitFor(() =>
    expect(mocks.login).toHaveBeenCalledWith({ loginMethods: ["email"] }),
  );
  return view;
}
const complete = () =>
  act(async () => {
    await mocks.onComplete(completion);
  });
function googleReturn() {
  const id = beginGoogle(path, query);
  mocks.query = `aomi_login=${id}&privy_oauth_provider=google&privy_oauth_state=state&privy_oauth_code=code`;
  mount();
  return id;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.query = query;
  mocks.ready = true;
  mocks.state = "initial";
  mocks.getAccount.mockResolvedValue(signedOut);
  mocks.exchangeProviderCredential.mockResolvedValue({
    status: "linked",
    account,
  });
  mocks.initOAuth.mockResolvedValue(undefined);
  history.replaceState(null, "", path + "?" + query);
  vi.stubGlobal("location", { ...window.location, replace });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.includes("privy.io")
          ? { google_oauth: true, email_auth: true }
          : { client_id: "host", client_name: "Host" },
      ),
    ),
  );
});
afterAll(() => vi.unstubAllEnvs());
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("OAuth account gate and wallet sheet", () => {
  it("dismisses a stale sign-in sheet when both linked logins arrive before the wallet SDK", async () => {
    function LateAccount({ signedIn }: { signedIn: boolean }) {
      const empty = useAomiWalletKit();
      return (
        <ExtUserProvider>
          <AomiWalletKitContextProvider
            value={{
              ...empty,
              isReady: false,
              accountStatus: "ready",
              accountUser: signedIn ? account.user : undefined,
              accountLinkedAccounts: account.linkedAccounts.map((link) => ({
                ...link,
                id: link.subject,
              })),
            }}
          >
            <SignInOptions more={vi.fn()}>
              <StandalonePage purpose={{ text: "Connect Host" }}>
                Review Host
              </StandalonePage>
            </SignInOptions>
          </AomiWalletKitContextProvider>
        </ExtUserProvider>
      );
    }
    const view = render(<LateAccount signedIn={false} />);
    await screen.findByText("More ways to sign in");
    view.rerender(<LateAccount signedIn />);
    await screen.findByText("Review Host");
    expect(screen.queryByText("More ways to sign in")).toBeNull();
  });

  it("keeps the host visible and lets users recover when provider discovery fails", async () => {
    const fetcher = vi.mocked(fetch);
    fetcher.mockImplementation(async (input) =>
      String(input).includes("privy.io")
        ? Response.json({}, { status: 503 })
        : Response.json({ client_id: "host", client_name: "ChatGPT" }),
    );
    mount();
    expect(
      await screen.findByText("Sign in to connect ChatGPT"),
    ).toBeInTheDocument();
    expect(screen.getByText("Continue with a wallet")).toBeInTheDocument();
    fetcher.mockResolvedValue(Response.json({ google_oauth: true }));
    fireEvent.click(screen.getByText("Retry loading sign-in methods"));
    expect(await screen.findByText("Continue with Google")).toBeInTheDocument();
  });

  it("uses the account cookie with no provider or wallet startup", async () => {
    localStorage.setItem("aomi:wallet-provider", "privy");
    mocks.ready = false;
    mocks.getAccount.mockResolvedValue(account);
    mount();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        "/api/auth/oauth2/authorize?" + query,
      ),
    );
    expect(mocks.getAccount).toHaveBeenCalledOnce();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.exchangeProviderCredential).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed read out of login and offers only enabled methods on retry", async () => {
    mocks.getAccount
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({
        ...signedOut,
        guest: true,
        session: { carrier: "better_auth", betterAuthUserId: "guest" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ email_auth: true, google_oauth: false }),
      ),
    );
    mount();
    fireEvent.click(await screen.findByText("Retry"));
    await screen.findByText("Continue with email");
    expect(screen.queryByText("Continue with Google")).toBeNull();
    expect(screen.queryByText(/sign a message/i)).toBeNull();
    expect(screen.queryByText("Continue as guest")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("resumes a single late email exchange with both providers linked and zero wallets", async () => {
    await emailLogin();
    mocks.getAccount
      .mockResolvedValueOnce(signedOut)
      .mockResolvedValue(account);
    await act(async () => {
      await Promise.all([
        mocks.onComplete(completion),
        mocks.onComplete(completion),
      ]);
    });
    await waitFor(() => expect(replace).toHaveBeenCalledOnce());
    expect(mocks.exchangeProviderCredential).toHaveBeenCalledExactlyOnceWith(
      {
        provider: "privy",
        tokenKind: "identity_token",
        providerToken: "verified-token",
        expectedSubject: "did:privy:user",
      },
      { newSession: true },
    );
  });

  it.each([signedOut, { ...account, user: { id: "other" } }])(
    "blocks a rejected or changed session after exchange",
    async (cookie) => {
      await emailLogin();
      mocks.getAccount
        .mockResolvedValueOnce(signedOut)
        .mockResolvedValue(cookie);
      await complete();
      await screen.findByText(
        cookie.user ? /account changed/i : /check your cookies/i,
      );
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it("lets a cancelled Google login retry by email and ignores its late completion", async () => {
    mount();
    const google = await screen.findByRole("button", {
      name: "Continue with Google",
    });
    // Three equal rows in one list: no lead button, no heading, no small print.
    const list = google.parentElement!;
    expect([...list.children].map((row) => row.textContent)).toEqual([
      "Continue with Google",
      "Continue with email",
      "Continue with a wallet",
    ]);
    expect(screen.queryByText(/Optional|Other ways/)).toBeNull();
    fireEvent.click(google);
    await waitFor(() =>
      expect(mocks.initOAuth).toHaveBeenCalledWith({ provider: "google" }),
    );
    const previous = mocks.onComplete;
    act(() => mocks.onError());
    fireEvent.click(await screen.findByText("Continue with email"));
    await waitFor(() => expect(mocks.login).toHaveBeenCalled());
    await act(async () => {
      await previous(completion);
    });
    expect(mocks.exchangeProviderCredential).not.toHaveBeenCalled();
  });

  it("does not grant access after a conflicting provider exchange", async () => {
    mocks.exchangeProviderCredential.mockRejectedValueOnce(
      new AccountGraphApiError(
        409,
        { error: "already_linked_to_another_account" },
        "",
      ),
    );
    await emailLogin();
    await complete();
    await screen.findByText(/original sign-in method/i);
    expect(replace).not.toHaveBeenCalled();
  });

  it("ignores an exchange that completes after the requesting app changes", async () => {
    const { promise, resolve: finish } = Promise.withResolvers<unknown>();
    mocks.exchangeProviderCredential.mockReturnValueOnce(promise);
    const view = await emailLogin();
    await complete();
    await waitFor(() =>
      expect(mocks.exchangeProviderCredential).toHaveBeenCalled(),
    );
    const signal = mocks.sessionSignal.mock.lastCall![0];
    expect(signal.aborted).toBe(false);
    mocks.query = "client_id=new&state=different";
    view.rerender(page());
    expect(signal.aborted).toBe(true);
    await screen.findByText("Continue with email");
    await act(async () => {
      finish({ status: "linked", account });
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it("stops an expired request before offering sign-in", () => {
    mocks.query = query + "&exp=1";
    mount();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Start again from your app",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a Google callback once the signed request expires", () => {
    const id = beginGoogle(
      path,
      query + "&exp=" + (Math.floor(Date.now() / 1000) + 10),
    );
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11_000);
    expect(takeGoogle(path, id)).toBeNull();
    expect(sessionStorage.getItem("aomi.oauth.google")).toBeNull();
  });

  it("only resumes a Google return after Privy completes and the cookie matches", async () => {
    const previous = mocks.onComplete;
    const id = googleReturn();
    await waitFor(() => expect(mocks.onComplete).not.toBe(previous));
    expect(mocks.initOAuth).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    mocks.getAccount
      .mockResolvedValueOnce(signedOut)
      .mockResolvedValue(account);
    await complete();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        "/api/auth/oauth2/authorize?" + query,
      ),
    );
    expect(takeGoogle(path, id)).toBeNull();
  });

  it("returns to the request when Privy refuses the callback’s state", async () => {
    mocks.state = "error";
    googleReturn();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`${path}?${query}#login-cancelled`),
    );
    expect(mocks.exchangeProviderCredential).not.toHaveBeenCalled();
  });

  it("does not replace another tab’s new account with a pending Google login", async () => {
    mocks.getAccount.mockResolvedValue(account);
    googleReturn();
    await screen.findByText(/account changed/i);
    expect(mocks.exchangeProviderCredential).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps email available when session storage refuses the redirect", async () => {
    mount();
    const google = await screen.findByText("Continue with Google");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("disabled");
    });
    fireEvent.click(google);
    await screen.findByText(/needs tab storage/);
    expect(screen.getByText("Continue with email")).toBeTruthy();
    expect(mocks.initOAuth).not.toHaveBeenCalled();
  });

  it("keeps each signed query in its own tab and consumes it once", () => {
    const first = beginGoogle(path, query);
    const tab = sessionStorage.getItem("aomi.oauth.google")!;
    sessionStorage.clear();
    const second = beginGoogle(path, query + "&other=1");
    expect(takeGoogle(path, first)).toBeNull();
    expect(takeGoogle(path, second)?.query).toBe(query + "&other=1");
    sessionStorage.setItem("aomi.oauth.google", tab);
    expect(takeGoogle(path, first)?.query).toBe(query);
    expect(takeGoogle(path, first)).toBeNull();
  });
});
