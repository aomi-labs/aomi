import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { AomiRoutingConfig } from "@aomi-labs/widget";
import { AomiFrame } from "@aomi-labs/widget/frame";
import {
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
  type AomiPage,
  type SettingsTab,
  type WalletAccountMenuOptions,
} from "@aomi-labs/widget/host-composition";
import { identifyAccount } from "@aomi-labs/app-kit/analytics";
import { useAomiRuntime } from "@aomi-labs/react";
import { OverlayPortal } from "@/components/shell/overlay-portal";
import {
  ChatUrl,
  useGoToPage,
  usePortalPage,
  useSetSearch,
  type OpenedChat,
} from "@/components/shell/portal-navigation";
import { useSearchParams } from "@/lib/navigation";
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

// Agent wallets are Aomi-managed and can sign without asking each time, so
// this speaks only of the visitor's own wallet.
const NEWCOMER_DESCRIPTION =
  "Aomi is an AI assistant for crypto. Ask without a wallet, or connect your own: you keep its keys and approve what it signs.";

// Each works with no wallet or account, and none leads to a transaction.
const NEWCOMER_SUGGESTIONS = [
  {
    label: "What can Aomi do?",
    prompt:
      "What can you help me with, and which of it works without a wallet?",
  },
  {
    label: "Look up a wallet",
    prompt:
      "Show what a public wallet address holds. Ask me for the address first.",
  },
  {
    label: "Explain a transaction",
    prompt:
      "Explain a past transaction in plain words. Ask me for its hash and network first.",
  },
  {
    label: "What are network fees?",
    prompt: "What is a network fee, and why does it change?",
  },
];

/** Whether a real account is signed in; its saved snapshot answers meanwhile. */
function useSignedIn(): boolean {
  const { accountUser, accountGuest, accountStatus, isReady } =
    useAomiWalletKit();
  const [snapshot] = useAccountSnapshot();
  return isReady === false || accountStatus === "loading"
    ? Boolean(snapshot)
    : Boolean(accountUser && !accountGuest);
}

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
  // A saved chat is not: the URL names a different one.
  const { threadListError, currentThreadId, isRemoteThread } = useAomiRuntime();
  // A project link's agent has its own purpose; it keeps the plain screen.
  const newcomer = !useSignedIn() && !lockedAgent;
  const usable = threadListError && !isRemoteThread?.(currentThreadId);
  const routing = useMemo<AomiRoutingConfig>(
    () => (lockedAgent ? { defaultAgent: lockedAgent } : MAIN_ROUTING),
    [lockedAgent],
  );
  return (
    <AomiFrame.Composer
      withControl
      welcomeDescription={newcomer ? NEWCOMER_DESCRIPTION : undefined}
      welcomeSuggestions={newcomer ? NEWCOMER_SUGGESTIONS : undefined}
      sendDisabled={sendDisabled && !usable}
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
  // Settings belongs to a signed-in account. The Library shows anyone the
  // public packages and adds the account's choices once signed in.
  const signedIn = useSignedIn();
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
  signedOut,
  ...chat
}: {
  openSettings: (tab: SettingsTab) => void;
  onWalletAccountMenuChange: (
    menu: WalletAccountMenuOptions | undefined,
  ) => void;
  signedOut: boolean;
  page: AomiPage;
  ready: boolean;
  opened: OpenedChat;
  onOpened: (chat: string | null) => void;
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

  return <ChatUrl {...chat} />;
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
  const page = usePortalPage();
  const go = useGoToPage();
  const params = useSearchParams();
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
    account !== undefined && isReady !== false && accountStatus !== "loading";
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
  // In-chat controls (the composer's safety menu) deep-link into Settings.
  useSettingsOpenRequest(openSettings);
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
  const leaveLinkedChat = useEffectEvent(() => {
    if (page.name === "chat" && page.thread) go({ name: "chat" }, true);
  });
  useLayoutEffect(() => {
    // Account teardown already closed these chats. Do not restore their URL
    // under the new guest or account and report an intentional reset as an error.
    if (revision && clearThreadUrl) leaveLinkedChat();
  }, [revision, clearThreadUrl]);
  // While the URL's chat is confirmed, a reload shows nothing instead of
  // flashing the new-chat screen, and Send cannot start a different chat.
  const opening =
    page.name === "chat" && !!page.thread && chat.opened !== page.thread;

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
          products={DEFAULT_SIDEBAR_PRODUCTS}
          portfolio="api"
          page={page}
          onPageChange={go}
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
          showSidebar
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
            ready={!restoringSession}
            signedOut={account === null}
            openSettings={openSettings}
            onWalletAccountMenuChange={setWalletAccountMenu}
          />
          <AomiFrame.Header>
            <PortalHeaderControls
              onOpenSettings={() => openSettings("general")}
              onOpenPackages={() => setSearch({ library: "open" })}
            />
          </AomiFrame.Header>
          <PortalComposer
            lockedAgent={lockedAgent}
            agentTag={agentTag}
            sendDisabled={opening}
            opening={opening}
          />
          <SvmWalletBindingGate />
          {/* Inside the frame so they see the Aomi runtime (the settings
            account tab needs the live thread id); portalled to <body> so one
            backdrop still covers the sidebar and chat as one surface. */}
          {settingsTab && settingsAllowed ? (
            <OverlayPortal>
              <SettingsModal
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
