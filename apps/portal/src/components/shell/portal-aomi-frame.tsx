import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { AomiRoutingConfig } from "@aomi-labs/widget";
import { AomiFrame } from "@aomi-labs/widget/frame";
import { usePortalOnboarding } from "./use-onboarding";
import {
  DEFAULT_SIDEBAR_PRODUCTS,
  getBackendUrl,
  HeaderControls,
  PackagesModal,
  SettingsModal,
  useAccountSnapshot,
  useAomiWalletKit,
  usePortalWalletAccountMenu,
  usePortfolioNavigation,
  useRuntimeAccount,
  useSettingsOpenRequest,
  type PolicyFocus,
  type SettingsTab,
  type WalletAccountMenuOptions,
} from "@aomi-labs/widget/host-composition";
import { identifyAccount } from "@aomi-labs/app-kit/analytics";
import { useAomiRuntime } from "@aomi-labs/react";
import { OverlayPortal } from "@/components/shell/overlay-portal";
import { createPortalAomi } from "@/lib/portal-client";
import {
  usePortalClientOptions,
  useRequestedAgentConfig,
} from "@/lib/portal-client-options";
import { SvmWalletBindingGate } from "@aomi-labs/widget/host-composition";

const SETTINGS_TABS: readonly SettingsTab[] = [
  "general",
  "account",
  "connections",
  "policies",
  "policy",
  "usage",
];

const MAIN_ROUTING: AomiRoutingConfig = {};

/** Where the Portfolio page reads: the backend's `GET /v1/portfolio` ("api")
 * or the bundled fixture ("fixture"). This is the one switch. */

/**
 * Portal chats talk to aomi/main; users tag agents with the composer's + picker.
 * An unlocked `?agent=` link pre-tags its agent the same way; only a locked
 * project link routes every chat to its agent, silently.
 */
function PortalComposer({
  lockedAgent,
  agentTag,
  sendDisabled,
  opening,
}: {
  lockedAgent: string | null;
  agentTag?: { agent: string };
  sendDisabled: boolean;
  opening: boolean;
}) {
  // A list that failed never confirms the link; the new chat is usable then.
  const { threadListError } = useAomiRuntime();
  const routing = useMemo<AomiRoutingConfig>(
    () => (lockedAgent ? { defaultAgent: lockedAgent } : MAIN_ROUTING),
    [lockedAgent],
  );
  return (
    <AomiFrame.Composer
      withControl
      sendDisabled={sendDisabled && !threadListError}
      opening={opening && !threadListError}
      controlBarProps={{
        hideApiKey: true,
        routing,
        initialAgentTag: agentTag,
        hideNetwork: true,
      }}
    />
  );
}

type Destination =
  | { page: "chat"; thread: string | null }
  | { page: "portfolio" };

function destination(url: URL): Destination {
  // Existing approval handoffs always open their linked conversation.
  const thread = url.searchParams.get("thread")?.trim() || null;
  return !thread && url.searchParams.get("page") === "portfolio"
    ? { page: "portfolio" }
    : { page: "chat", thread };
}

function sameDestination(a: Destination, b: Destination) {
  return a.page === "portfolio"
    ? b.page === "portfolio"
    : b.page === "chat" && a.thread === b.thread;
}

type ThreadUrlSnapshot = {
  navigating: boolean;
  target?: Destination;
};

export function createThreadUrlNavigation() {
  let snapshot: ThreadUrlSnapshot = {
    navigating: true,
  };
  const listeners = new Set<() => void>();
  const update = (next: ThreadUrlSnapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    navigate: (target: Destination) => update({ navigating: true, target }),
    settle: () => update({ ...snapshot, navigating: false }),
    sync: (target: Destination) => update({ navigating: false, target }),
  };
}
export type ThreadUrlNavigation = ReturnType<typeof createThreadUrlNavigation>;

export function ThreadUrlBootstrap({
  ready = true,
  navigation,
}: {
  ready?: boolean;
  navigation?: ThreadUrlNavigation;
}) {
  const {
    currentThreadId,
    selectThread,
    createThread,
    threadMetadata,
    getThreadMetadata,
    threadListLoading: listLoading,
    threadListRevalidating,
    threadListError,
    showNotification,
    events = [],
    isRemoteThread,
    prefetchThread,
  } = useAomiRuntime();
  const threadListLoading = threadListRevalidating ?? listLoading;
  const [localNavigation] = useState(createThreadUrlNavigation);
  const locationState = navigation ?? localNavigation;
  const navigationSnapshot = useSyncExternalStore(
    locationState.subscribe,
    locationState.getSnapshot,
    locationState.getSnapshot,
  );
  const { navigating, target } = navigationSnapshot;
  const requestedThread = target?.page === "chat" ? target.thread : null;
  const portfolio = usePortfolioNavigation();
  const portfolioOpen = portfolio?.open ?? false;
  const readLocation = useEffectEvent((initial = false) => {
    const url = new URL(window.location.href);
    const next = destination(url);
    if (next.page === "chat") {
      if (url.searchParams.get("page") === "portfolio") {
        url.searchParams.delete("page");
        window.history.replaceState(window.history.state, "", url);
      }
      if (portfolioOpen) portfolio?.closePage();
      // The initial composer is already empty. Back to the same URL
      // may need to leave a saved conversation.
      if (initial && !next.thread) {
        locationState.sync(next);
        return;
      }
    }
    locationState.navigate(next);
  });
  useLayoutEffect(() => {
    if (!locationState.getSnapshot().target) readLocation(true);
    const onPopState = () => readLocation();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [locationState]);

  useLayoutEffect(() => {
    if (!navigating || target?.page !== "portfolio") return;
    if (!portfolioOpen) portfolio?.openPage();
    // Restoring the account replaces the wallet provider. Keep the page
    // request alive until that provider has opened it.
    if (ready) locationState.settle();
  }, [locationState, navigating, portfolio, portfolioOpen, ready, target]);

  // Opening Portfolio cancels a pending chat lookup. Back can change
  // the URL before the page closes, so only observe changes to open here.
  useLayoutEffect(() => {
    const pending = locationState.getSnapshot();
    if (portfolioOpen && pending.navigating && pending.target?.page === "chat")
      locationState.settle();
  }, [locationState, portfolioOpen]);

  // The linked chat's history loads while the list that validates it does.
  useEffect(() => {
    if (ready && navigating && requestedThread)
      prefetchThread?.(requestedThread);
  }, [ready, navigating, requestedThread, prefetchThread]);

  useEffect(() => {
    if (locationState.getSnapshot() !== navigationSnapshot) return;
    if (
      !ready ||
      !navigating ||
      target?.page !== "chat" ||
      portfolioOpen ||
      threadListError
    )
      return;
    if (requestedThread) {
      // A list can publish its store before this effect's rendered map catches
      // up. Validate the current owned store, including real archive/removal.
      // An owned chat is opened as soon as any list page lists it; only the
      // "unavailable" verdict needs every page.
      const metadata = getThreadMetadata(requestedThread);
      if (metadata && metadata.status !== "archived") {
        if (requestedThread !== currentThreadId) {
          selectThread(requestedThread);
          return;
        }
      } else if (threadListLoading) {
        return;
      } else {
        const url = new URL(window.location.href);
        url.searchParams.delete("thread");
        window.history.replaceState(null, "", url);
        showNotification({
          type: "error",
          title: "Conversation unavailable",
          message:
            "This chat may have been archived or belongs to another account. Start a new chat or choose one from Recent.",
        });
        locationState.navigate({ page: "chat", thread: null });
        void createThread();
        return;
      }
    } else if (threadListLoading) {
      return;
    } else if (isRemoteThread?.(currentThreadId) ?? events.length > 0) {
      void createThread();
      return;
    }
    if (threadListLoading) return;
    locationState.settle();
  }, [
    ready,
    portfolioOpen,
    target,
    requestedThread,
    currentThreadId,
    createThread,
    selectThread,
    threadMetadata,
    getThreadMetadata,
    threadListLoading,
    threadListError,
    showNotification,
    events,
    isRemoteThread,
    locationState,
    navigating,
    navigationSnapshot,
  ]);

  useEffect(() => {
    const latest = locationState.getSnapshot();
    if (latest !== navigationSnapshot) return;
    if (!latest.target || latest.navigating) return;
    const url = new URL(window.location.href);
    const current = destination(url);
    // Browser navigation can render before the popstate listener fires.
    if (!sameDestination(current, latest.target)) {
      readLocation();
      return;
    }
    if (!portfolioOpen && (!ready || threadListLoading)) return;
    const metadata = getThreadMetadata(currentThreadId);
    const thread =
      metadata &&
      (isRemoteThread?.(currentThreadId) ?? metadata.title !== "New Chat") &&
      metadata.status !== "archived"
        ? currentThreadId
        : null;
    const next: Destination = portfolioOpen
      ? { page: "portfolio" }
      : { page: "chat", thread };
    if (sameDestination(current, next)) return;
    if (next.page === "chat" && next.thread)
      url.searchParams.set("thread", next.thread);
    else url.searchParams.delete("thread");
    if (next.page === "portfolio") url.searchParams.set("page", next.page);
    else url.searchParams.delete("page");
    window.history.pushState(null, "", url);
    locationState.sync(next);
  }, [
    ready,
    currentThreadId,
    threadMetadata,
    getThreadMetadata,
    portfolioOpen,
    isRemoteThread,
    threadListLoading,
    locationState,
    navigationSnapshot,
  ]);

  return null;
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

/**
 * Names a visitor who just became a guest for analytics. The account read
 * that would name it ran before the guest existed, so read it once more.
 */
async function identifyNewGuest() {
  try {
    const read = await createPortalAomi().account.me();
    if (read.guest && read.session && "accountId" in read.session)
      identifyAccount({ kind: "guest", id: read.session.accountId });
  } catch {
    // Analytics never blocks the page.
  }
}

function PortalFrameContents({
  openSettings,
  onWalletAccountMenuChange,
  ready,
  navigation,
  signedOut,
}: {
  openSettings: (tab: SettingsTab) => void;
  onWalletAccountMenuChange: (
    menu: WalletAccountMenuOptions | undefined,
  ) => void;
  ready: boolean;
  navigation: ThreadUrlNavigation;
  signedOut: boolean;
}) {
  // The first message makes a signed-out visitor a guest, but the account
  // read only sees it on the next load. Name the guest when its first turn
  // ends: a turn starts before the guest exists, so a read then finds none.
  const { isRunning } = useAomiRuntime();
  const [turnRan, setTurnRan] = useState(false);
  if (isRunning && !turnRan) setTurnRan(true);
  useEffect(() => {
    if (signedOut && turnRan && !isRunning) void identifyNewGuest();
  }, [signedOut, turnRan, isRunning]);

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

  return <ThreadUrlBootstrap ready={ready} navigation={navigation} />;
}

export function PortalAomiFrame() {
  const { accountStatus, isReady, accountGuestAccountId } = useAomiWalletKit();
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
  }));
  const requestedAgent = useRequestedAgentConfig();
  const guided = Boolean(requestedAgent.guided);
  const onboarding = usePortalOnboarding(
    guided && account !== undefined && account?.kind !== "user",
    account?.kind === "user",
  );
  const lockedAgent = requestedAgent.locked ? requestedAgent.agent : null;
  const lockedTarget = useMemo(
    () => (lockedAgent ? { agent: lockedAgent } : undefined),
    [lockedAgent],
  );
  const agentTag = useMemo(
    () =>
      requestedAgent.agent && !requestedAgent.locked
        ? {
            agent: requestedAgent.agent,
          }
        : undefined,
    [requestedAgent.agent, requestedAgent.locked],
  );
  const clientOptions = usePortalClientOptions();
  const backendUrl = getBackendUrl();
  // Settings and the packages catalog are siblings of the frame so their
  // backdrops cover the sidebar and chat as one surface.
  const [overlay, setOverlay] = useState<"none" | "settings" | "packages">(
    "none",
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [policyFocus, setPolicyFocus] = useState<PolicyFocus>();
  const [initialTopUp, setInitialTopUp] = useState(false);
  const [handoffMismatch, setHandoffMismatch] = useState(false);
  const [handoffOwner, setHandoffOwner] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const expected = url.searchParams.get("expectedAccount");
    if (expected) {
      if (
        account === undefined ||
        isReady === false ||
        accountStatus === "loading"
      )
        return;
      url.searchParams.delete("expectedAccount");
      if (account?.id !== expected) {
        url.searchParams.delete("topup");
        url.searchParams.delete("settings");
        window.history.replaceState(null, "", url);
        setHandoffMismatch(true);
        return;
      }
    }
    if (expected) setHandoffOwner(expected);
    if (url.searchParams.get("settings") === "account") {
      setSettingsTab("account");
      setOverlay("settings");
      url.searchParams.delete("settings");
      window.history.replaceState(null, "", url);
    }
    if (url.searchParams.get("topup") !== "credits") return;
    setInitialTopUp(true);
    setSettingsTab("usage");
    setOverlay("settings");
    // Settings retains the request through its existing sign-in gate.
    url.searchParams.delete("topup");
    window.history.replaceState(null, "", url);
  }, [account, isReady, accountStatus]);
  // Clear a consumed handoff before children render under a different owner.
  if (
    handoffOwner &&
    account !== undefined &&
    isReady !== false &&
    accountStatus !== "loading" &&
    account?.id !== handoffOwner
  ) {
    setHandoffOwner(null);
    setInitialTopUp(false);
    setOverlay("none");
    setHandoffMismatch(true);
  }
  const [walletAccountMenu, setWalletAccountMenu] =
    useState<WalletAccountMenuOptions>();
  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setOverlay("settings");
  }, []);
  // In-chat controls (the composer's safety menu) deep-link into Settings.
  useSettingsOpenRequest(openSettings);
  // `/?settings=<tab>` (from /settings/account) opens Settings once;
  // `settings=policies&wallet=<id>&policy=<id>` opens it on that policy.
  useEffect(() => {
    const url = new URL(window.location.href);
    const tab = url.searchParams.get("settings");
    if (tab === null) return;
    url.searchParams.delete("settings");
    if (tab === "policies") {
      const wallet = url.searchParams.get("wallet");
      const policy = url.searchParams.get("policy") ?? undefined;
      if (wallet) setPolicyFocus({ wallet, policy });
      url.searchParams.delete("wallet");
      url.searchParams.delete("policy");
    }
    window.history.replaceState(window.history.state, "", url);
    if (SETTINGS_TABS.includes(tab as SettingsTab))
      openSettings(tab as SettingsTab);
  }, [openSettings]);
  if (
    account !== undefined &&
    (!accountFrameScope.initialized ||
      accountFrameScope.account?.kind !== account?.kind ||
      accountFrameScope.account?.id !== account?.id)
  ) {
    setAccountFrameScope({
      account,
      initialized: true,
      clearThreadUrl: accountFrameScope.account?.kind === "user",
      // The runtime closes the old account's chats without remounting the
      // shell. URL navigation still starts over for a new account.
      revision:
        accountFrameScope.revision + (accountFrameScope.initialized ? 1 : 0),
    });
  }

  // The lazy wallet host reports booting before its account adapter exists.
  // Its missing accountStatus must not validate a saved URL as disconnected.
  const restoringSession = isReady === false || accountStatus === "loading";
  const [threadUrlState, setThreadUrlState] = useState(() => ({
    revision: accountFrameScope.revision,
    navigation: createThreadUrlNavigation(),
    clearThreadUrl: false,
  }));
  if (threadUrlState.revision !== accountFrameScope.revision) {
    setThreadUrlState({
      revision: accountFrameScope.revision,
      navigation: createThreadUrlNavigation(),
      clearThreadUrl: accountFrameScope.clearThreadUrl,
    });
  }
  useLayoutEffect(() => {
    if (!threadUrlState.clearThreadUrl) return;
    // Account teardown already closed these chats. Do not restore their URL
    // under the new guest or account and report an intentional reset as an error.
    const url = new URL(window.location.href);
    url.searchParams.delete("thread");
    window.history.replaceState(null, "", url);
    threadUrlState.navigation.navigate(destination(url));
  }, [threadUrlState]);
  const urlNavigation = useSyncExternalStore(
    threadUrlState.navigation.subscribe,
    threadUrlState.navigation.getSnapshot,
    threadUrlState.navigation.getSnapshot,
  );

  return (
    <main
      aria-busy={restoringSession}
      data-testid="portal-shell"
      className="bg-background relative h-full w-full overflow-hidden"
    >
      {handoffMismatch && (
        <div
          role="alert"
          className="bg-background border-border z-toast rounded-card shadow-popover absolute inset-x-4 top-4 border p-4"
        >
          Your Aomi account changed while opening this page. Return to the
          Fuzzer and choose an account again before adding credits.
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => setHandoffMismatch(false)}
          >
            Dismiss
          </button>
        </div>
      )}
      <div data-testid="portal-frame-content" className="h-full w-full">
        <AomiFrame.Root
          onboarding={onboarding}
          products={DEFAULT_SIDEBAR_PRODUCTS}
          portfolio="api"
          apiKeyPersistence="session"
          width="100%"
          height="100%"
          backendUrl={backendUrl}
          agent={lockedAgent}
          displayPersistence="account"
          agentTarget={lockedTarget ? { ...lockedTarget } : undefined}
          accountSessionAvailable={Boolean(account)}
          // The host restores saved chats from the URL through ThreadUrlBootstrap.
          // A bare URL opens New chat. Portfolio has its own page URL.
          persistThread={false}
          showSidebar={!onboarding}
          walletPosition="footer"
          walletFamilies={["evm", "solana"]}
          walletConnectLabel="Sign in"
          walletAccountMenu={walletAccountMenu}
          className="portal-aomi-frame aui-suggestions-marquee rounded-none border-0 shadow-none"
          clientOptions={clientOptions}
        >
          <PortalFrameContents
            navigation={threadUrlState.navigation}
            ready={!restoringSession}
            signedOut={account === null}
            openSettings={openSettings}
            onWalletAccountMenuChange={setWalletAccountMenu}
          />
          {!onboarding && (
            <AomiFrame.Header>
              <PortalHeaderControls
                onOpenSettings={() => openSettings("general")}
                onOpenPackages={() => setOverlay("packages")}
              />
            </AomiFrame.Header>
          )}
          <PortalComposer
            lockedAgent={lockedAgent}
            agentTag={agentTag}
            // First Send joins the shared cookie preparation. A linked chat
            // waits for its target so admission cannot create a different chat.
            sendDisabled={
              urlNavigation.navigating &&
              urlNavigation.target?.page === "chat" &&
              Boolean(urlNavigation.target.thread)
            }
            // Until the URL is read, or while its chat is confirmed, a reload
            // shows nothing instead of flashing the new-chat screen.
            opening={
              (guided && account === undefined) ||
              (urlNavigation.navigating &&
                (!urlNavigation.target ||
                  urlNavigation.target.page === "portfolio" ||
                  !!urlNavigation.target.thread))
            }
          />
          <SvmWalletBindingGate />
          {/* Inside the frame so they see the Aomi runtime (the settings
            account tab needs the live thread id); portalled to <body> so one
            backdrop still covers the sidebar and chat as one surface. */}
          {overlay === "settings" &&
            (!handoffOwner ||
              (!restoringSession && account?.id === handoffOwner)) && (
              <OverlayPortal>
                <SettingsModal
                  key={settingsTab}
                  initialTab={settingsTab}
                  initialTopUp={initialTopUp}
                  policyFocus={policyFocus}
                  onClose={() => {
                    setHandoffOwner(null);
                    setInitialTopUp(false);
                    setPolicyFocus(undefined);
                    setOverlay("none");
                  }}
                />
              </OverlayPortal>
            )}
          {overlay === "packages" && (
            <OverlayPortal>
              <PackagesModal onClose={() => setOverlay("none")} />
            </OverlayPortal>
          )}
        </AomiFrame.Root>
      </div>
    </main>
  );
}
