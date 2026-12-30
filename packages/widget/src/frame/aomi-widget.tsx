"use client";

import { type AomiClientOptions, type PaymentTerms } from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { WidgetShell, type AomiWidgetFeatures } from "./widget-shell";
import { ShellTransportProvider } from "@/account/transport";
import type { WalletAccountMenuOptions } from "@/account/account-menu-types";
export type { AomiWidgetFeatures } from "./widget-shell";
export {
  privyAuth,
  type AomiWidgetAuth,
  type PrivyAuthOptions,
} from "./widget-auth";
import { createWidgetX402Client } from "@/wallet/payment-client";
import { SvmWalletBindingGate } from "@/wallet/svm-wallet-binding-gate";
import { AomiFrame, type AomiFrameControlBarProps } from "./aomi-frame";
import { ApprovalAuthorityContext } from "@/commit/approval-authority";
import { AomiWalletKitProvider } from "@/wallet/config/aomi-wallet-kit-provider";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletsConfig } from "@/wallet/config/types";
import {
  resolveWidgetAuth,
  type AomiWidgetAuth,
  type ResolvedWidgetAuth,
} from "./widget-auth";

export type WalletPresentationConfig = WalletsConfig;

export type AomiWidgetTheme = "light" | "dark" | "system";

export type AomiWidgetProps = {
  children?: ReactNode;
  /**
   * The one agent this widget talks to, `publisher/name`. Every new thread is
   * created for it and keeps it. Defaults to `aomi/main`.
   */
  agent?: string;
  /** Heading above the first message box. */
  welcomeTitle?: string;
  /** Prompt for both the first message and replies. */
  placeholder?: string;
  /** Welcome prompts. Pass an empty array to hide suggestions. */
  suggestions?: readonly string[];
  /** Aomi backend origin. Defaults to https://aomi.chat. */
  baseUrl?: string;
  /** Color theme. "system" follows the visitor's OS setting. Defaults to "system". */
  theme?: AomiWidgetTheme;
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  className?: string;
  style?: CSSProperties;
  walletPosition?: "header" | "footer" | null;
  walletFamilies?: Array<"evm" | "solana">;
  showSidebar?: boolean;
  showHeader?: boolean;
  /** Portal controls enabled by default; account management remains available. */
  features?: AomiWidgetFeatures;
  controlBarProps?: Omit<AomiFrameControlBarProps, "children" | "routing">;
  clientOptions?: Omit<AomiClientOptions, "baseUrl" | "getAccountBearer">;
  /**
   * What the connected wallet may pay per x402 challenge, refused before the
   * wallet opens. Defaults to 1 USDC.
   */
  paymentTerms?: PaymentTerms;
  /** Select the account's saved BYOK key for Agent turns. */
  persistThread?: boolean;
  threadPersistenceKey?: string;
  threadPersistenceScope?: string | null;
  initialThreadId?: string;
  /** Controlled thread selection; undefined keeps selection internal. */
  threadId?: string;
  /** Fired once for each user-initiated materialized thread change. */
  onThreadChange?: (threadId: string) => void;
  /** Sign-in provider. Defaults to the visitor's browser wallet. */
  auth?: AomiWidgetAuth;
  wallets?: WalletPresentationConfig;
};

const DEFAULT_BASE_URL = "https://aomi.chat";
const AGENT_ID = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/;
const THEMES: readonly AomiWidgetTheme[] = ["light", "dark", "system"];

type WidgetConfig =
  | { error: string }
  | {
      agent: string;
      baseUrl: string;
      resolved: ResolvedWidgetAuth;
    };

/** Validate props at the edge so a host mistake reads as a message, not a crash. */
function resolveWidgetConfig(props: AomiWidgetProps): WidgetConfig {
  const agent = props.agent?.trim() || "aomi/main";
  if (!AGENT_ID.test(agent))
    return {
      error: `agent must look like "publisher/name"; got ${JSON.stringify(props.agent)}.`,
    };
  const baseUrl = (props.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]/.test(baseUrl) || !URL.canParse(baseUrl))
    return {
      error: `baseUrl must be an absolute http(s) URL; got ${JSON.stringify(baseUrl)}.`,
    };
  if (props.theme !== undefined && !THEMES.includes(props.theme))
    return {
      error: `theme must be "light", "dark" or "system"; got ${JSON.stringify(props.theme)}.`,
    };
  const resolved = resolveWidgetAuth(props.auth);
  if ("error" in resolved) return resolved;
  return { agent, baseUrl, resolved };
}

function WidgetConfigError({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  useEffect(() => console.error(`[aomi] ${message}`), [message]);
  return (
    <div
      role="alert"
      className={cn(
        "aomi-widget bg-aomi-danger-tint text-aomi-danger rounded-control type-row p-4 font-normal",
        className,
      )}
    >
      {message}
    </div>
  );
}

const darkQuery = "(prefers-color-scheme: dark)";
function subscribeColorScheme(onChange: () => void) {
  const query = window.matchMedia?.(darkQuery);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** The theme class for the widget root; "system" tracks the OS setting. */
function useThemeClass(theme: AomiWidgetTheme): "light" | "dark" {
  const systemDark = useSyncExternalStore(
    subscribeColorScheme,
    () => window.matchMedia?.(darkQuery).matches ?? false,
    () => false,
  );
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

export function AomiWidget(props: AomiWidgetProps) {
  const { agent, baseUrl, theme } = props;
  // Hosts usually build auth inline (auth={privyAuth(…)}); key it by value so
  // a re-render does not restart the wallet island.
  const authKey = JSON.stringify(props.auth ?? null);
  const config = useMemo(
    () =>
      resolveWidgetConfig({
        agent,
        baseUrl,
        theme,
        auth: JSON.parse(authKey) ?? undefined,
      }),
    [agent, baseUrl, theme, authKey],
  );
  if ("applicationId" in props)
    return (
      <WidgetConfigError
        message='The applicationId prop was removed. Use agent="publisher/name" to select your agent.'
        className={props.className}
      />
    );
  if ("error" in config)
    return (
      <WidgetConfigError message={config.error} className={props.className} />
    );
  return <ConfiguredWidget {...props} {...config} />;
}

function ConfiguredWidget({
  agent,
  baseUrl,
  resolved,
  ...props
}: AomiWidgetProps & Exclude<WidgetConfig, { error: string }>) {
  const { auth, providers, widgetAuth } = resolved;
  const account = useMemo(
    () => ({ mode: "aomi-backend" as const, baseUrl, widgetAuth }),
    [baseUrl, widgetAuth],
  );
  const themeClass = useThemeClass(props.theme ?? "system");

  return (
    <AomiWalletKitProvider
      agent={agent}
      auth={auth}
      providers={providers}
      wallets={props.wallets}
      execution={{ aa: "off", sponsorship: { mode: "disabled" } }}
      account={account}
    >
      {/* A partner page's script holds this session: approvals open Aomi. */}
      <ApprovalAuthorityContext.Provider value={false}>
        <WidgetFrame
          baseUrl={baseUrl}
          agent={agent}
          welcomeTitle={props.welcomeTitle}
          placeholder={props.placeholder}
          suggestions={props.suggestions}
          width={props.width}
          height={props.height}
          className={cn(themeClass, props.className)}
          style={props.style}
          walletPosition={props.walletPosition}
          walletFamilies={props.walletFamilies}
          showSidebar={props.showSidebar}
          showHeader={props.showHeader}
          features={props.features}
          controlBarProps={props.controlBarProps}
          clientOptions={props.clientOptions}
          paymentTerms={props.paymentTerms}
          persistThread={props.persistThread}
          threadPersistenceKey={props.threadPersistenceKey}
          threadPersistenceScope={props.threadPersistenceScope}
          initialThreadId={props.initialThreadId}
          threadId={props.threadId}
          onThreadChange={props.onThreadChange}
        />
      </ApprovalAuthorityContext.Provider>
      {props.children}
    </AomiWalletKitProvider>
  );
}

type WidgetFrameProps = Pick<
  AomiWidgetProps,
  | "welcomeTitle"
  | "placeholder"
  | "suggestions"
  | "width"
  | "height"
  | "className"
  | "style"
  | "walletPosition"
  | "walletFamilies"
  | "showSidebar"
  | "showHeader"
  | "features"
  | "controlBarProps"
  | "clientOptions"
  | "paymentTerms"
  | "persistThread"
  | "threadPersistenceKey"
  | "threadPersistenceScope"
  | "initialThreadId"
  | "threadId"
  | "onThreadChange"
> & { baseUrl: string; agent: string };

function WidgetFrame({
  baseUrl,
  agent,
  welcomeTitle,
  placeholder,
  suggestions,
  width = "100%",
  height = "80vh",
  className,
  style,
  walletPosition = "footer",
  walletFamilies = ["evm", "solana"],
  showSidebar = true,
  showHeader = true,
  features,
  controlBarProps,
  clientOptions,
  paymentTerms,
  persistThread,
  threadPersistenceKey,
  threadPersistenceScope,
  initialThreadId,
  threadId,
  onThreadChange,
}: WidgetFrameProps) {
  const walletKit = useAomiWalletKit();
  const [walletAccountMenu, setWalletAccountMenu] =
    useState<WalletAccountMenuOptions>();
  // A fresh anonymous widget session cannot read a previous guest's thread.
  // Hosts may still opt into their own guest persistence policy explicitly.
  const shouldPersistThread =
    persistThread ??
    Boolean(
      walletKit.accountUser || threadPersistenceKey || threadPersistenceScope,
    );
  const paymentClient = useMemo(
    () => createWidgetX402Client(walletKit, paymentTerms),
    [
      walletKit.identity,
      walletKit.signTypedData,
      walletKit.switchChain,
      paymentTerms,
    ],
  );
  const runtimeClientOptions = useMemo(
    () => ({
      x402: paymentClient,
      ...clientOptions,
      getAccountBearer: walletKit.getAccountBearer,
    }),
    [clientOptions, paymentClient, walletKit.getAccountBearer],
  );
  const showNetworkInHeader =
    showHeader && controlBarProps?.hideNetwork !== true;
  // One agent per widget: every thread is created for it, never a picker.
  const agentTarget = useMemo(() => ({ agent }), [agent]);
  return (
    <ShellTransportProvider
      baseUrl={baseUrl}
      getBearer={walletKit.getAccountBearer}
    >
      <AomiFrame.Root
        backendUrl={baseUrl}
        agent={agent}
        agentTarget={agentTarget}
        accountSessionAvailable={Boolean(walletKit.accountUser)}
        clientOptions={runtimeClientOptions}
        width={width}
        height={height}
        className={className}
        // A transform makes the root the containing block for the widget's
        // fixed overlays; keep the host's own transform.
        style={{
          ...style,
          transform: style?.transform
            ? `${style.transform} translateZ(0)`
            : "translateZ(0)",
        }}
        walletPosition={walletPosition}
        walletConnectLabel="Sign in"
        walletAccountMenu={walletAccountMenu}
        walletFamilies={walletFamilies}
        showSidebar={showSidebar}
        persistThread={shouldPersistThread}
        threadPersistenceKey={threadPersistenceKey}
        threadPersistenceScope={
          threadPersistenceScope ?? walletKit.accountUser?.id
        }
        initialThreadId={initialThreadId}
        threadId={threadId}
        onThreadChange={onThreadChange}
      >
        <SvmWalletBindingGate />
        <WidgetShell
          onAccountMenuChange={setWalletAccountMenu}
          features={features}
          showHeader={showHeader}
          showSidebar={showSidebar}
          showNetwork={showNetworkInHeader}
        />
        <AomiFrame.Composer
          welcomeTitle={welcomeTitle}
          placeholder={placeholder}
          suggestions={suggestions}
          withControl
          controlBarProps={{
            hideApiKey: true,
            ...controlBarProps,
            hideNetwork: showNetworkInHeader || controlBarProps?.hideNetwork,
          }}
        />
      </AomiFrame.Root>
    </ShellTransportProvider>
  );
}
