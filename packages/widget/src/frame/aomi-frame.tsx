"use client";

import { type AgentTarget, type AomiClientOptions } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import {
  type CSSProperties,
  type ReactNode,
  type FC,
  createContext,
  useContext,
  useMemo,
} from "react";
import {
  AomiRuntimeProvider,
  AomiChatBoundary,
  useAomiRuntime,
  type DisplayPersistence,
  type RuntimeAccount,
} from "@aomi-labs/react";
import { DisplayPrefetch } from "../account/display-prefetch";
import { WidgetStorageProvider } from "../lib/widget-storage";
import { WidgetScope } from "../ui/widget-scope";
import { WalletPickerProvider } from "@/wallet/picker/wallet-picker-context";
import { WalletPicker } from "@/wallet/picker/wallet-picker";
import { Thread } from "@/thread/thread";
import { useShallowStable } from "@/lib/use-shallow-stable";
import { ThreadListSidebar } from "@/sidebar/thread-list-sidebar";
import type { SidebarProduct } from "@/sidebar/product-switcher";
import { ScheduledView } from "@/scheduled/view";
import { ScheduledProvider } from "@/scheduled/frame";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/ui/sidebar";
import { NotificationToaster } from "./notification";
import { ControlBar, type ControlBarProps } from "@/controls";
import type { WalletAccountMenuOptions } from "@/account/account-menu-types";
import { ActivityPanelProvider } from "@/sidebar/activity/activity-panel-context";

import {
  useActionCapabilities,
  useCommitCapabilities,
} from "@/wallet/use-action-capabilities";
import { testIds } from "../test-ids";
import { useRuntimeAccount } from "./runtime-account";
import { useAgentIncludesUnverified } from "../library/use-package-catalog";
import { UnverifiedAgentMark } from "../library/catalog-row";
import { CurrentThreadStatus } from "./current-thread-status";
import {
  FrameNavigationProvider,
  useFrameNavigation,
  type AomiPage,
} from "./navigation";
import { PortfolioProvider } from "@/portfolio/portfolio-context";
import { PortfolioPage } from "@/portfolio/portfolio-page";

// =============================================================================
// Composer Control Context - signals Thread to show inline controls
// =============================================================================

type ComposerControlContextValue = {
  enabled: boolean;
  controlBarProps?: Omit<ControlBarProps, "children">;
  welcomeTitle?: string;
  welcomeDescription?: string;
  welcomeSuggestions?: readonly WelcomeSuggestion[];
  sendDisabled?: boolean;
  opening?: boolean;
};

/** One prompt offered on the empty chat; choosing it sends `prompt`. */
type WelcomeSuggestion = { label: string; prompt: string };

const ComposerControlContext = createContext<ComposerControlContextValue>({
  enabled: false,
});

export const useComposerControl = () => useContext(ComposerControlContext);
// =============================================================================
// Types
// =============================================================================

type RootProps = {
  /** What the runtime saves across reloads. Defaults to the public catalogs. */
  displayPersistence?: DisplayPersistence;
  children?: ReactNode;
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  className?: string;
  style?: CSSProperties;
  /** Position of the wallet button in the sidebar */
  walletPosition?: "header" | "footer" | null;
  /** Which wallet families to show as dual slots (omit for single-family mode) */
  walletFamilies?: Array<"evm" | "solana">;
  /** Host-specific label for the anonymous wallet/account entry point. */
  walletConnectLabel?: string;
  /** Optional account menu on the sidebar wallet chip (portal supplies live data). */
  walletAccountMenu?: WalletAccountMenuOptions;
  /** Products in the sidebar wordmark dropdown. Pass `null` for a plain wordmark. */
  products?: SidebarProduct[] | null;
  /** Which product this frame is, for the wordmark badge (default: "chat"). */
  currentProductId?: string;
  /** Whether to show the thread list sidebar (default: true) */
  showSidebar?: boolean;
  /** Whether the thread list sidebar starts expanded (default: true) */
  defaultSidebarOpen?: boolean;
  /** Backend URL for the Aomi runtime */
  backendUrl?: string;
  apiKeyPersistence?: "memory" | "session";
  /** Concrete hosted agent used to isolate runtime and persisted threads. */
  agent?: string | null;
  /** Optional host-fixed execution target. */
  agentTarget?: AgentTarget;
  /** Optional runtime client overrides. */
  clientOptions?: Omit<AomiClientOptions, "baseUrl">;
  /** Explicit inference funding lane for Agent turns. */
  /** Whether an account session can load thread history without a wallet. */
  accountSessionAvailable?: boolean;
  /** Persist the active materialized thread in localStorage. Defaults to true. */
  persistThread?: boolean;
  /** Full localStorage key override for vendors that need exact isolation. */
  threadPersistenceKey?: string;
  /** Extra key segment for tenant/user/agent scoping without owning the full key. */
  threadPersistenceScope?: string | null;
  /** Thread to open before history discovery completes. */
  initialThreadId?: string;
  /** Controlled thread selection; undefined keeps selection internal. */
  threadId?: string;
  /** Fired once for each user-initiated materialized thread change. */
  onThreadChange?: (threadId: string) => void;
  /** Adds the Portfolio page under New chat using the portfolio API. */
  portfolio?: "api";
  /** The page to show. Omit it to let the frame keep its own. */
  page?: AomiPage;
  /** The person opened another page or picked a chat. */
  onPageChange?: (page: AomiPage) => void;
};

type HeaderProps = {
  children?: ReactNode;
  /** Show the control bar in the header */
  withControl?: boolean;
  /** Props to pass to the ControlBar when withControl is true */
  controlBarProps?: Omit<ControlBarProps, "children">;
  /** Whether to show the sidebar toggle button (default: true) */
  showSidebarTrigger?: boolean;
  className?: string;
};

type ComposerProps = {
  children?: ReactNode;
  /** Show inline controls in the composer input area */
  withControl?: boolean;
  /** Props to pass to the ControlBar when withControl is true */
  controlBarProps?: Omit<ControlBarProps, "children">;
  /** Optional empty-state title shown beneath the Aomi mark. */
  welcomeTitle?: string;
  /** Optional empty-state sentence shown beneath the title. */
  welcomeDescription?: string;
  /** Replaces the default empty-state suggestions. Pass a stable array. */
  welcomeSuggestions?: readonly WelcomeSuggestion[];
  /** Hold sending (e.g. while the host restores the account session); the
   * rest of the composer stays usable. */
  sendDisabled?: boolean;
  /** The host is still opening a saved chat; show neither the new-chat screen
   * nor its composer until it arrives. */
  opening?: boolean;
  className?: string;
};

type FrameControlBarProps = ControlBarProps;

// =============================================================================
// Compound Components
// =============================================================================

/** Storage key segment for this account; the same strings earlier releases wrote. */
function storagePartition(account: RuntimeAccount | null | undefined) {
  if (!account) return null;
  return account.kind === "guest" ? `guest:${account.id}` : account.id;
}

/**
 * Root component - provides all context and layout container
 */
const Root: FC<RootProps> = ({
  children,
  width = "100%",
  height = "80vh",
  className,
  style,
  walletPosition = "footer",
  walletFamilies,
  walletConnectLabel,
  walletAccountMenu,
  products,
  currentProductId,
  showSidebar = true,
  defaultSidebarOpen = true,
  backendUrl,
  apiKeyPersistence,
  agent,
  agentTarget,
  clientOptions,
  accountSessionAvailable,
  persistThread,
  threadPersistenceKey,
  threadPersistenceScope,
  initialThreadId,
  displayPersistence,
  threadId,
  onThreadChange,
  portfolio,
  page,
  onPageChange,
}) => {
  if (backendUrl === undefined)
    throw new Error(
      "[aomi] backendUrl is required; pass your API URL explicitly.",
    );
  const frameStyle: CSSProperties = { width, height, ...style };
  const account = useRuntimeAccount();
  const partition = threadPersistenceScope ?? storagePartition(account);
  const actions = useActionCapabilities();
  const commits = useCommitCapabilities();

  return (
    <WidgetStorageProvider
      scope={{
        backendUrl,
        agentScope: agent,
        principal: partition,
      }}
    >
      <AomiRuntimeProvider
        account={account}
        displayPersistence={displayPersistence}
        backendUrl={backendUrl}
        apiKeyPersistence={apiKeyPersistence}
        actions={actions}
        commits={commits}
        agent={agent}
        agentTarget={agentTarget}
        clientOptions={clientOptions}
        accountSessionAvailable={accountSessionAvailable}
        persistThread={persistThread}
        threadPersistenceKey={threadPersistenceKey}
        threadPersistenceScope={partition}
        initialThreadId={initialThreadId}
        {...{ threadId, onThreadChange }}
      >
        <WidgetScope className={className}>
          <CurrentThreadStatus />
          <WalletPickerProvider>
            <DisplayPrefetch />
            <ActivityPanelProvider>
              <FrameNavigationProvider {...{ page, onPageChange }}>
                <OptionalPortfolio source={portfolio}>
                  <SidebarProvider
                    defaultOpen={defaultSidebarOpen}
                    className="h-full min-h-0!"
                  >
                    <div
                      data-testid={testIds.frame}
                      className={cn(
                        "rounded-shell bg-aomi-bg shadow-modal flex h-full w-full overflow-hidden",
                        className,
                      )}
                      style={frameStyle}
                    >
                      <ScheduledProvider
                        viewer={
                          account?.kind === "user" ? account.id : undefined
                        }
                        restoring={account === undefined}
                      >
                        {showSidebar && (
                          <ThreadListSidebar
                            walletPosition={walletPosition}
                            walletFamilies={walletFamilies}
                            walletConnectLabel={walletConnectLabel}
                            walletAccountMenu={walletAccountMenu}
                            products={products}
                            currentProductId={currentProductId}
                          />
                        )}
                        <SidebarInset className="@container relative flex min-h-0 min-w-0 flex-col">
                          {children}
                        </SidebarInset>
                      </ScheduledProvider>
                    </div>
                  </SidebarProvider>
                </OptionalPortfolio>
              </FrameNavigationProvider>
              <NotificationToaster />
            </ActivityPanelProvider>
            <WalletPicker />
          </WalletPickerProvider>
        </WidgetScope>
      </AomiRuntimeProvider>
    </WidgetStorageProvider>
  );
};

function OptionalPortfolio({
  source,
  children,
}: {
  source?: "api";
  children: ReactNode;
}) {
  return source ? <PortfolioProvider>{children}</PortfolioProvider> : children;
}

/**
 * Header component - renders the header with optional control bar
 */
const Header: FC<HeaderProps> = ({
  children,
  withControl,
  controlBarProps,
  showSidebarTrigger = true,
  className,
}) => {
  const { currentThreadId, getThreadMetadata } = useAomiRuntime();
  const marked = useAgentIncludesUnverified();
  const meta = getThreadMetadata(currentThreadId);
  const { page } = useFrameNavigation();
  const currentTitle =
    page.name === "workflows"
      ? "Workflows"
      : page.name === "portfolio"
        ? "Portfolio"
        : meta?.title && meta.title !== "New Chat"
          ? meta.title
          : null;

  return (
    <header
      className={cn(
        "border-aomi-border bg-aomi-bg text-aomi-fg flex h-14 shrink-0 items-center gap-2 border-b px-3 md:px-4",
        className,
      )}
    >
      {showSidebarTrigger && (
        <SidebarTrigger
          data-testid={testIds.sidebarToggle}
          className="shrink-0 max-md:size-9 max-md:[&_svg]:size-5"
        />
      )}
      {currentTitle && (
        <span className="type-row hidden truncate md:block">
          {currentTitle}
        </span>
      )}
      {marked && <UnverifiedAgentMark />}
      <div className="ml-auto flex min-w-0 items-center gap-2.5">
        {withControl && <ControlBar {...controlBarProps} />}
        {children}
      </div>
    </header>
  );
};

// One element for every render: a host re-render (each runtime update) then
// leaves the chat boundary and assistant-ui's provider tree untouched.
const CHAT = (
  <AomiChatBoundary>
    <Thread />
  </AomiChatBoundary>
);

/**
 * Composer component - renders the thread with optional inline controls
 * When withControl={true}, controls appear inline in the composer input area
 */
const Composer: FC<ComposerProps> = ({
  children,
  withControl = false,
  controlBarProps,
  welcomeTitle,
  welcomeDescription,
  welcomeSuggestions,
  sendDisabled = false,
  opening = false,
  className,
}) => {
  const stableControlBarProps = useShallowStable(controlBarProps);
  const { page } = useFrameNavigation();
  // Every thread part reads this context: a new value per host render would
  // re-render the whole transcript on each runtime update.
  const control = useMemo(
    () => ({
      enabled: withControl,
      controlBarProps: stableControlBarProps,
      welcomeTitle,
      welcomeDescription,
      welcomeSuggestions,
      sendDisabled,
      opening,
    }),
    [
      withControl,
      stableControlBarProps,
      welcomeTitle,
      welcomeDescription,
      welcomeSuggestions,
      sendDisabled,
      opening,
    ],
  );
  return (
    <ComposerControlContext.Provider value={control}>
      {page.name === "workflows" ? (
        <ScheduledView tab={page.tab} id={page.id} />
      ) : page.name === "portfolio" ? (
        <PortfolioPage />
      ) : null}
      {/* The chat stays mounted under the page, so its draft and scroll
          survive a visit to either page. */}
      <div
        className={cn(
          "flex flex-1 flex-col overflow-hidden",
          page.name !== "chat" && "hidden",
          className,
        )}
      >
        {CHAT}
        {children}
      </div>
    </ComposerControlContext.Provider>
  );
};

/**
 * ControlBar component - wrapper for the control bar with frame styling
 */
const FrameControlBar: FC<FrameControlBarProps> = (props) => {
  return <ControlBar {...props} />;
};

// =============================================================================
// Default Layout Component (Simple API)
// =============================================================================

type DefaultLayoutProps = Omit<RootProps, "children">;

/**
 * Default layout - controls are inline in the composer input area
 * Usage: <AomiFrame /> or <AomiFrame walletPosition="header" />
 */
const DefaultLayout: FC<DefaultLayoutProps> = ({
  walletPosition = "footer",
  walletFamilies,
  showSidebar = true,
  ...props
}) => {
  // Hide wallet in ControlBar when it's shown in sidebar
  const hideWalletInControlBar = walletPosition !== null;

  return (
    <Root
      walletPosition={walletPosition}
      walletFamilies={walletFamilies}
      showSidebar={showSidebar}
      {...props}
    >
      <Header showSidebarTrigger={showSidebar} />
      <Composer
        withControl
        controlBarProps={{
          hideWallet: hideWalletInControlBar,
          hideNetwork: false,
        }}
      />
    </Root>
  );
};

// =============================================================================
// Export Compound Component
// =============================================================================

export const AomiFrame = Object.assign(DefaultLayout, {
  Root,
  Header,
  Composer,
  ControlBar: FrameControlBar,
});

// Re-export types for consumers
export type {
  RootProps as AomiFrameRootProps,
  HeaderProps as AomiFrameHeaderProps,
  ComposerProps as AomiFrameComposerProps,
  FrameControlBarProps as AomiFrameControlBarProps,
};
