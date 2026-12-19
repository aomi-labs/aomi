/**
 * Building blocks for hosts that compose AomiFrame themselves: the wallet kit,
 * account and settings UI, Library, and the UI primitives the widget uses.
 *
 * Hosts keep authentication, routing, persistence and transport policy; the
 * reusable behaviour lives here so the portal and AomiWidget share one copy.
 */

// Wallet kit
export {
  AomiWalletKitContextProvider,
  useAomiWalletKit,
} from "./wallet/context";
export {
  AomiWalletKitProvider,
  type AomiWalletKitProviderInput,
  type AomiWalletKitProviderProps,
} from "./wallet/config/aomi-wallet-kit-provider";
export type {
  AomiAccount,
  AomiSessionIdentity,
  AomiSessionStatus,
  AomiWalletKit,
} from "./wallet/types";
export type {
  AccountWallet,
  AomiUserRef,
  LinkedAuthAccount,
} from "./wallet/account/types";
export {
  AOMI_SESSION_BOOTING_IDENTITY,
  AOMI_SESSION_DISCONNECTED_IDENTITY,
  formatAuthMethod,
  formatWalletProvider,
  inferAuthMethod,
} from "./wallet/identity";
export { AomiWalletNetworkPreferencesProvider } from "./wallet/network-preferences";
export {
  isFullTestnet,
  parseRpcOverrides,
  useFullTestnet,
} from "./wallet/full-testnet-config";
export { signOutAndDisconnect } from "./wallet/account/sign-out";
export {
  requestWalletPickerOpen,
  useWalletPicker,
  WalletPickerProvider,
  WalletSignInOptionsContext,
  type SheetPurpose,
} from "./wallet/picker/wallet-picker-context";
export { WalletPicker } from "./wallet/picker/wallet-picker";
export { AomiSheet } from "./ui/aomi/aomi-sheet";
export { LoadingPane } from "./ui/aomi/loading-pane";
export { AomiButton, aomiButton } from "./ui/aomi/button";
export { ListGroup, ListRow } from "./ui/aomi/list-group";
export { DetailRow, detailValueClass } from "./ui/aomi/detail-row";
export { SectionHeader } from "./ui/aomi/section-header";
export {
  StatusPill,
  Tag,
  statusTone,
  type StatusTone,
} from "./ui/aomi/status-pill";
export { EmptyState } from "./ui/aomi/empty-state";
export { dataTable } from "./ui/aomi/data-table";
export { Segmented, type SegmentedOption } from "./ui/aomi/segmented";
export {
  FootnoteLink,
  SheetAlert,
  SheetFootnote,
  SheetHeader,
} from "./wallet/picker/sheet-parts";
export { WidgetScope } from "./ui/widget-scope";
export { ConnectionMark } from "./account/connections/connection-mark";
export {
  ConsentWallets,
  type ConsentWalletsProps,
  type ConsentWalletsState,
  useConsentAskModes,
} from "./account/connections/consent-wallets-loader";
export { accountDisplayName } from "./wallet/account-presentation";
export {
  DualWalletBar,
  type DualWalletBarProps,
} from "./wallet/dual-wallet-bar";
export type { WalletAccountMenuOptions } from "./account/account-menu-types";
export { createWidgetX402Client } from "./wallet/payment-client";
export { SvmWalletBindingGate } from "./wallet/svm-wallet-binding-gate";
export { useSvmWalletBinding } from "./wallet/use-svm-wallet-binding";

// Account, settings and Library
export { ShellTransportProvider } from "./account/transport";
export {
  SettingsModal,
  type PolicyFocus,
  type SettingsTab,
} from "./account/settings-modal";
export {
  StaticPortfolioProvider,
  usePortfolioNavigation,
  type PortfolioContextValue,
} from "./portfolio/portfolio-context";
export { PortfolioPage } from "./portfolio/portfolio-page";
export { HeaderControls } from "./frame/header-controls";
export { useAccountSnapshot } from "./account/account-snapshot";
export { useRuntimeAccount } from "./frame/runtime-account";
export { PackageMark, PackageTile } from "./icons/package-mark";
export { PackagesModal } from "./library/packages-modal";
export {
  PackageSummary,
  RemovedMark,
  UnverifiedAgentMark,
  VerificationMark,
  type PackageSummaryRow,
} from "./library/catalog-row";
export { SearchField } from "./library/navigation";
export { usePortalWalletAccountMenu } from "./account/use-portal-wallet-account-menu";
export { StatementView } from "./account/usage/statement-view";
export {
  CommitSignPanel,
  preloadCommitSignPanel,
  type CommitSignPanelProps,
} from "./commit";
export {
  TelegramLinkPanel,
  type TelegramLinkPanelProps,
} from "./account/telegram-link";
export {
  PolicyChangeCard,
  PolicyChangePanel,
  type PolicyChangePanelProps,
} from "./account/policies/policy-change-card";
export {
  Chip,
  MatrixTable,
  Meter,
  OutcomeTable,
  StatementSection,
  usd,
} from "./account/usage/usage-shared";
export {
  useAccountOverview,
  useAccountOverviewStore,
} from "./account/account-overview";
export {
  accountScopedFetch,
  getBackendUrl,
  sessionScopedFetch,
} from "./account/settings-api";
export { useSettings } from "./account/use-settings";
export {
  requestSettingsOpen,
  useSettingsOpenRequest,
} from "./account/settings-events";

// Frame pieces and primitives
export {
  NetworkSelect,
  type NetworkSelectProps,
} from "./controls/network-select";
export {
  ControlMenuCheck,
  ControlSelectChevron,
  controlMenuContentClass,
  controlMenuItemClass,
} from "./controls/control-menu";
export { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
export { EthereumIcon, SolanaIcon } from "./icons/chain-icons";
export { getChainIcon } from "./icons/chain-map";
export {
  DEFAULT_SIDEBAR_PRODUCTS,
  ProductSwitcher,
  type SidebarProduct,
} from "./sidebar/product-switcher";
export {
  sidebarRowClass,
  sidebarNewClass,
  sidebarHeaderClass,
  sidebarGroupLabelClass,
  sidebarFooterClass,
  accountCardClass,
} from "./ui/aomi/sidebar-recipes";
export { useActivityPanel } from "./sidebar/activity/activity-panel-context";
export { NotificationToaster } from "./frame/notification";
export { AomiLogo, type AomiLogoProps } from "./ui/aomi-logo";
export { AomiMark } from "./ui/aomi-mark";
export { Button } from "./ui/button";
export { Input } from "./ui/input";
export { ModalBackdrop } from "./ui/modal-backdrop";
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
export {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useOptionalSidebar,
} from "./ui/sidebar";
export { testIds, type TestId } from "./test-ids";

export { AccountMenu, type AccountMenuProps } from "./account/account-menu";
export { AccountAvatar } from "./account/account-avatar";
export { CreditCheckoutDialog } from "./account/usage/credits/credit-checkout-dialog";
