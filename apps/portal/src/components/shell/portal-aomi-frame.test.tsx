import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { RouterProvider } from "@tanstack/react-router";

import { PortalAomiFrame } from "./portal-aomi-frame";
import { mountPortal } from "./portal-test-router";

const walletKitState = vi.hoisted(() => ({
  current: {
    accountStatus: "loading",
    accountUser: undefined,
  } as {
    accountStatus?: "loading" | "ready" | "error";
    isReady?: boolean;
    accountUser?: { id: string };
    refreshAccount?: () => Promise<void>;
    accountGuest?: boolean;
    accountGuestUserId?: string;
    accountGuestAccountId?: string;
    identity?: { isConnected: boolean };
  },
}));
const pickerState = vi.hoisted(() => ({ open: false }));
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
const analytics = vi.hoisted(() => ({
  identifyAccount: vi.fn(),
  useCookieConsent: () => ({ showBanner: false }),
}));
vi.mock("@aomi-labs/app-kit/analytics", () => analytics);
vi.mock("@/components/analytics/analytics", () => ({
  CookieConsent: () => null,
  CookieLine: () => null,
}));
const settingsOpenRequest = vi.hoisted(() => ({
  current: undefined as undefined | ((tab: string) => void),
}));

vi.mock("./use-onboarding", () => ({
  usePortalOnboarding: (enabled: boolean) => (enabled ? {} : undefined),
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
        className,
        onboarding,
        onPageChange,
        accountSessionAvailable,
        agent,
        agentTarget,
        children,
        showSidebar,
        persistThread,
        displayPersistence,
      }: {
        className?: string;
        onboarding?: object;
        onPageChange: (page: { name: "chat" }) => void;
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
              className={className}
              data-guided={String(Boolean(onboarding))}
              data-account-session-available={String(accountSessionAvailable)}
              data-agent={agent ?? ""}
              data-agent-target={agentTarget ? JSON.stringify(agentTarget) : ""}
              data-instance={instance}
              data-display-persistence={displayPersistence ?? ""}
              data-show-sidebar={String(showSidebar)}
              data-persist-thread={String(persistThread)}
              data-testid="aomi-frame"
            >
              <button onClick={() => onPageChange({ name: "chat" })}>
                New chat
              </button>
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
}));

vi.mock("@aomi-labs/widget/host-composition", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const { AomiButton, Notice } = await vi.importActual<
    typeof import("@aomi-labs/widget/controls")
  >("@aomi-labs/widget/controls");
  return {
    AomiButton,
    Notice,
    DEFAULT_SIDEBAR_PRODUCTS: [],
    useAomiWalletKit: () => walletKitState.current,
    useWalletPicker: () => pickerState,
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
    AgentGuide: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
      open ? <button onClick={onClose}>Close guide</button> : null,
    PackagesModal: () => <div data-testid="packages-modal" />,
    SettingsModal: ({
      tab,
      initialTopUp,
      onClose,
    }: {
      tab?: string;
      initialTopUp?: boolean;
      onClose: () => void;
    }) => (
      <div
        data-testid="settings-modal"
        data-tab={tab}
        data-topup={String(initialTopUp)}
      >
        <button type="button" onClick={onClose}>
          Close settings
        </button>
      </div>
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

const show = () => mountPortal(PortalAomiFrame);

describe("PortalAomiFrame account bootstrap", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    snapshotState.current = null;
    pickerState.open = false;
    frameInstances.next = 0;
    backendUrlState.current = "https://api.example.test";
    walletKitState.current = {
      accountStatus: "loading",
      accountUser: undefined,
    };
    settingsOpenRequest.current = undefined;
    window.history.replaceState({}, "", "/");
    runtimeState.current.currentThreadId = "initial";
    runtimeState.current.threadMetadata = new Map();
    runtimeState.current.getThreadMetadata = undefined;
    runtimeState.current.threadListLoading = false;
    runtimeState.current.threadListRevalidating = undefined;
    runtimeState.current.isRunning = false;
    runtimeState.current.threadListError = false;
    runtimeState.current.isRemoteThread.mockReturnValue(false);
    analytics.identifyAccount.mockClear();
  });

  it("names a restored guest for analytics by its canonical account", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: true,
      accountGuestUserId: "ba-guest",
      accountGuestAccountId: "acct-guest",
    };
    await show();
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

  it("refreshes the shared identity after a visitor finishes a first turn", async () => {
    const refreshAccount = vi.fn();
    walletKitState.current = { accountStatus: "ready", refreshAccount };
    const view = await show();
    runtimeState.current.isRunning = true;
    await view.rerender();
    expect(refreshAccount).not.toHaveBeenCalled();
    runtimeState.current.isRunning = false;
    await view.rerender();
    expect(refreshAccount.mock.calls).toEqual([[{ background: true }]]);
  });

  it("starts guided at /start, keeps that intent on save and leaves it for New chat", async () => {
    window.history.replaceState({}, "", "/start?utm_source=x");
    const left = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", left);
    walletKitState.current = { accountStatus: "ready" };
    const view = await show();
    const frame = screen.getByTestId("aomi-frame");
    expect(frame.dataset.guided).toBe("true");
    runtimeState.current.isRemoteThread.mockReturnValue(true);
    runtimeState.current.threadMetadata.set("initial", {
      title: "Saved",
      status: "regular",
    });
    await view.rerender();
    await waitFor(() =>
      expect(location.pathname + location.search).toBe(
        "/chat/initial?utm_source=x&onboarding=1",
      ),
    );
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: true,
      accountGuestUserId: "first-guest",
    };
    await view.rerender();
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    fireEvent.click(screen.getByText("New chat"));
    await waitFor(() => expect(frame.dataset.guided).toBe("false"));
    expect(location.pathname + location.search).toBe("/?utm_source=x");
    expect(left).toHaveBeenCalledWith(
      "/start",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it.each(["loading", "error", "visitor", "guest", "user"] as const)(
    "never guides plain home (%s)",
    async (who) => {
      window.history.replaceState({}, "", "/?onboarding=1");
      walletKitState.current =
        who === "loading" || who === "error"
          ? { accountStatus: who }
          : {
              accountStatus: "ready",
              accountUser: who === "user" ? { id: "u" } : undefined,
              accountGuest: who === "guest",
              accountGuestUserId: who === "guest" ? "g" : undefined,
            };
      await show();
      expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("false");
      expect(screen.getByTestId("aomi-frame").dataset.showSidebar).toBe("true");
    },
  );

  it("takes a visitor whose wallet reconnects from /start to home and marks the browser", async () => {
    window.history.replaceState({}, "", "/start?utm_source=x");
    const post = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", post);
    walletKitState.current = {
      accountStatus: "ready",
      identity: { isConnected: false },
    };
    const view = await show();
    expect(location.pathname).toBe("/start");
    expect(post).not.toHaveBeenCalled();
    walletKitState.current = {
      accountStatus: "ready",
      identity: { isConnected: true },
    };
    await view.rerender();
    await waitFor(() =>
      expect(location.pathname + location.search).toBe("/?utm_source=x"),
    );
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("false");
    expect(post.mock.calls).toEqual([
      ["/start", { method: "POST", keepalive: true }],
    ]);
  });

  it("marks a visitor who opens sign-in and keeps them in onboarding with the wallet they connect", async () => {
    window.history.replaceState({}, "", "/start");
    const post = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", post);
    walletKitState.current = { accountStatus: "ready" };
    const view = await show();
    pickerState.open = true;
    await view.rerender();
    expect(post).toHaveBeenCalledTimes(1);
    walletKitState.current = {
      accountStatus: "ready",
      identity: { isConnected: true },
    };
    pickerState.open = false;
    await view.rerender();
    expect(location.pathname).toBe("/start");
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("true");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("keeps forced onboarding open with a connected wallet", async () => {
    window.history.replaceState({}, "", "/start?show=1");
    const post = vi.fn();
    vi.stubGlobal("fetch", post);
    walletKitState.current = {
      accountStatus: "ready",
      identity: { isConnected: true },
    };
    await show();
    expect(location.pathname + location.search).toBe("/start?show=1");
    expect(post).not.toHaveBeenCalled();
  });

  it("takes a signed-in account from /start to home unless onboarding is forced", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "u" },
    };
    window.history.replaceState({}, "", "/start?show=1");
    const forced = await show();
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("true");
    expect(location.pathname).toBe("/start");
    forced.unmount();
    window.history.replaceState({}, "", "/start?utm_source=x");
    await show();
    await waitFor(() =>
      expect(location.pathname + location.search).toBe("/?utm_source=x"),
    );
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("false");
  });

  it("ends forced onboarding once someone signs in there", async () => {
    window.history.replaceState({}, "", "/start?show=1");
    walletKitState.current = { accountStatus: "ready" };
    const view = await show();
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("true");
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "u" },
    };
    await view.rerender();
    await waitFor(() => expect(location.pathname + location.search).toBe("/"));
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("false");
  });

  it.each([
    ["/chat/saved?onboarding=1", true],
    ["/chat/saved", false],
    ["/start", true],
    ["/start?agent=demo", false],
    ["/agent/alice/demo", false],
  ] as const)("restores guest entry %s", async (path, guided) => {
    window.history.replaceState({}, "", path);
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: true,
      accountGuestUserId: "g",
    };
    runtimeState.current.threadListLoading = true;
    const view = await show();
    const frame = screen.getByTestId("aomi-frame");
    expect(frame.dataset.guided).toBe(String(guided));
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "u" },
    };
    await view.rerender();
    expect(frame.dataset.guided).toBe("false");
  });

  it("exchanges only invalidations and re-reads on tab activation", async () => {
    const postMessage = vi.fn();
    let receive!: () => void;
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        postMessage = postMessage;
        close() {}
        set onmessage(fn: () => void) {
          receive = fn;
        }
      },
    );
    const refreshAccount = vi.fn();
    walletKitState.current = { accountStatus: "ready", refreshAccount };
    const view = await show();
    walletKitState.current.accountUser = { id: "private" };
    await view.rerender();
    expect(postMessage.mock.calls).toEqual([["refresh"]]);
    receive();
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    expect(refreshAccount.mock.calls).toEqual([
      [{ background: true }],
      [{ background: true }],
      [{ background: true }],
    ]);
  });

  it("shows Settings from the scoped snapshot while pending and hides it on sign-out", async () => {
    snapshotState.current = { accountId: "acct-a" };
    const view = await show();
    expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
    walletKitState.current = { accountStatus: "ready" };
    await view.rerender();
    expect(
      screen.queryByRole("button", { name: "Open settings" }),
    ).not.toBeInTheDocument();
  });

  it("shows the Library to everyone and Settings to a signed-in account", async () => {
    walletKitState.current = { accountStatus: "ready" };
    const view = await show();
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
    await view.rerender();
    expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open capability library" }),
    ).toBeVisible();
  });

  it("waits for a booting wallet kit with no account status before validating a saved URL", async () => {
    window.history.replaceState({}, "", "/chat/saved");
    walletKitState.current = { isReady: false };
    runtimeState.current.currentThreadId = "ephemeral";
    runtimeState.current.threadMetadata = new Map();
    runtimeState.current.threadListLoading = false;
    const view = await show();
    const initialInstance = screen.getByTestId("aomi-frame").dataset.instance;
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/chat/saved");
    expect(document.querySelector('main[aria-busy="true"]')).not.toBeNull();

    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    runtimeState.current.threadListLoading = true;
    await view.rerender();
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/chat/saved");

    runtimeState.current.threadMetadata = new Map([
      ["saved", { title: "Saved", status: "regular" }],
    ]);
    runtimeState.current.threadListLoading = false;
    await view.rerender();
    expect(runtimeState.current.selectThread).toHaveBeenCalledWith("saved");
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/chat/saved");
    expect(screen.getByTestId("aomi-frame").dataset.instance).toBe(
      initialInstance,
    );
  });

  it("blocks native form submission until the composer has hydrated", async () => {
    const { router } = await show();
    const html = renderToString(<RouterProvider router={router as never} />);
    const server = new DOMParser().parseFromString(html, "text/html");
    const composer = server.querySelector('[data-testid="composer"]');
    expect(composer?.getAttribute("data-send-disabled")).toBe("true");
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
  });

  it("keeps the same frame and Send available through initial account restoration", async () => {
    snapshotState.current = { accountId: "acct-a" };
    const view = await show();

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
    await view.rerender();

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
    window.history.replaceState({}, "", "/chat/saved");
    runtimeState.current.threadListLoading = true;
    const view = await show();
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "true",
    );
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "true",
    );
    runtimeState.current.currentThreadId = "saved";
    runtimeState.current.threadMetadata = new Map([
      ["saved", { title: "Saved", status: "regular" }],
    ]);
    runtimeState.current.threadListLoading = false;
    await view.rerender();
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
    await show();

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
    const view = await show();

    walletKitState.current = {
      accountStatus: "error",
      accountUser: undefined,
    };
    await view.rerender();

    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-persist-thread",
      "false",
    );
  });

  it("keeps regular chat controls out of the guided startup until a user is known", async () => {
    window.history.replaceState({}, "", "/start");
    walletKitState.current = { accountStatus: "loading" };
    const view = await show();
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-show-sidebar",
      "false",
    );
    expect(screen.queryByText("Open capability library")).toBeNull();
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();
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
    const view = await show();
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
    await view.rerender();
    expect(screen.getByTestId("aomi-frame")).toBe(frame);
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(screen.getByTestId("portal-shell")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(frame).toHaveClass("aui-suggestions-marquee");
    expect(frame).toHaveAttribute("data-account-session-available", "true");
    expect(frame).toHaveAttribute("data-persist-thread", "false");
    expect(frame).toHaveAttribute("data-display-persistence", "account");
    expect(fetchSession).not.toHaveBeenCalled();
  });

  it("unblocks the Chat frame after a failed account read without trusting guest metadata", async () => {
    const refreshAccount = vi.fn();
    walletKitState.current = {
      refreshAccount,
      accountStatus: "error",
      accountGuest: true,
      accountGuestUserId: "old-guest",
    };
    await show();
    expect(screen.getByTestId("aomi-frame").dataset.guided).toBe("false");
    fireEvent.click(screen.getByText("Try again"));
    expect(refreshAccount).toHaveBeenCalledOnce();
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      "false",
    );
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
  });

  it.each([
    ["sends from New chat", false],
    ["holds Send in another saved chat", true],
  ])("when the list fails on a linked chat, it %s", async (_, saved) => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    window.history.replaceState({}, "", "/chat/unlisted");
    runtimeState.current.threadListError = true;
    runtimeState.current.isRemoteThread.mockReturnValue(saved);
    await show();
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-send-disabled",
      String(saved),
    );
  });

  it("does not unlock guest history for metadata without a confirmed guest session", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountGuest: false,
      accountGuestUserId: "other-user",
    };
    await show();
    expect(screen.getByTestId("aomi-frame")).toHaveAttribute(
      "data-account-session-available",
      "false",
    );
  });

  it("talks to aomi/main, with no routed agent", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };

    await show();

    expect(JSON.parse(screen.getByTestId("composer").dataset.routing!)).toEqual(
      {},
    );
  });

  it("pre-tags a ?agent= link instead of routing to it", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    window.history.replaceState({}, "", "/?agent=aomi%2Fcredential-demo");

    await show();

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

  it("waits for the expected account before opening checkout", async () => {
    window.history.replaceState(
      {},
      "",
      "/?topup=credits&expectedAccount=acct-a",
    );
    const view = await show();
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    expect(window.location.search).toBe("?settings=usage");
  });

  it("closes the consumed checkout handoff when its owner changes", async () => {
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
    const view = await show();
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    walletKitState.current = { isReady: false, accountStatus: "loading" };
    await view.rerender();
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-b" },
    };
    await view.rerender();
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your Aomi account changed",
    );
    walletKitState.current = {
      isReady: true,
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();
    expect(screen.queryByTestId("settings-modal")).toBeNull();
  });

  it("does not open checkout for a different canonical account", async () => {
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
    await show();
    expect(screen.queryByTestId("settings-modal")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your Aomi account changed",
    );
    expect(window.location.search).toBe("");
  });

  it("opens account settings for the confirmed account", async () => {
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
    await show();
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "account",
    );
  });

  it("opens a credit top-up handoff and retains it through sign-in", async () => {
    window.history.replaceState({}, "", "/?topup=credits&agent=demo");
    const view = await show();
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "usage",
    );
    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-topup",
      "true",
    );
    expect(window.location.search).toBe("?agent=demo&settings=usage");
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();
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
    await show();

    await act(async () => {
      settingsOpenRequest.current?.("policy");
    });

    expect(screen.getByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "policy",
    );
  });

  it("keeps Settings in the URL until it closes", async () => {
    window.history.replaceState({}, "", "/?settings=account");
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await show();

    expect(await screen.findByTestId("settings-modal")).toHaveAttribute(
      "data-tab",
      "account",
    );
    expect(window.location.search).toBe("?settings=account");
    fireEvent.click(screen.getByText("Close settings"));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByTestId("settings-modal")).toBeNull();
  });

  it.each([
    ["a visitor", {}],
    ["a guest", { accountGuest: true, accountGuestUserId: "ba-guest" }],
    ["a signed-in person", { accountUser: { id: "acct-a" } }],
  ])("opens the agent guide from its link for %s", async (_who, account) => {
    window.history.replaceState({}, "", "/?connect=open&agent=demo");
    walletKitState.current = { accountStatus: "ready", ...account };
    await show();
    fireEvent.click(await screen.findByText("Close guide"));
    await waitFor(() => expect(window.location.search).toBe("?agent=demo"));
    expect(screen.queryByText("Close guide")).toBeNull();
  });

  it("preserves the shell while sign-in establishes an account scope", async () => {
    walletKitState.current = {
      accountStatus: "error",
      accountUser: undefined,
    };
    const view = await show();
    const initialInstance = screen
      .getByTestId("aomi-frame")
      .getAttribute("data-instance");

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    await view.rerender();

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
    const view = await show();
    const accountAInstance = screen
      .getByTestId("aomi-frame")
      .getAttribute("data-instance");

    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-b" },
    };
    await view.rerender();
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
    await view.rerender();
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
    window.history.replaceState({}, "", "/chat/owned-chat?agent=search");
    const view = await show();
    runtimeState.current.showNotification.mockClear();
    runtimeState.current.selectThread.mockClear();
    runtimeState.current.createThread.mockClear();

    walletKitState.current = { accountStatus: "ready" };
    runtimeState.current.currentThreadId = "fresh-guest-chat";
    runtimeState.current.threadMetadata = new Map();
    await view.rerender();

    expect(window.location.pathname + window.location.search).toBe("/");
    expect(runtimeState.current.showNotification).not.toHaveBeenCalled();
    expect(runtimeState.current.selectThread).not.toHaveBeenCalled();
    expect(runtimeState.current.createThread).not.toHaveBeenCalled();
  });

  it("sends every chat on an agent’s own page to that agent", async () => {
    walletKitState.current = {
      accountStatus: "ready",
      accountUser: { id: "acct-a" },
    };
    window.history.replaceState({}, "", "/agent/aomi/goal-digger");

    await show();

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
