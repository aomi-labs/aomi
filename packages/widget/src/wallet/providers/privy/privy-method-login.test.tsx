import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProviderCredentialExchange } from "@/wallet/account/provider-exchange";
import type { AuthRuntime } from "@/wallet/composer/types";
import { usePrivyMethodLogin } from "./privy-method-login";
import { privyCredential } from "./privy-login";

type Callbacks = {
  onComplete: (login: {
    user: { id: string };
    wasAlreadyAuthenticated: boolean;
  }) => void;
  onError: () => void;
};
const KEY = "aomi.privy.google";
const SUBJECT = "did:privy:user";
const sdk = vi.hoisted(() => ({
  ready: true,
  state: "initial",
  subject: undefined as string | undefined,
  wallets: [] as {
    type: string;
    chainType: string;
    walletClientType: string;
  }[],
  callbacks: undefined as unknown,
  initOAuth: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  ethereum: vi.fn(),
  solana: vi.fn(),
  openPicker: vi.fn(),
}));
const privy = () => ({
  ready: sdk.ready,
  authenticated: Boolean(sdk.subject),
  user: sdk.subject ? { id: sdk.subject, linkedAccounts: sdk.wallets } : null,
  logout: sdk.logout,
  getAccessToken: async () => "access",
});
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  requestWalletPickerOpen: sdk.openPicker,
}));
vi.mock("./privy-sdk", () => ({
  privySdk: () => ({
    auth: {
      usePrivy: privy,
      useIdentityToken: () => ({
        identityToken: sdk.subject ? "identity" : null,
      }),
      useLogin: (callbacks?: unknown) => {
        if (callbacks) sdk.callbacks = callbacks;
        return { login: sdk.login };
      },
      useLoginWithOAuth: (callbacks?: unknown) => {
        if (callbacks) sdk.callbacks = callbacks;
        return { initOAuth: sdk.initOAuth, state: { status: sdk.state } };
      },
      useCreateWallet: () => ({ createWallet: sdk.ethereum }),
    },
    solana: { useSolanaWallets: () => ({ createWallet: sdk.solana }) },
  }),
}));

const signedOut = {
  user: null,
  linkedAccounts: [],
  wallets: [],
  session: null,
};
const guest = {
  ...signedOut,
  guest: true,
  session: { carrier: "better_auth", betterAuthUserId: "g", accountId: "ga" },
};
const owner = {
  user: { id: "owner" },
  linkedAccounts: [{ id: "1", provider: "privy", subject: SUBJECT }],
  wallets: [],
  session: null,
};
const client = {
  getAccount: vi.fn(),
  exchangeProviderCredential: vi.fn(),
};
const onAccount = vi.fn();
let login: ReturnType<typeof usePrivyMethodLogin>;
let exchange: ReturnType<typeof useProviderCredentialExchange>;

/** The adapter's wiring: the login, then the account exchange it feeds. */
function Page({ account }: { account: unknown }) {
  const state = privy();
  login = usePrivyMethodLogin(state as never);
  const auth = {
    provider: "privy",
    instanceId: "app",
    subject: state.user?.id,
    status: login.finishing
      ? "booting"
      : state.authenticated
        ? "authenticated"
        : "unauthenticated",
    error: login.error,
    methods: [],
    canOpenModal: true,
    login: async (_reason: string, method?: string) =>
      login.start(method as "google"),
    logout: sdk.logout,
    getCredential: () => privyCredential("identity"),
  } satisfies AuthRuntime;
  exchange = useProviderCredentialExchange({
    enabled: true,
    auth,
    status: "ready",
    account: account as never,
    accountClient: client as never,
    onAccount,
    onFailure: vi.fn(),
  });
  return <>{login.element}</>;
}
const callback =
  "&privy_oauth_provider=google&privy_oauth_state=state&privy_oauth_code=code";
const page = "/?agent=aomi&thread=chat-1";
function comeBack(expires = Date.now() + 60_000, query = callback) {
  sessionStorage.setItem(KEY, String(expires));
  history.replaceState(null, "", page + query);
}
async function complete(view: ReturnType<typeof render>, account: unknown) {
  await act(async () => {
    (sdk.callbacks as Callbacks).onComplete({
      user: { id: SUBJECT },
      wasAlreadyAuthenticated: false,
    });
    sdk.subject = SUBJECT;
  });
  view.rerender(<Page account={account} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sdk, {
    ready: true,
    state: "initial",
    subject: undefined,
    wallets: [],
    callbacks: undefined,
  });
  for (const create of [sdk.ethereum, sdk.solana, sdk.initOAuth, sdk.logout])
    create.mockResolvedValue(undefined);
  client.getAccount.mockResolvedValue(owner);
  client.exchangeProviderCredential.mockResolvedValue({
    status: "linked",
    account: owner,
  });
  history.replaceState(null, "", page);
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("Google and email from the host's own rows", () => {
  it("stays out of the way until a host starts one of them", () => {
    history.replaceState(null, "", page + callback);
    render(<Page account={signedOut} />);
    expect(sdk.callbacks).toBeUndefined();
    // Another integration's callback is not ours to consume or clean up.
    expect(location.search).toContain("privy_oauth_code");
    expect(sdk.openPicker).not.toHaveBeenCalled();
  });

  it("goes straight to Google and opens the dialog only for email", async () => {
    render(<Page account={signedOut} />);
    act(() => login.start("google"));
    await waitFor(() =>
      expect(sdk.initOAuth).toHaveBeenCalledExactlyOnceWith({
        provider: "google",
      }),
    );
    expect(sdk.login).not.toHaveBeenCalled();
    expect(location.pathname + location.search).toBe(page);
    act(() => (sdk.callbacks as Callbacks).onError());
    await waitFor(() => expect(sdk.openPicker).toHaveBeenCalledOnce());
    expect(exchange.error).toMatch(/didn’t finish/);
    act(() => login.start("email"));
    expect(exchange.error).toBeUndefined();
    expect(sdk.login).toHaveBeenCalledExactlyOnceWith({
      loginMethods: ["email"],
    });
    act(() => (sdk.callbacks as Callbacks).onError());
    expect(exchange.error).toBeUndefined();
  });

  it("signs a guest in on the same page, after their wallets exist", async () => {
    comeBack();
    const view = render(<Page account={guest} />);
    const wallet = Promise.withResolvers<void>();
    sdk.solana.mockReturnValue(wallet.promise);
    await complete(view, guest);
    await waitFor(() => expect(sdk.solana).toHaveBeenCalledOnce());
    expect(sdk.ethereum).toHaveBeenCalledOnce();
    expect(client.exchangeProviderCredential).not.toHaveBeenCalled();
    await act(async () => wallet.resolve());
    await waitFor(() => expect(onAccount).toHaveBeenCalledWith(owner));
    // The guest's own cookie carries the chat into the new session.
    expect(client.exchangeProviderCredential).toHaveBeenCalledExactlyOnceWith(
      {
        provider: "privy",
        tokenKind: "identity_token",
        providerToken: "identity",
        expectedSubject: SUBJECT,
      },
      { newSession: true },
    );
    expect(location.search).toContain("thread=chat-1");
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("never covers the page again when a slow wallet finishes late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      comeBack();
      const wallet = Promise.withResolvers<void>();
      sdk.ethereum.mockReturnValue(wallet.promise);
      const view = render(<Page account={signedOut} />);
      await complete(view, signedOut);
      expect(view.container.querySelector(".fixed")).not.toBeNull();
      await act(async () => vi.advanceTimersByTime(15_000));
      act(() => login.settle());
      expect(view.container.querySelector(".fixed")).toBeNull();
      await act(async () => wallet.resolve());
      await waitFor(() => expect(sdk.solana).toHaveBeenCalledOnce());
      await act(async () => {});
      expect(view.container.querySelector(".fixed")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates only the missing wallet and signs in even if that fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    sdk.wallets = [
      { type: "wallet", chainType: "ethereum", walletClientType: "privy" },
    ];
    sdk.solana.mockRejectedValue(new Error("offline"));
    comeBack();
    const view = render(<Page account={signedOut} />);
    await complete(view, signedOut);
    await waitFor(() => expect(onAccount).toHaveBeenCalledWith(owner));
    expect(sdk.ethereum).not.toHaveBeenCalled();
  });

  it.each([
    ["cancelled", () => comeBack(undefined, "")],
    ["expired", () => comeBack(Date.now() - 1)],
  ])("offers sign-in again after a %s login", async (_name, arrive) => {
    arrive();
    render(<Page account={guest} />);
    await waitFor(() => expect(sdk.openPicker).toHaveBeenCalledOnce());
    expect(exchange.error).toMatch(/didn’t finish/);
    expect(sdk.callbacks).toBeUndefined();
    expect(location.search).not.toContain("privy_oauth");
    expect(client.exchangeProviderCredential).not.toHaveBeenCalled();
  });

  it("reports a callback Privy refuses, such as one with the wrong state", async () => {
    sdk.state = "error";
    comeBack();
    render(<Page account={guest} />);
    await waitFor(() => expect(exchange.error).toMatch(/didn’t finish/));
    expect(client.exchangeProviderCredential).not.toHaveBeenCalled();
  });

  it("uses each return once", async () => {
    comeBack();
    render(<Page account={guest} />).unmount();
    sdk.callbacks = undefined;
    render(<Page account={guest} />);
    expect(sdk.callbacks).toBeUndefined();
  });

  it("never adds the login to a Privy session or account that appeared meanwhile", async () => {
    comeBack();
    sdk.subject = "did:privy:other";
    const view = render(<Page account={owner} />);
    await waitFor(() => expect(exchange.error).toMatch(/didn’t finish/));
    expect(sdk.callbacks).toBeUndefined();
    view.unmount();

    sdk.subject = undefined;
    comeBack();
    const other = { ...owner, user: { id: "other" }, linkedAccounts: [] };
    const again = render(<Page account={other} />);
    await complete(again, other);
    await waitFor(() => expect(sdk.logout).toHaveBeenCalled());
    expect(client.exchangeProviderCredential).not.toHaveBeenCalled();
    expect(onAccount).not.toHaveBeenCalled();
  });

  it("links across the Google page only after an explicit click", async () => {
    const account = { ...owner, linkedAccounts: [] };
    const before = render(<Page account={account} />);
    await act(async () => exchange.loginProvider!("add", "google"));
    before.unmount();
    history.replaceState(null, "", page + callback);
    const view = render(<Page account={account} />);
    await complete(view, account);
    await waitFor(() => expect(onAccount).toHaveBeenCalledWith(owner));
    expect(client.exchangeProviderCredential.mock.lastCall![1]).toEqual({
      newSession: false,
    });
  });
});
