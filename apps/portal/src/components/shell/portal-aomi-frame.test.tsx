import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRef, useState, type ReactNode } from "react";
import {
  MessagePrimitive,
  ThreadListPrimitive,
  ThreadPrimitive,
  useMessage,
} from "@assistant-ui/react";
import { AssistantRuntimeBoundary } from "../../../../../packages/react/src/runtime/assistant-runtime-boundary";

import {
  PortalAomiFrame,
  ThreadUrlBootstrap,
  createThreadUrlNavigation,
} from "./portal-aomi-frame";

const walletKitState = vi.hoisted(() => ({
  current: {
    accountStatus: "loading",
    accountUser: undefined,
  } as {
    accountStatus?: "loading" | "ready" | "error";
    isReady?: boolean;
    accountUser?: { id: string };
    accountGuest?: boolean;
    accountGuestUserId?: string;
    accountGuestAccountId?: string;
  },
}));
const snapshotState = vi.hoisted(() => ({
  current: null as null | { accountId: string },
}));
const frameInstances = vi.hoisted(() => ({ next: 0 }));
const frameScope = vi.hoisted(() => ({
  context: undefined as import("react").Context<boolean> | undefined,
}));
const backendUrlState = vi.hoisted(() => ({
  current: "https://api.example.test",
}));
const requestedAgentState = vi.hoisted(() => ({
  current: {
    agent: null,
    locked: false,
  } as {
    agent: string | null;
    locked: boolean;
    guided?: boolean;
  },
}));
const runtimeState = vi.hoisted(() => ({
  current: {
    currentThreadId: "initial",
    threadMetadata: new Map<string, unknown>(),
    getThreadMetadata: undefined as undefined | ((threadId: string) => unknown),
    selectThread: vi.fn(),
    createThread: vi.fn(async () => "thread-new"),
    showNotification: vi.fn(),
    threadListLoading: false,
    threadListRevalidating: undefined as boolean | undefined,
    threadListError: false,
    isRemoteThread: vi.fn(() => false),
    isRunning: false,
    events: [],
  },
}));
const analytics = vi.hoisted(() => ({ identifyAccount: vi.fn() }));
vi.mock("@aomi-labs/app-kit/analytics", () => analytics);
const portfolio = vi.hoisted(() => ({
  open: false,
  openPage: vi.fn(() => {
    portfolio.open = true;
  }),
  closePage: vi.fn(() => {
    portfolio.open = false;
  }),
}));
const settingsOpenRequest = vi.hoisted(() => ({
  current: undefined as undefined | ((tab: string) => void),
}));

vi.mock("@aomi-labs/react", () => ({
  useAomiRuntime: () => ({
    ...runtimeState.current,
    getThreadMetadata:
      runtimeState.current.getThreadMetadata ??
      ((id: string) => runtimeState.current.threadMetadata.get(id)),
  }),
}));

vi.mock("@aomi-labs/widget/frame", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const Scope = React.createContext(false);
  frameScope.context = Scope;
  return {
    AomiFrame: {
      Root: ({
        accountSessionAvailable,
        agent,
        agentTarget,
        children,
        showSidebar,
        persistThread,
        displayPersistence,
      }: {
        accountSessionAvailable: boolean;
        agent?: string | null;
        agentTarget?: unknown;
        children?: React.ReactNode;
        showSidebar?: boolean;
        persistThread?: boolean;
        displayPersistence?: string;
      }) => {
        const [instance] = React.useState(() => ++frameInstances.next);
        // Renders children: the real Root mounts the Aomi runtime around
        // them, so anything the portal shell nests here must stay nested.
        return (
          <Scope.Provider value={true}>
            <div
              data-account-session-available={String(accountSessionAvailable)}
              data-agent={agent ?? ""}
              data-agent-target={agentTarget ? JSON.stringify(agentTarget) : ""}
              data-instance={instance}
              data-display-persistence={displayPersistence ?? ""}
              data-show-sidebar={String(showSidebar)}
              data-persist-thread={String(persistThread)}
              data-testid="aomi-frame"
            >
              {children}
            </div>
          </Scope.Provider>
        );
      },
      Header: ({ children }: { children?: React.ReactNode }) => (
        <div>{children}</div>
      ),
      Composer: ({
        controlBarProps,
        sendDisabled,
      }: {
        controlBarProps?: {
          routing?: unknown;
          initialAgentTag?: unknown;
        };
        sendDisabled?: boolean;
      }) => (
        <div
          data-send-disabled={String(Boolean(sendDisabled))}
          data-routing={JSON.stringify(controlBarProps?.routing)}
          data-agent-tag={JSON.stringify(
            controlBarProps?.initialAgentTag ?? null,
          )}
          data-testid="composer"
        />
      ),
    },
  };
});

vi.mock("@/lib/portal-client-options", () => ({
  usePortalClientOptions: () => ({}),
  useRequestedAgentConfig: () => requestedAgentState.current,
}));

vi.mock("@aomi-labs/widget/host-composition", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    DEFAULT_SIDEBAR_PRODUCTS: [],
    usePortfolioNavigation: () => portfolio,
    useAomiWalletKit: () => walletKitState.current,
    getBackendUrl: () => backendUrlState.current,
    SvmWalletBindingGate: () => null,
    useAccountSnapshot: () => {
      if (!React.useContext(frameScope.context!))
        throw new Error("Snapshot requires frame scope");
      return [snapshotState.current, vi.fn()];
    },
    HeaderControls: ({
      onOpenSettings,
      onOpenPackages,
      showSettings,
      showLibrary = true,
    }: {
      onOpenSettings: () => void;
      onOpenPackages: () => void;
      showSettings: boolean;
      showLibrary?: boolean;
    }) => (
      <>
        {showLibrary ? (
          <button type="button" onClick={onOpenPackages}>
            Open capability library
          </button>
        ) : null}
        {showSettings ? (
          <button type="button" onClick={onOpenSettings}>
            Open settings
          </button>
        ) : null}
      </>
    ),
    PackagesModal: () => <div data-testid="packages-modal" />,
    SettingsModal: ({
      initialTab,
      initialTopUp,
    }: {
      initialTab?: string;
      initialTopUp?: boolean;
    }) => (
      <div
        data-testid="settings-modal"
        data-tab={initialTab}
        data-topup={String(initialTopUp)}
      />
    ),
    usePortalWalletAccountMenu: () => undefined,
    // Mirrors the widget: a user, a confirmed guest, nobody, or not known yet.
    useRuntimeAccount: () => {
      const wallet = walletKitState.current;
      if (wallet.isReady === false || wallet.accountStatus === "loading")
        return undefined;
      if (wallet.accountUser)
        return { kind: "user", id: wallet.accountUser.id };
      if (
        wallet.accountStatus === "ready" &&
        wallet.accountGuest &&
        wallet.accountGuestUserId
      )
        return { kind: "guest", id: wallet.accountGuestUserId };
      return null;
    },
    useSettingsOpenRequest: (open: (tab: string) => void) => {
      settingsOpenRequest.current = open;
    },
  };
});

// Renders in place so the assertion below can check where the overlay is
// mounted in the React tree; the real component portals it to <body>.
vi.mock("@/components/shell/overlay-portal", () => ({
  OverlayPortal: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/features/general/svm-wallet-binding-gate", () => ({
  SvmWalletBindingGate: () => null,
}));

describe("PortalAomiFrame account bootstrap", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    snapshotState.current = null;
    frameInstances.next = 0;
    backendUrlState.current = "https://api.example.test";
    walletKitState.current = {
      accountStatus: "loading",
      accountUser: undefined,
    };
    requestedAgentState.current = {
      agent: null,
      locked: false,
    };
    settingsOpenRequest.current = undefined;
    window.history.replaceState({}, "", "/");
    runtimeState.current.currentThreadId = "initial";
    runtimeState.current.threadMetadata = new Map();
    runtimeState.current.getThreadMetadata = undefined;
    runtimeState.current.threadListLoading = false;
    runtimeState.current.threadListRevalidating = undefined;
    runtimeState.current.isRunning = false;
    analytics.identifyAccount.mockClear();
  });

  it("names a restored guest for analytics by its canonical account", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: true,
      accountGuestUserId: "ba-guest",
      accountGuestAccountId: "acct-guest",
    };
    render(<PortalAomiFrame />);
    await waitFor(() =>
      expect(analytics.identifyAccount).toHaveBeenCalledWith({
        kind: "guest",
        id: "acct-guest",
      }),
    );
    expect(analytics.identifyAccount).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: "ba-guest" }),
    );
  });

  it("names a visitor who becomes a guest once its first turn ends", async () => {
    walletKitState.current = { accountStatus: "ready" };
    const fetchAccount = vi.fn(async () =>
      Response.json({
        guest: true,
        user: null,
        linkedAccounts: [],
        wallets: [],
        session: {
          carrier: "better_auth",
          betterAuthUserId: "ba-guest",
          accountId: "acct-guest",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchAccount);
    const view = render(<PortalAomiFrame />);
    expect(analytics.identifyAccount).toHaveBeenLastCalledWith(null);
    expect(fetchAccount).not.toHaveBeenCalled();

    // A read while the turn runs can precede the guest; read once it ends.
    runtimeState.current.isRunning = true;
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(fetchAccount).not.toHaveBeenCalled();
    runtimeState.current.isRunning = false;
    await act(async () => view.rerender(<PortalAomiFrame />));
    await waitFor(() =>
      expect(analytics.identifyAccount).toHaveBeenLastCalledWith({
        kind: "guest",
        id: "acct-guest",
      }),
    );
    expect(String(fetchAccount.mock.calls[0]?.[0])).toMatch(/\/v1\/account$/);
  });

  it("shows Settings from the scoped snapshot while pending and hides it on sign-out", () => {
    snapshotState.current = { accountId: "acct-a" };
    const view = render(<PortalAomiFrame />);
    expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
    walletKitState.current = { accountStatus: "ready" };
    view.rerender(<PortalAomiFrame />);
    expect(
      screen.queryByRole("button", { name: "Open settings" }),
    ).not.toBeInTheDocument();
  });

  it("shows the Library to everyone and Settings to a signed-in account", () => {
    walletKitState.current = { accountStatus: "ready" };
    const view = render(<PortalAomiFrame />);
    expect(
      screen.queryByRole("button", { name: "Open settings" }),
    ).not.toBeInTheDocument();
    act(() => {
      screen.getByRole("button", { name: "Open capability library" }).click();
    });
    expect(screen.getByTestId("packages-modal")).toBeInTheDocument();
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open capability library" }),
    ).toBeVisible();
  });

  it("waits for a booting wallet kit with no account status before validating a saved URL", async () => {
    window.history.replaceState({}, "", "/?thread=saved");
    walletKitState.current = { isReady: false };
    runtimeState.current.currentThreadId = "ephemeral";
    runtimeState.current.threadMetadata = new Map();
    runtimeState.current.threadListLoading = false;
    const view = render(<PortalAomiFrame />);
    const initialInstance = screen.getByTestId("aomi-frame").dataset.instance;
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=saved");
    expect(document.querySelector('main[aria-busy="true"]')).not.toBeNull();

    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    runtimeState.current.threadListLoading = true;
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=saved");

    runtimeState.current.threadMetadata = new Map([
      ["saved", { title: "Saved", status: "regular" }],
    ]);
    runtimeState.current.threadListLoading = false;
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(runtimeState.current.selectThread).toHaveBeenCalledWith("saved");
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=saved");
    expect(screen.getByTestId("aomi-frame").dataset.instance).toBe(
      initialInstance,
    );
  });

  it("keeps the same frame and Send available through initial account restoration", async () => {
    const view = render(<PortalAomiFrame />);

    const initialInstance = screen.getByTestId("aomi-frame").dataset.instance;
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(document.querySelector('main[aria-busy="true"]')).not.toBeNull();

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await act(async () => {
      view.rerender(<PortalAomiFrame />);
    });

    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "true",
    );
    expect(document.querySelector('main[aria-busy="true"]')).toBeNull();
    expect(screen.getByTestId("aomi-frame").dataset.instance).toBe(
      initialInstance,
    );
  });

  it("holds Send for a linked target until account and thread restoration settle", async () => {
    window.history.replaceState({}, "", "/?thread=saved");
    runtimeState.current.threadListLoading = true;
    const view = render(<PortalAomiFrame />);
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "true",
    );
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "true",
    );
    runtimeState.current.currentThreadId = "saved";
    runtimeState.current.threadMetadata = new Map([
      ["saved", { title: "Saved", status: "regular" }],
    ]);
    runtimeState.current.threadListLoading = false;
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
  });

  it("mounts settings inside the frame so it can read the Aomi runtime", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    render(<PortalAomiFrame />);

    await act(async () => {
      screen.getByRole("button", { name: "Open settings" }).click();
    });

    // Rendered as a sibling of the frame, the settings account tab sees no
    // runtime and reports "Open a chat thread before enabling automatic
    // signing." with a chat open. It must stay a descendant.
    expect(screen.getByTestId("aomi-frame")).toContainElement(
      screen.getByTestId("settings-modal"),
    );
  });

  it("mounts the anonymous frame after a signed-out lookup resolves", async () => {
    const view = render(<PortalAomiFrame />);

    walletKitState.current = {
      accountStatus: "error",
      accountUser: undefined,
    };
    await act(async () => {
      view.rerender(<PortalAomiFrame />);
    });

    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-persist-thread",
      "false",
    );
  });

  it("keeps regular chat controls out of the guided startup until a user is known", () => {
    requestedAgentState.current = { agent: null, locked: false, guided: true };
    walletKitState.current = { accountStatus: "loading" };
    const view = render(<PortalAomiFrame />);
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-show-sidebar",
      "false",
    );
    expect(screen.queryByText("Open capability library")).toBeNull();
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-show-sidebar",
      "true",
    );
  });

  it("keeps the Chat shell mounted while the shared account read restores a guest", async () => {
    backendUrlState.current = "/";
    walletKitState.current = { accountStatus: "loading" };
    const fetchSession = vi.fn();
    vi.stubGlobal("fetch", fetchSession);
    const view = render(<PortalAomiFrame />);
    const frame = screen.getByTestId("aomi-frame");
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(screen.getByTestId("portal-shell")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: true,
      accountGuestUserId: "guest-1",
    };
    await act(async () => view.rerender(<PortalAomiFrame />));
    expect(screen.getByTestId("aomi-frame")).toBe(frame);
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(screen.getByTestId("portal-shell")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(frame).toHaveAttribute("data-account-session-available", "true");
    expect(frame).toHaveAttribute("data-persist-thread", "false");
    expect(frame).toHaveAttribute("data-display-persistence", "account");
    expect(fetchSession).not.toHaveBeenCalled();
  });

  it("unblocks the Chat frame after a failed account read without trusting guest metadata", () => {
    walletKitState.current = {
      accountStatus: "error",
      accountGuest: true,
      accountGuestUserId: "old-guest",
    };
    render(<PortalAomiFrame />);
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
  });

  it("does not unlock guest history for metadata without a confirmed guest session", () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: false,
      accountGuestUserId: "other-user",
    };
    render(<PortalAomiFrame />);
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
  });

  it("talks to aomi/main, with no routed agent", () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };

    render(<PortalAomiFrame />);

    expect(JSON.parse(screen.getByTestId("composer").dataset.routing!)).toEqual(
      {},
    );
  });

  it("pre-tags an unlocked ?agent= link instead of routing to it", () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    requestedAgentState.current = {
      agent: "aomi/credential-demo",
      locked: false,
    };

    render(<PortalAomiFrame />);

    const composer = screen.getByTestId("composer");
    expect(JSON.parse(composer.dataset.routing!)).toEqual({});
    expect(JSON.parse(composer.dataset.agentTag!)).toEqual({
      agent: "aomi/credential-demo",
    });
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-agent-target",
      "",
    );
  });

  it("waits for the expected account before opening checkout", () => {
    window.history.replaceState(
      {},
      "",
      "/?topup=credits&expectedAccount=acct-a",
    );
    const view = render(<PortalAomiFrame />);
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    expect(window.location.search).toBe("");
  });

  it("closes the consumed checkout handoff when its owner changes", () => {
    window.history.replaceState(
      {},
      "",
      "/?topup=credits&expectedAccount=acct-a",
    );
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    const view = render(<PortalAomiFrame />);
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    walletKitState.current = { isReady: false, accountStatus: "loading" };
    view.rerender(<PortalAomiFrame />);
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-b" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your Aomi account changed",
    );
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.queryByTestId("settings-modal")).toBeNull();
  });

  it("does not open checkout for a different canonical account", () => {
    window.history.replaceState(
      {},
      "",
      "/?topup=credits&expectedAccount=acct-a",
    );
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-b" },
    };
    render(<PortalAomiFrame />);
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your Aomi account changed",
    );
    expect(window.location.search).toBe("");
  });

  it("opens account settings for the confirmed account", () => {
    window.history.replaceState(
      {},
      "",
      "/?settings=account&expectedAccount=acct-a",
    );
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    render(<PortalAomiFrame />);
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "account",
    );
  });

  it("opens a credit top-up handoff and retains it through sign-in", () => {
    window.history.replaceState({}, "", "/?topup=credits&agent=demo");
    const view = render(<PortalAomiFrame />);
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "usage",
    );
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    expect(window.location.search).toBe("?agent=demo");
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    view.rerender(<PortalAomiFrame />);
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
  });

  it("opens Settings on the tab an in-chat control requests", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    render(<PortalAomiFrame />);

    await act(async () => {
      settingsOpenRequest.current?.("policy");
    });

    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "policy",
    );
  });

  it("opens Settings on the tab a ?settings= link names, once", async () => {
    window.history.replaceState({}, "", "/?settings=account");
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    render(<PortalAomiFrame />);

    expect(await screen.findByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "account",
    );
    expect(window.location.search).toBe("");
  });

  it("preserves the shell while sign-in establishes an account scope", async () => {
    walletKitState.current = {
      accountStatus: "error",
      accountUser: undefined,
    };
    const view = render(<PortalAomiFrame />);
    const initialInstance = screen
      .getByTestId("aomi-frame")
      .getAttribute("data-instance");

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await act(async () => {
      view.rerender(<PortalAomiFrame />);
    });

    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-instance",
      initialInstance,
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "true",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-persist-thread",
      "false",
    );
  });

  it("preserves the shell while authenticated account scopes change or sign out", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    const view = render(<PortalAomiFrame />);
    const accountAInstance = screen
      .getByTestId("aomi-frame")
      .getAttribute("data-instance");

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-b" },
    };
    await act(async () => {
      view.rerender(<PortalAomiFrame />);
    });
    const accountBInstance = screen
      .getByTestId("aomi-frame")
      .getAttribute("data-instance");
    expect(accountBInstance).toBe(accountAInstance);
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-persist-thread",
      "false",
    );

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: undefined,
    };
    await act(async () => {
      view.rerender(<PortalAomiFrame />);
    });
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-instance",
      accountBInstance,
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-persist-thread",
      "false",
    );
  });

  it("silently drops the old chat URL after account sign-out", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    runtimeState.current.currentThreadId = "owned-chat";
    runtimeState.current.threadMetadata = new Map([
      ["owned-chat", { title: "Hello", status: "regular" }],
    ]);
    window.history.replaceState({}, "", "/?thread=owned-chat&agent=search");
    const view = render(<PortalAomiFrame />);
    runtimeState.current.showNotification.mockClear();
    runtimeState.current.selectThread.mockClear();
    runtimeState.current.createThread.mockClear();

    walletKitState.current = { accountStatus: "ready" };
    runtimeState.current.currentThreadId = "fresh-guest-chat";
    runtimeState.current.threadMetadata = new Map();
    await act(async () => view.rerender(<PortalAomiFrame />));

    expect(window.location.search).toBe("?agent=search");
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
  });

  it("isolates a locked project chat to its agent", () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    requestedAgentState.current = {
      agent: "aomi/goal-digger",
      locked: true,
    };

    render(<PortalAomiFrame />);

    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-agent",
      "aomi/goal-digger",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-show-sidebar",
      "true",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-agent-target",
      JSON.stringify({ agent: "aomi/goal-digger" }),
    );
    expect(JSON.parse(screen.getByTestId("composer").dataset.routing!)).toEqual(
      { defaultAgent: "aomi/goal-digger" },
    );
    expect(JSON.parse(screen.getByTestId("composer").dataset.agentTag!)).toBe(
      null,
    );
  });
});

describe("ThreadUrlBootstrap", () => {
  function RuntimeMessage() {
    const id = useMessage((message) => message.id);
    return <MessagePrimitive.Root>{id}</MessagePrimitive.Root>;
  }

  function RuntimeUrlHarness() {
    const [threadId, setThreadId] = useState("saved");
    const [navigation] = useState(createThreadUrlNavigation);
    const restore = useRef<(text: string) => void>(() => {});
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: threadId,
      threadMetadata: new Map([
        ["saved", { title: "Saved", status: "regular" }],
        ["new", { title: "New Chat", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => threadId === "saved"),
      selectThread: vi.fn((id: string) => setThreadId(id)),
      createThread: vi.fn(async () => {
        setThreadId("new");
        return "new";
      }),
    };
    return (
      <AssistantRuntimeBoundary
        key={threadId}
        restoreComposerText={restore}
        adapter={{
          messages:
            threadId === "saved"
              ? [
                  {
                    id: "saved-message",
                    role: "user",
                    content: [{ type: "text", text: "Saved conversation" }],
                  },
                ]
              : [],
          convertMessage: (message) => message,
          onNew: vi.fn(),
          adapters: {
            threadList: {
              threadId,
              threads: [{ id: "saved", title: "Saved", status: "regular" }],
              onSwitchToNewThread: () => setThreadId("new"),
              onSwitchToThread: (id: string) => setThreadId(id),
            },
          },
        }}
      >
        <ThreadUrlBootstrap navigation={navigation} />
        <ThreadListPrimitive.New>New chat</ThreadListPrimitive.New>
        <ThreadPrimitive.Root>
          <ThreadPrimitive.Messages
            components={{ UserMessage: RuntimeMessage }}
          />
        </ThreadPrimitive.Root>
      </AssistantRuntimeBoundary>
    );
  }

  afterEach(() => {
    portfolio.open = false;
    window.history.replaceState({}, "", "/");
    runtimeState.current = {
      currentThreadId: "initial",
      threadMetadata: new Map<string, unknown>(),
      getThreadMetadata: undefined,
      selectThread: vi.fn(),
      createThread: vi.fn(async () => "thread-new"),
      showNotification: vi.fn(),
      threadListLoading: false,
      threadListError: false,
      isRemoteThread: vi.fn(() => false),
      events: [],
    };
  });

  it("keeps Portfolio open when account restoration replaces the wallet provider", () => {
    window.history.replaceState({}, "", "/?page=portfolio&agent=default");
    runtimeState.current.threadListLoading = true;
    const navigation = createThreadUrlNavigation();
    const view = render(
      <ThreadUrlBootstrap ready={false} navigation={navigation} />,
    );
    expect(portfolio.open).toBe(true);
    portfolio.open = false;
    view.rerender(<ThreadUrlBootstrap key="account" navigation={navigation} />);
    expect(portfolio.open).toBe(true);
    runtimeState.current.threadListLoading = false;
    view.rerender(<ThreadUrlBootstrap key="account" navigation={navigation} />);
    expect(window.location.search).toBe("?page=portfolio&agent=default");
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
  });

  it("keeps Portfolio, the saved chat and New chat in separate history entries", async () => {
    window.history.replaceState({}, "", "/?agent=default&thread=saved#anchor");
    const push = vi.spyOn(window.history, "pushState");
    const view = render(<RuntimeUrlHarness />);
    portfolio.open = true;
    view.rerender(<RuntimeUrlHarness />);
    expect(window.location.search).toBe("?agent=default&page=portfolio");
    expect(window.location.hash).toBe("#anchor");
    expect(screen.getByText("saved-message")).toBeInTheDocument();
    portfolio.open = false;
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(window.location.search).toBe("?agent=default");
    await act(async () => window.history.back());
    await waitFor(() => expect(portfolio.open).toBe(true));
    await act(async () => window.history.back());
    await waitFor(() =>
      expect(screen.getByText("saved-message")).toBeVisible(),
    );
    expect(portfolio.open).toBe(false);
    expect(window.location.search).toBe("?agent=default&thread=saved");
    await act(async () => window.history.forward());
    await waitFor(() => expect(portfolio.open).toBe(true));
    await act(async () => window.history.forward());
    await waitFor(() => expect(screen.queryByText("saved-message")).toBeNull());
    expect(portfolio.open).toBe(false);
    expect(push).toHaveBeenCalledTimes(2);
    push.mockRestore();
  });

  it("lets a Portfolio click supersede a linked chat still being validated", () => {
    window.history.replaceState({}, "", "/?thread=saved");
    runtimeState.current.threadListLoading = true;
    const view = render(<ThreadUrlBootstrap />);
    portfolio.open = true;
    view.rerender(<ThreadUrlBootstrap />);
    expect(window.location.search).toBe("?page=portfolio");
    runtimeState.current.threadListLoading = false;
    view.rerender(<ThreadUrlBootstrap />);
    expect(portfolio.open).toBe(true);
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
  });

  it("prioritizes linked chat handoffs over a stale page parameter", () => {
    window.history.replaceState({}, "", "/?page=portfolio&thread=saved");
    render(<RuntimeUrlHarness />);
    expect(portfolio.open).toBe(false);
    expect(window.location.search).toBe("?thread=saved");
  });

  it("waits for remote metadata before selecting a linked MCP thread", async () => {
    window.history.replaceState({}, "", "/?thread=mcp-linked");
    runtimeState.current.threadListLoading = true;
    const view = render(<ThreadUrlBootstrap />);
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();

    runtimeState.current = {
      ...runtimeState.current,
      threadMetadata: new Map([["mcp-linked", {}]]),
      threadListLoading: false,
    };
    await act(async () => {
      view.rerender(<ThreadUrlBootstrap />);
    });

    expect(runtimeState.current.selectThread).toHaveBeenCalledOnce();
    expect(runtimeState.current.selectThread).toHaveBeenCalledWith(
      "mcp-linked",
    );
  });

  it("validates a linked thread against published metadata before the rendered map catches up", () => {
    window.history.replaceState({}, "", "/?thread=published");
    runtimeState.current.threadMetadata = new Map();
    runtimeState.current.getThreadMetadata = () => ({
      title: "Published",
      status: "regular",
    });
    render(<ThreadUrlBootstrap />);
    expect(runtimeState.current.selectThread).toHaveBeenCalledWith("published");
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=published");
  });

  it("rejects an actually archived linked thread even when a rendered map still lists it", () => {
    window.history.replaceState({}, "", "/?thread=archived");
    runtimeState.current.threadMetadata = new Map([
      ["archived", { title: "Old", status: "regular" }],
    ]);
    runtimeState.current.getThreadMetadata = () => ({
      title: "Old",
      status: "archived",
    });
    render(<ThreadUrlBootstrap />);
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(runtimeState.current.showNotification).toHaveBeenCalledOnce();
    expect(runtimeState.current.createThread).toHaveBeenCalledOnce();
    expect(window.location.search).toBe("");
  });

  it("clears the saved URL on real New chat and restores messages through browser back and forward", async () => {
    window.history.replaceState({}, "", "/?agent=default&thread=saved");
    const push = vi.spyOn(window.history, "pushState");
    render(<RuntimeUrlHarness />);
    expect(screen.getByText("saved-message")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    await waitFor(() => expect(window.location.search).toBe("?agent=default"));
    expect(screen.queryByText("saved-message")).not.toBeInTheDocument();

    await act(async () => {
      window.history.back();
    });
    await waitFor(() =>
      expect(screen.getByText("saved-message")).toBeVisible(),
    );
    expect(window.location.search).toBe("?agent=default&thread=saved");

    await act(async () => {
      window.history.forward();
    });
    await waitFor(() =>
      expect(screen.queryByText("saved-message")).not.toBeInTheDocument(),
    );
    expect(window.location.search).toBe("?agent=default");
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
  });

  it("waits for live history to validate a URL even when the cached list is visible", () => {
    window.history.replaceState({}, "", "/?thread=saved-chat");
    runtimeState.current.threadListLoading = false;
    runtimeState.current.threadListRevalidating = true;
    const view = render(<ThreadUrlBootstrap />);
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=saved-chat");
    runtimeState.current.threadMetadata = new Map([
      ["saved-chat", { title: "Saved", status: "regular" }],
    ]);
    runtimeState.current.threadListRevalidating = false;
    view.rerender(<ThreadUrlBootstrap />);
    expect(runtimeState.current.selectThread).toHaveBeenCalledWith(
      "saved-chat",
    );
  });

  it("does not inspect another account's URL while its session is restoring", () => {
    window.history.replaceState({}, "", "/?thread=account-a-chat");
    render(<ThreadUrlBootstrap ready={false} />);
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=account-a-chat");
  });

  it("preserves a saved chat selected while the account is restoring on a blank URL", () => {
    window.history.replaceState({}, "", "/");
    const view = render(<ThreadUrlBootstrap ready={false} />);
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: "saved-chat",
      threadMetadata: new Map([
        ["saved-chat", { title: "Saved chat", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => true),
    };
    view.rerender(<ThreadUrlBootstrap ready={false} />);
    view.rerender(<ThreadUrlBootstrap />);
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?thread=saved-chat");
  });

  it("honors browser navigation to New chat while the account is restoring", () => {
    window.history.replaceState({}, "", "/?thread=saved-chat");
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: "saved-chat",
      threadMetadata: new Map([
        ["saved-chat", { title: "Saved chat", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => true),
    };
    const view = render(<ThreadUrlBootstrap ready={false} />);
    act(() => {
      window.history.replaceState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    view.rerender(<ThreadUrlBootstrap />);
    expect(runtimeState.current.createThread).toHaveBeenCalledOnce();
    expect(window.location.search).toBe("");
  });

  it("does not replace browser navigation when a router render precedes popstate", async () => {
    window.history.replaceState({}, "", "/?agent=hoodit&thread=saved");
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: "saved",
      threadMetadata: new Map([
        ["saved", { title: "Saved", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => true),
    };
    const view = render(<ThreadUrlBootstrap />);
    const push = vi.spyOn(window.history, "pushState");
    window.history.replaceState({}, "", "/?agent=hoodit");
    runtimeState.current.threadMetadata = new Map(
      runtimeState.current.threadMetadata,
    );
    view.rerender(<ThreadUrlBootstrap />);
    expect(window.location.search).toBe("?agent=hoodit");
    expect(runtimeState.current.createThread).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it.each(["missing", "archived"])(
    "settles an unavailable %s URL on a new chat",
    async (kind) => {
      window.history.replaceState({}, "", "/?agent=default&thread=unavailable");
      if (kind === "archived")
        runtimeState.current.threadMetadata = new Map([
          ["unavailable", { status: "archived", title: "Old chat" }],
        ]);
      render(<ThreadUrlBootstrap />);
      expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
      expect(runtimeState.current.createThread).toHaveBeenCalledOnce();
      expect(runtimeState.current.showNotification).toHaveBeenCalledOnce();
      expect(window.location.search).toBe("?agent=default");
    },
  );

  it("preserves an established chat URL during repeated submissions", async () => {
    window.history.replaceState({}, "", "/?thread=saved-chat");
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: "saved-chat",
      threadMetadata: new Map([
        ["saved-chat", { title: "Saved chat", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => true),
    };
    const push = vi.spyOn(window.history, "pushState");
    const view = render(<ThreadUrlBootstrap />);
    runtimeState.current.threadMetadata = new Map([
      ["saved-chat", { title: "Saved chat", status: "regular", pending: true }],
    ]);
    view.rerender(<ThreadUrlBootstrap />);
    runtimeState.current.threadMetadata = new Map([
      [
        "saved-chat",
        { title: "Saved chat", status: "regular", pending: false },
      ],
    ]);
    view.rerender(<ThreadUrlBootstrap />);
    expect(window.location.search).toBe("?thread=saved-chat");
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("opens a browser-back target once without adding a second history entry", async () => {
    runtimeState.current = {
      ...runtimeState.current,
      currentThreadId: "chat-b",
      threadMetadata: new Map([
        ["chat-a", { title: "A", status: "regular" }],
        ["chat-b", { title: "B", status: "regular" }],
      ]),
      isRemoteThread: vi.fn(() => true),
    };
    window.history.replaceState({}, "", "/?thread=chat-b");
    const view = render(<ThreadUrlBootstrap />);
    const push = vi.spyOn(window.history, "pushState");
    await act(async () => {
      window.history.replaceState({}, "", "/?thread=chat-a");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(runtimeState.current.selectThread).toHaveBeenCalledOnce();
    runtimeState.current.currentThreadId = "chat-a";
    view.rerender(<ThreadUrlBootstrap />);
    expect(window.location.search).toBe("?thread=chat-a");
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });
});
