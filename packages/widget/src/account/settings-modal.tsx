"use client";

import { Notice } from "@/ui/aomi/notice";
import { cn } from "@/lib/cn";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import {
  BellIcon,
  CreditCardIcon,
  PlugsIcon,
  ScrollIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  UserCircleIcon,
} from "@/icons/ui-icons";
import { useAomiWalletKit } from "@/wallet/context";
import { AomiButton } from "@/ui/aomi/button";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import {
  ModalHeader,
  ModalNav,
  ModalNavItem,
  ModalShell,
  ModalSidebar,
  ModalToolsContext,
} from "@/ui/aomi/modal-shell";
import { GeneralSettings } from "./general-settings";
import { BillingSettings } from "@/account/usage/billing-settings";
import { PolicyPage } from "@/account/policy/policy-page";
import { useAomiSession, type AomiSessionStatus } from "./aomi-session-bridge";
/**
 * Tab ids are stable deep-link keys; "policy" is labelled Safety and
 * "policies" holds the agent wallets' policies.
 */
import {
  SettingsNavContext,
  type PolicyFocus,
  type SettingsTab,
} from "./settings-events";

// Load with their tab, off the host bundle.
const AccountSettings = lazy(() =>
  import("./account-settings").then((module) => ({
    default: module.AccountSettings,
  })),
);
const ConnectionsSettings = lazy(() =>
  import("@/account/connections/connections-settings").then((module) => ({
    default: module.ConnectionsSettings,
  })),
);
const Notifications = lazy(() =>
  import("./notifications").then(({ Notifications }) => ({
    default: Notifications,
  })),
);
const PoliciesSettings = lazy(() =>
  import("@/account/policies/policies-settings").then((module) => ({
    default: module.PoliciesSettings,
  })),
);

export type { PolicyFocus, SettingsTab };

const NAV: {
  id: SettingsTab;
  label: string;
  Icon: ComponentType<{ className?: string }>;
}[] = [
  {
    id: "general",
    label: "General",
    Icon: SlidersHorizontalIcon,
  },
  {
    id: "account",
    label: "Account",
    Icon: UserCircleIcon,
  },
  {
    id: "connections",
    label: "Connections",
    Icon: PlugsIcon,
  },
  { id: "notifications", label: "Notifications", Icon: BellIcon },
  {
    id: "policies",
    label: "Policies",
    Icon: ScrollIcon,
  },
  {
    id: "policy",
    label: "Safety",
    Icon: ShieldCheckIcon,
  },
  {
    id: "usage",
    label: "Billing",
    Icon: CreditCardIcon,
  },
];

/** A phone page turning in, from the side it lives on. */
const turnIn =
  "max-md:animate-in max-md:fade-in-0 duration-base ease-aomi motion-reduce:animate-none";

function GateAction({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) {
  return (
    <AomiButton variant="primary" onClick={onClick}>
      {children}
    </AomiButton>
  );
}

function GateNotice({
  status,
  walletConnected,
  detail,
  onRetry,
  onConnect,
}: {
  status: Exclude<AomiSessionStatus, "ready" | "establishing">;
  walletConnected?: boolean;
  detail?: string;
  onRetry: () => void;
  onConnect?: () => void;
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      {status === "anonymous" && walletConnected && (
        <>
          <span className="type-row text-aomi-fg">Finish signing in</span>
          <span className="type-meta text-aomi-muted max-w-sm">
            Sign in to see your settings.
          </span>
          {detail && <Notice className="max-w-sm text-left">{detail}</Notice>}
          <GateAction onClick={onRetry}>Sign in</GateAction>
        </>
      )}
      {status === "anonymous" && !walletConnected && (
        <>
          <span className="type-row text-aomi-fg">Sign in</span>
          <span className="type-meta text-aomi-muted max-w-sm">
            Sign in to see your settings.
          </span>
          {onConnect && <GateAction onClick={onConnect}>Sign in</GateAction>}
        </>
      )}
      {status === "error" && (
        <>
          <span className="type-meta text-aomi-muted">
            Couldn’t connect your account. Please try again.
          </span>
          <GateAction onClick={onRetry}>Retry</GateAction>
        </>
      )}
    </div>
  );
}

/** Settings shares Library's persistent sidebar and quiet directory surfaces. */
export function SettingsModal({
  onClose,
  initialTab = "general",
  tab: controlled,
  onTabChange,
  accountOnly = false,
  initialTopUp = false,
  policyFocus,
  buildChannelsUrl,
}: {
  buildChannelsUrl?: string;
  onClose: () => void;
  initialTab?: SettingsTab;
  /** The open tab, for a host that keeps it in its URL. */
  tab?: SettingsTab;
  onTabChange?: (tab: SettingsTab) => void;
  /** The wallet and policy the Policies tab opens on. */
  policyFocus?: PolicyFocus;
  accountOnly?: boolean;
  initialTopUp?: boolean;
}) {
  const [own, setOwn] = useState<SettingsTab>(
    accountOnly ? "account" : initialTab,
  );
  const tab = controlled ?? own;
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  const { status, retry } = useAomiSession();
  const adapter = useAomiWalletKit();
  const [visited, setVisited] = useState<SettingsTab[]>([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);
  const [channel, setChannel] = useState<string>();
  const selectTab = (next: SettingsTab, focus?: string) => {
    setChannel(focus);
    setOwn(next);
    onTabChange?.(next);
  };
  const hadSession = useRef(status === "ready");
  useEffect(() => {
    if (status === "ready") hadSession.current = true;
    else if (status === "anonymous" && hadSession.current) onClose();
  }, [status, onClose]);
  // Phones show the sections or one of them, never both. A link to a section
  // opens on it.
  const [phone, setPhone] = useState({
    list: !accountOnly && tab === "general",
    moved: false,
  });
  const turnTo = (list: boolean) => setPhone({ list, moved: true });
  const pages = useRef<HTMLDivElement>(null);
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  // What was pressed is gone: focus goes to its counterpart, if it shows.
  useEffect(() => {
    if (phone.moved)
      pages.current
        ?.querySelector<HTMLElement>(
          phone.list ? "nav [aria-pressed=true]" : "[data-back]",
        )
        ?.focus({ preventScroll: true });
  }, [phone]);
  const activeNav = NAV.find((item) => item.id === tab) ?? NAV[0];

  const renderContent = () => {
    if (status === "establishing" && !hadSession.current) {
      return <LoadingRows label="Connecting your account" rows={4} />;
    }
    if (status === "anonymous" || (status === "error" && !hadSession.current)) {
      return (
        <GateNotice
          status={status}
          walletConnected={adapter.identity.isConnected}
          detail={adapter.accountError}
          onRetry={retry}
          onConnect={() => {
            void adapter.connect?.();
          }}
        />
      );
    }

    return (
      // Every tab fills the pane on the header's px-6 edges; pages never set
      // their own width.
      <div
        data-settings-column
        className="flex w-full flex-1 flex-col px-4 pt-1 pb-6 md:px-6"
        key={adapter.accountUser?.id ?? "session"}
      >
        {status === "error" && (
          <div className="border-aomi-border bg-aomi-surface-2 text-aomi-muted type-meta rounded-control mb-5 flex items-center justify-between gap-3 border px-3.5 py-2.5">
            <span>Couldn’t refresh. Some data may be old.</span>
            <AomiButton variant="ghost" size="sm" onClick={retry}>
              Retry
            </AomiButton>
          </div>
        )}
        {NAV.filter(({ id }) => visited.includes(id)).map(({ id }) => (
          <div
            key={id}
            hidden={tab !== id}
            className={cn(
              "flex flex-1 flex-col",
              tab === id && "animate-in-fade",
            )}
          >
            {id === "general" ? (
              <GeneralSettings
                onManageAccount={() => selectTab("account")}
                onViewBilling={() => selectTab("usage")}
              />
            ) : id === "account" ? (
              <Suspense
                fallback={<LoadingRows label="Loading your account" rows={4} />}
              >
                <AccountSettings onClose={onClose} />
              </Suspense>
            ) : id === "connections" ? (
              <Suspense
                fallback={<LoadingRows label="Loading connections" rows={4} />}
              >
                <ConnectionsSettings
                  buildChannelsUrl={buildChannelsUrl}
                  active={tab === "connections"}
                  onNotifications={(key) => selectTab("notifications", key)}
                />
              </Suspense>
            ) : id === "notifications" ? (
              <Suspense
                fallback={
                  <LoadingRows label="Loading notifications" rows={3} />
                }
              >
                {tab === "notifications" && <Notifications focus={channel} />}
              </Suspense>
            ) : id === "policies" ? (
              <Suspense
                fallback={<LoadingRows label="Loading policies" rows={4} />}
              >
                <PoliciesSettings
                  active={tab === "policies"}
                  focus={policyFocus}
                />
              </Suspense>
            ) : id === "usage" ? (
              <BillingSettings initialTopUp={initialTopUp} />
            ) : (
              <PolicyPage />
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <ModalShell
      labelledBy="settings-title"
      dismissLabel="Dismiss settings"
      closeLabel="Close settings"
      onClose={onClose}
    >
      <div ref={pages} className="contents">
        <ModalSidebar
          title="Settings"
          titleId="settings-title"
          className={
            phone.list
              ? cn(
                  "max-md:row-span-2 max-md:border-b-0",
                  phone.moved && "max-md:slide-in-from-left-4",
                  phone.moved && turnIn,
                )
              : "max-md:hidden"
          }
        >
          <ModalNav opens label="Settings sections" className="mt-1">
            {NAV.filter((item) => !accountOnly || item.id === "account").map(
              ({ id, label, Icon }) => (
                <ModalNavItem
                  key={id}
                  label={label}
                  icon={Icon}
                  active={id === tab}
                  onClick={() => {
                    selectTab(id);
                    if (phone.list) turnTo(false);
                  }}
                />
              ),
            )}
          </ModalNav>
        </ModalSidebar>

        <section
          className={cn(
            "flex min-h-0 min-w-0 flex-col max-md:row-span-2",
            phone.list && "max-md:hidden",
            phone.moved && !phone.list && "max-md:slide-in-from-right-4",
            phone.moved && !phone.list && turnIn,
          )}
        >
          <ModalHeader
            title={activeNav.label}
            toolsRef={setTools}
            onBack={accountOnly ? undefined : () => turnTo(true)}
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <SettingsNavContext.Provider value={accountOnly ? null : selectTab}>
              <ModalToolsContext.Provider value={tools}>
                {renderContent()}
              </ModalToolsContext.Provider>
            </SettingsNavContext.Provider>
          </div>
        </section>
      </div>
    </ModalShell>
  );
}
