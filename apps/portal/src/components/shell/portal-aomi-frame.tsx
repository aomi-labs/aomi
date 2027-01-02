import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { useHydrated } from "@tanstack/react-router";
import type { AomiRoutingConfig } from "@aomi-labs/widget";
import { AomiFrame } from "@aomi-labs/widget/frame";
import { CookieConsent, CookieLine } from "@/components/analytics/analytics";
import { TopNotice } from "@/components/shell/top-notice";
import { usePortalOnboarding } from "./use-onboarding";
import {
  AgentGuide,
  DEFAULT_SIDEBAR_PRODUCTS,
  getBackendUrl,
  HeaderControls,
  PackagesModal,
  SettingsModal,
  useAccountSnapshot,
  useAomiWalletKit,
  usePortalWalletAccountMenu,
  useRuntimeAccount,
  useSettingsOpenRequest,
  useWalletPicker,
  type AomiPage,
  type SettingsTab,
  type WalletAccountMenuOptions,
  AomiButton,
} from "@aomi-labs/widget/host-composition";
import {
  identifyAccount,
  useCookieConsent,
} from "@aomi-labs/app-kit/analytics";
import { useAomiRuntime } from "@aomi-labs/react";
import { OverlayPortal } from "@/components/shell/overlay-portal";
import {
  ChatUrl,
  useAgentPage,
  useGoToPage,
  useOnStart,
  usePortalPage,
  useSetSearch,
  type OpenedChat,
} from "@/components/shell/portal-navigation";
import { useSearchParams, useRouter } from "@/lib/navigation";

import { usePortalClientOptions } from "@/lib/portal-client-options";
import { SvmWalletBindingGate } from "@aomi-labs/widget/host-composition";

const SETTINGS_TABS: readonly SettingsTab[] = [
  "general",
  "account",
  "connections",
  "notifications",
  "policies",
  "policy",
  "usage",
];

const MAIN_ROUTING: AomiRoutingConfig = {};

/**
 * Portal chats talk to aomi/main; users tag agents with the composer's + picker.
 * A `?agent=` link pre-tags its agent the same way; on an agent's own page
 * (`/agent/<publisher>/<name>`) every chat goes to that agent.
 */
function PortalComposer({
  lockedAgent,
  agentTag,
  sendDisabled,
  adopting,
  opening,
}: {
  lockedAgent: string | null;
  agentTag?: { agent: string };
  sendDisabled: boolean;
  adopting: boolean;
  opening: boolean;
}) {
  // Before hydration, Send would submit the native form and reload the page.
  const hydrated = useHydrated();
  // A list that failed never confirms the link; the new chat is usable then.
  // A saved chat is not: the URL names a different one.
  const { threadListError, currentThreadId, isRemoteThread } = useAomiRuntime();
  const usable =
    !adopting && threadListError && !isRemoteThread?.(currentThreadId);
  const routing = useMemo<AomiRoutingConfig>(
    () => (lockedAgent ? { defaultAgent: lockedAgent } : MAIN_ROUTING),
    [lockedAgent],
  );
  return (
    <AomiFrame.Composer
      withControl
      sendDisabled={!hydrated || (sendDisabled && !usable)}
      opening={opening && !usable}
      controlBarProps={{
        hideApiKey: true,
        routing,
        initialAgentTag: agentTag,
        hideNetwork: true,
      }}
    />
  );
}

function PortalHeaderControls({
  onOpenSettings,
  onOpenPackages,
}: {
  onOpenSettings: () => void;
  onOpenPackages: () => void;
}) {
  const { accountUser, accountGuest, accountStatus, isReady } =
    useAomiWalletKit();
  const [snapshot] = useAccountSnapshot();
  const pending = isReady === false || accountStatus === "loading";
  // Settings belongs to a signed-in account. The Library shows anyone the
  // public packages and adds the account's choices once signed in.
  const signedIn = pending
    ? Boolean(snapshot)
    : Boolean(accountUser && !accountGuest);
  return (
    <HeaderControls
      showSettings={signedIn}
      onOpenSettings={onOpenSettings}
      onOpenPackages={onOpenPackages}
    />
  );
}

type Identity =
  | NonNullable<ReturnType<typeof useRuntimeAccount>>
  | { kind: "resolving" | "error" | "visitor" };

// Tabs exchange invalidations only. Each reads its own same-origin session.
function usePortalSession(identity: Identity) {
  const { refreshAccount } = useAomiWalletKit();
  const refresh = useEffectEvent(
    () => void refreshAccount?.({ background: true }),
  );
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const sync = () => refresh();
    const bus =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel("aomi:portal-session")
        : null;
    channel.current = bus;
    if (bus) bus.onmessage = sync;
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      bus?.close();
      channel.current = null;
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  const owner =
    identity.kind === "error" || identity.kind === "resolving"
      ? undefined
      : "id" in identity
        ? identity.kind + ":" + identity.id
        : "visitor";
  const previous = useRef(owner);
  useEffect(() => {
    if (!owner) return;
    if (previous.current && previous.current !== owner)
      channel.current?.postMessage("refresh");
    previous.current = owner;
  }, [owner]);
}

/** Tells the Edge this browser has used Aomi, so `/` opens the ordinary home. */
function markSeen() {
  void fetch("/start", { method: "POST", keepalive: true }).catch(() => {});
}

/**
 * The Edge can't see a connected wallet. One that reconnects by itself belongs
 * to someone who was here before, so they go home. Opening sign-in counts as
 * using Aomi too, but that visitor stays: the wallet they connect is new.
 */
function useReturningVisitor(atStart: boolean, signedOut: boolean) {
  const { identity } = useAomiWalletKit();
  const { open } = useWalletPicker();
  const { isRunning } = useAomiRuntime();
  const go = useGoToPage();
  const asked = useRef(false);
  const connected = Boolean(identity?.isConnected);
  useEffect(() => {
    if (!atStart || !signedOut || asked.current) return;
    if (open) {
      asked.current = true;
      markSeen();
    } else if (connected && !isRunning) {
      markSeen();
      go({ name: "chat" }, true);
    }
  }, [atStart, signedOut, open, connected, isRunning, go]);
}

function PortalFrameContents({
  openSettings,
  onWalletAccountMenuChange,
  atStart,
  signedOut,
  ...chat
}: {
  openSettings: (tab: SettingsTab) => void;
  onWalletAccountMenuChange: (
    menu: WalletAccountMenuOptions | undefined,
  ) => void;
  /** On `/start` without `show=1`. */
  atStart: boolean;
  signedOut: boolean;
  page: AomiPage;
  ready: boolean;
  guided: boolean;
  adopting: boolean;
  opened: OpenedChat;
  onOpened: (chat: string | null) => void;
}) {
  // The first turn can establish the guest cookie after the boot read.
  const { isRunning } = useAomiRuntime();
  const { refreshAccount } = useAomiWalletKit();
  const ran = useRef(false);
  useEffect(() => {
    if (signedOut && ran.current && !isRunning)
      void refreshAccount?.({ background: true });
    ran.current = isRunning;
  }, [signedOut, isRunning, refreshAccount]);
  useReturningVisitor(atStart, signedOut);

  // AomiFrame.Root creates the runtime provider. Keep this hook in its
  // subtree; calling it in PortalAomiFrame would read the provider before it
  // exists and make the real portal route fail during server rendering.
  const walletAccountMenu = usePortalWalletAccountMenu(
    useCallback(() => openSettings("general"), [openSettings]),
    useCallback(() => openSettings("account"), [openSettings]),
  );

  useEffect(() => {
    onWalletAccountMenuChange(walletAccountMenu);
  }, [onWalletAccountMenuChange, walletAccountMenu]);

  return <ChatUrl {...chat} />;
}

const cookieLine = <CookieLine />;

export function PortalAomiFrame() {
  const { accountStatus, refreshAccount, accountGuestAccountId } =
    useAomiWalletKit();
  const account = useRuntimeAccount();
  // Portal is where a visitor's analytics identity meets their account. A
  // guest is named by its canonical account, the id its task events carry,
  // not the cookie identity the runtime scopes its chats by.
  useEffect(() => {
    if (account === undefined) return;
    if (account?.kind === "guest") {
      if (accountGuestAccountId)
        identifyAccount({ kind: "guest", id: accountGuestAccountId });
      return;
    }
    identifyAccount(account ? { kind: account.kind, id: account.id } : null);
  }, [account, accountGuestAccountId]);
  const [accountFrameScope, setAccountFrameScope] = useState(() => ({
    account,
    initialized: false,
    revision: 0,
    clearThreadUrl: false,
    adopting: undefined as string | undefined,
  }));
  const lockedAgent = useAgentPage();
  const page = usePortalPage();
  const params = useSearchParams();
  const router = useRouter();
  const taggedAgent = lockedAgent ? null : params.get("agent")?.trim() || null;
  const identity: Identity =
    accountStatus === "error"
      ? { kind: "error" }
      : account === undefined
        ? { kind: "resolving" }
        : (account ?? { kind: "visitor" });
  usePortalSession(identity);
  // Onboarding opens only at `/start` and stays with the chat started there.
  // The Edge sends a new browser there from `/`.
  const start = useOnStart();
  const forced = start && params.get("show") === "1";
  const eligible = identity.kind === "visitor" || identity.kind === "guest";
  const guided =
    page.name === "chat" &&
    !lockedAgent &&
    !taggedAgent &&
    (start || (!!page.thread && params.get("onboarding") === "1")) &&
    (eligible || identity.kind === "resolving" || forced);
  const { showBanner } = useCookieConsent();
  const onboarding = usePortalOnboarding(
    guided && identity.kind !== "resolving",
    identity.kind === "user",
    showBanner ? cookieLine : undefined,
  );
  const lockedTarget = useMemo(
    () => (lockedAgent ? { agent: lockedAgent } : undefined),
    [lockedAgent],
  );
  const agentTag = useMemo(
    () => (taggedAgent ? { agent: taggedAgent } : undefined),
    [taggedAgent],
  );
  const clientOptions = usePortalClientOptions();
  const backendUrl = getBackendUrl();
  const go = useGoToPage();
  const goInAgent = useGoToPage(lockedAgent);
  const setSearch = useSetSearch();
  // Settings and the Library are popups over any page. `?settings=<tab>` and
  // `?library` keep them open across a reload.
  const requestedTab = params.get("settings") as SettingsTab | null;
  const settingsTab =
    requestedTab && SETTINGS_TABS.includes(requestedTab) ? requestedTab : null;
  const policyWallet = params.get("wallet");
  const policy = params.get("policy") ?? undefined;
  const policyFocus = useMemo(
    () => (policyWallet ? { wallet: policyWallet, policy } : undefined),
    [policyWallet, policy],
  );
  const [initialTopUp, setInitialTopUp] = useState(false);
  const [handoffMismatch, setHandoffMismatch] = useState(false);
  const [handoffOwner, setHandoffOwner] = useState<string | null>(null);
  const accountKnown =
    identity.kind !== "resolving" && identity.kind !== "error";
  const expectedAccount = params.get("expectedAccount");
  const topUp = params.get("topup") === "credits";
  // A handoff opens Settings only for the account that started it.
  useEffect(() => {
    if (expectedAccount) {
      if (!accountKnown) return;
      if (account?.id !== expectedAccount) {
        setSearch({
          expectedAccount: undefined,
          topup: undefined,
          settings: undefined,
        });
        setHandoffMismatch(true);
        return;
      }
      setHandoffOwner(expectedAccount);
    } else if (!topUp) return;
    if (topUp) setInitialTopUp(true);
    // Settings retains the request through its existing sign-in gate.
    setSearch({
      expectedAccount: undefined,
      topup: undefined,
      ...(topUp ? { settings: "usage" } : {}),
    });
  }, [account, accountKnown, expectedAccount, topUp, setSearch]);
  const handoffLost =
    handoffOwner !== null && accountKnown && account?.id !== handoffOwner;
  const settingsAllowed =
    !expectedAccount &&
    (!handoffOwner || (accountKnown && account?.id === handoffOwner));
  useEffect(() => {
    if (!handoffLost || !settingsTab) return;
    setInitialTopUp(false);
    setHandoffMismatch(true);
    setSearch({ settings: undefined });
  }, [handoffLost, settingsTab, setSearch]);
  const [walletAccountMenu, setWalletAccountMenu] =
    useState<WalletAccountMenuOptions>();
  const showTab = useCallback(
    (tab: SettingsTab) =>
      setSearch({ settings: tab, wallet: undefined, policy: undefined }),
    [setSearch],
  );
  const openSettings = useCallback(
    (tab: SettingsTab) => {
      setHandoffOwner(null);
      showTab(tab);
    },
    [showTab],
  );
  const closeSettings = useCallback(() => {
    setHandoffOwner(null);
    setInitialTopUp(false);
    setSearch({ settings: undefined, wallet: undefined, policy: undefined });
  }, [setSearch]);
  const closeLibrary = useCallback(
    () => setSearch({ library: undefined }),
    [setSearch],
  );
  const closeGuide = useCallback(
    () => setSearch({ connect: undefined }),
    [setSearch],
  );
  // In-chat controls (the composer's safety menu) deep-link into Settings.
  useSettingsOpenRequest(openSettings);
  if (
    accountKnown &&
    (!accountFrameScope.initialized ||
      accountFrameScope.account?.kind !== account?.kind ||
      accountFrameScope.account?.id !== account?.id)
  ) {
    setAccountFrameScope({
      account,
      initialized: true,
      clearThreadUrl:
        accountFrameScope.account?.kind === "user" ||
        (accountFrameScope.account?.kind === "guest" &&
          account?.kind !== "user"),
      adopting:
        accountFrameScope.initialized &&
        accountFrameScope.account?.kind !== "user" &&
        account?.kind === "user" &&
        page.name === "chat"
          ? page.thread
          : undefined,
      // The runtime closes the old account's chats without remounting the
      // shell. URL navigation still starts over for a new account.
      revision:
        accountFrameScope.revision + (accountFrameScope.initialized ? 1 : 0),
    });
  }

  // The lazy wallet host reports booting before its account adapter exists.
  // Its missing accountStatus must not validate a saved URL as disconnected.
  const restoringSession = identity.kind === "resolving";
  const [chat, setChat] = useState<{ revision: number; opened: OpenedChat }>({
    revision: accountFrameScope.revision,
    opened: undefined,
  });
  if (chat.revision !== accountFrameScope.revision)
    setChat({ revision: accountFrameScope.revision, opened: undefined });
  const onOpened = useCallback(
    (opened: string | null) =>
      setChat((last) => (last.opened === opened ? last : { ...last, opened })),
    [],
  );
  const { revision, clearThreadUrl } = accountFrameScope;
  // Signing in at `/start` ends onboarding there, `show=1` or not.
  const signedInAtStart =
    start && identity.kind === "user" && (!forced || revision > 0);
  useEffect(() => {
    if (signedInAtStart) go({ name: "chat" }, true);
  }, [signedInAtStart, go]);
  const leaveLinkedChat = useEffectEvent(() => {
    if (eligible && !lockedAgent) void router.replace("/");
    else if (page.name === "chat" && page.thread)
      goInAgent({ name: "chat" }, true);
  });
  useLayoutEffect(() => {
    // Account teardown already closed these chats. Do not restore their URL
    // under the new guest or account and report an intentional reset as an error.
    if (revision && clearThreadUrl) leaveLinkedChat();
  }, [revision, clearThreadUrl]);
  // While the URL's chat is confirmed, a reload shows nothing instead of
  // flashing the new-chat screen, and Send cannot start a different chat.
  const adopting =
    !!accountFrameScope.adopting &&
    page.name === "chat" &&
    accountFrameScope.adopting === page.thread &&
    chat.opened !== page.thread;
  const opening =
    (guided && account === undefined) ||
    (page.name === "chat" && !!page.thread && chat.opened !== page.thread);

  return (
    <main
      aria-busy={restoringSession}
      data-testid="portal-shell"
      className="bg-background relative h-full w-full overflow-hidden"
    >
      {identity.kind === "error" && (
        <TopNotice onRetry={() => void refreshAccount?.()}>
          Couldn’t check your session.
        </TopNotice>
      )}
      {handoffMismatch && (
        <TopNotice
          tone="warning"
          action={
            <AomiButton
              variant="ghost"
              size="sm"
              className="-my-1.5 -mr-1.5 text-current"
              onClick={() => setHandoffMismatch(false)}
            >
              Dismiss
            </AomiButton>
          }
        >
          Your Aomi account changed while opening this page. Return to the
          Fuzzer and choose an account again before adding credits.
        </TopNotice>
      )}
      <div data-testid="portal-frame-content" className="h-full w-full">
        <AomiFrame.Root
          onboarding={onboarding}
          products={DEFAULT_SIDEBAR_PRODUCTS}
          portfolio="api"
          page={page}
          onPageChange={(next) => {
            if (guided) markSeen();
            // A new chat stays with the page's agent. A saved one may belong to
            // another, which its own thread remembers.
            if (next.name === "chat" && !next.thread) goInAgent(next);
            else go(next);
          }}
          apiKeyPersistence="session"
          width="100%"
          height="100%"
          backendUrl={backendUrl}
          agent={lockedAgent}
          displayPersistence="account"
          agentTarget={lockedTarget ? { ...lockedTarget } : undefined}
          accountSessionAvailable={Boolean(account)}
          // ChatUrl restores a saved chat from the URL. `/` opens New chat.
          persistThread={false}
          showSidebar={!guided}
          walletPosition="footer"
          walletFamilies={["evm", "solana"]}
          walletConnectLabel="Sign in"
          walletAccountMenu={walletAccountMenu}
          className="portal-aomi-frame aui-suggestions-marquee rounded-none border-0 shadow-none"
          clientOptions={clientOptions}
        >
          <PortalFrameContents
            page={page}
            opened={chat.opened}
            onOpened={onOpened}
            ready={accountKnown}
            guided={Boolean(onboarding)}
            adopting={adopting}
            atStart={start && !forced}
            signedOut={identity.kind === "visitor"}
            openSettings={openSettings}
            onWalletAccountMenuChange={setWalletAccountMenu}
          />
          {!guided && (
            <AomiFrame.Header>
              <PortalHeaderControls
                onOpenSettings={() => openSettings("general")}
                onOpenPackages={() => setSearch({ library: "open" })}
              />
            </AomiFrame.Header>
          )}
          <PortalComposer
            lockedAgent={lockedAgent}
            agentTag={agentTag}
            adopting={adopting}
            sendDisabled={opening}
            opening={opening}
          />
          {/* Below the composer, so it covers neither Send nor the sidebar.
            Onboarding has its own line. */}
          {!guided && <CookieConsent />}
          <SvmWalletBindingGate />
          {/* `?connect=open`: where the Edge sends a browser that opens the
            MCP address. The same guide for everyone, signed in or not. */}
          <AgentGuide open={params.has("connect")} onClose={closeGuide} />
          {/* Inside the frame so they see the Aomi runtime (the settings
            account tab needs the live thread id); portalled to <body> so one
            backdrop still covers the sidebar and chat as one surface. */}
          {settingsTab && settingsAllowed ? (
            <OverlayPortal>
              <SettingsModal
                buildChannelsUrl={import.meta.env.BUILD_CHANNELS_URL}
                tab={settingsTab}
                onTabChange={showTab}
                initialTopUp={initialTopUp}
                policyFocus={policyFocus}
                onClose={closeSettings}
              />
            </OverlayPortal>
          ) : params.has("library") ? (
            <OverlayPortal>
              <PackagesModal onClose={closeLibrary} />
            </OverlayPortal>
          ) : null}
        </AomiFrame.Root>
      </div>
    </main>
  );
}
