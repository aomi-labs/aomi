import {
  MenuDivider,
  MenuRow,
  MenuRowBody,
  menuRowClass,
  formatUsd,
  LoadingLine,
  MarkerGroup,
  usePageFade,
  SidebarMarker,
} from "@aomi-labs/widget/controls";
import { usePublisher } from "@/features/packages/hooks";
import { cn } from "@aomi-labs/widget";
import {
  DEFAULT_SIDEBAR_PRODUCTS,
  ProductSwitcher,
  accountCardClass,
  sidebarFooterClass,
  sidebarGroupLabelClass,
  sidebarHeaderClass,
  sidebarNewClass,
  sidebarRowClass,
} from "@aomi-labs/widget/host-composition";
import { UrlLink as Link } from "@/components/url-link";
import { useLocation } from "@tanstack/react-router";
import {
  ArrowsLeftRightIcon,
  BookOpenIcon,
  BroadcastIcon,
  CaretUpDownIcon,
  ChartBarIcon,
  CpuIcon,
  GearSixIcon,
  GithubLogoIcon,
  HeartbeatIcon,
  HouseIcon,
  type IconComponent,
  KeyIcon,
  ListDashesIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  PenNibIcon,
  PlanetIcon,
  PlusIcon,
  SidebarSimpleIcon,
  SignOutIcon,
  TagIcon,
  XIcon,
} from "@aomi-labs/widget/icons";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Aomi } from "@aomi-labs/client";

import { ColorThemeToggle } from "@/components/control-plane/color-theme-toggle";
import { ControlPlaneLink } from "@/components/control-plane/control-plane-link";
import {
  CommandPalette,
  openCommandPalette,
} from "@/components/control-plane/command-palette";
import {
  GitHubSessionProvider,
  signedOutGitHubAccount,
  useGitHubSession,
  type GitHubAccountState,
} from "@/components/control-plane/github-session-context";
import { SignInScreen } from "@/components/control-plane/sign-in-screen";
import { launch, signOutGitHub } from "@/lib/launch-client";

type NavItem = {
  label: string;
  href: string;
  icon: IconComponent;
  /** Works without a GitHub session. */
  public?: boolean;
  /** Has pages under it, named in the top bar as `label / name`. */
  detail?: boolean;
};

type NavGroup = { title?: string; items: NavItem[] };

const navGroups: NavGroup[] = [
  {
    items: [
      { label: "Overview", href: "/", icon: HouseIcon },
      { label: "Packages", href: "/packages", icon: PackageIcon, detail: true },
      { label: "Agents", href: "/agents", icon: PlanetIcon, detail: true },
      { label: "Create with AI", href: "/create", icon: PenNibIcon },
    ],
  },
  {
    title: "Activity",
    items: [
      { label: "Releases", href: "/releases", icon: TagIcon },
      {
        label: "Transactions",
        href: "/operate/transactions",
        icon: ArrowsLeftRightIcon,
      },
      {
        label: "Health",
        href: "/operate/observability",
        icon: HeartbeatIcon,
        detail: true,
      },
      { label: "Usage", href: "/operate/usage", icon: ChartBarIcon },
      { label: "Logs", href: "/operate/logs", icon: ListDashesIcon },
    ],
  },
  {
    title: "Account",
    items: [
      { label: "Keys", href: "/keys", icon: KeyIcon },
      { label: "Models", href: "/model-keys", icon: CpuIcon },
      { label: "Channels", href: "/channels", icon: BroadcastIcon },
      { label: "Settings", href: "/settings", icon: GearSixIcon, public: true },
    ],
  },
];

const navItems = navGroups.flatMap((group) => group.items);

/** Pages reached from the sidebar's "New" button, not from a row. */
const newItem: NavItem = { label: "New", href: "/new", icon: PlusIcon };

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function activeItem(pathname: string) {
  return [...navItems, newItem].find((item) =>
    isActivePath(pathname, item.href),
  );
}

function githubAvatarUrl(login: string | null, explicitUrl?: string | null) {
  if (explicitUrl?.trim()) return explicitUrl.trim();
  return login
    ? `https://github.com/${encodeURIComponent(login)}.png?size=96`
    : null;
}

function Avatar({ account }: { account: GitHubAccountState }) {
  const avatar = githubAvatarUrl(account.githubLogin, account.githubAvatarUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatar]);

  if (avatar && !failed) {
    return (
      <img
        key={avatar}
        src={avatar}
        alt=""
        onError={() => setFailed(true)}
        className="bg-aomi-surface-2 rounded-chip size-[30px] shrink-0 object-cover"
      />
    );
  }

  return (
    <span className="bg-aomi-surface-2 text-aomi-fg rounded-chip flex size-[30px] shrink-0 items-center justify-center">
      <GithubLogoIcon className="size-4" aria-hidden />
    </span>
  );
}

/** The account card at the foot of the sidebar; it opens the account menu upward. */
function AccountCard({
  account,
  onSignedOut,
}: {
  account: GitHubAccountState;
  onSignedOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // The same account row as Chat's (`dual-wallet-bar.tsx`).
  const card = cn(
    accountCardClass,
    "flex w-full items-center gap-2.5 text-left",
  );

  if (!account.loading && !account.signedIn) {
    return (
      <a href={launch.githubSigninUrl} className={card}>
        <Avatar account={account} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-meta leading-none font-medium">
            Sign in with GitHub
          </span>
          <span className="text-aomi-muted type-label leading-none">
            To see your packages and agents
          </span>
        </span>
      </a>
    );
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await signOutGitHub();
      onSignedOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div
      ref={ref}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Account menu"
        aria-expanded={open}
        className={card}
      >
        <Avatar account={account} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-meta truncate leading-none font-medium">
            {account.loading ? (
              <LoadingLine className="w-20" />
            ) : (
              (account.githubLogin ?? "GitHub")
            )}
          </span>
          <span className="text-aomi-muted type-label leading-none">
            Builder · GitHub
          </span>
        </span>
        <CaretUpDownIcon className="text-aomi-muted size-4 shrink-0" />
      </button>
      {open ? (
        <div className="aomi-menu-panel animate-in-pop z-popover absolute inset-x-0 bottom-full mb-2 flex flex-col p-1.5">
          {account.githubLogin ? (
            <a
              href={`https://github.com/${encodeURIComponent(account.githubLogin)}`}
              target="_blank"
              rel="noreferrer"
              className={menuRowClass}
            >
              <MenuRowBody
                label="GitHub profile"
                leading={<GithubLogoIcon />}
              />
            </a>
          ) : null}
          <Link href="/settings" preload={false} className={menuRowClass}>
            <MenuRowBody label="Settings" leading={<GearSixIcon />} />
          </Link>
          <a
            href="https://aomi.dev"
            target="_blank"
            rel="noreferrer"
            className={menuRowClass}
          >
            <MenuRowBody label="Home page" leading={<HouseIcon />} />
          </a>
          <MenuDivider />
          <MenuRow
            label={signingOut ? "Signing out" : "Sign out"}
            leading={<SignOutIcon />}
            disabled={signingOut}
            onClick={signOut}
          />
        </div>
      ) : null}
    </div>
  );
}

function Sidebar({
  pathname,
  account,
  onSignedOut,
  onNavigate,
  closeButton,
}: {
  pathname: string;
  account: GitHubAccountState;
  onSignedOut: () => void;
  onNavigate?: () => void;
  closeButton?: React.ReactNode;
}) {
  const signedIn = account.signedIn;
  return (
    <>
      <div className={sidebarHeaderClass}>
        <ProductSwitcher
          products={DEFAULT_SIDEBAR_PRODUCTS}
          currentProductId="build"
        />
        {closeButton}
      </div>
      <nav
        aria-label="Build"
        className="aomi-scroll-hidden isolate flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        <MarkerGroup>
          {signedIn ? (
            <ControlPlaneLink
              href={newItem.href}
              onClick={onNavigate}
              className={cn(sidebarNewClass, "mb-2.5")}
            >
              <PlusIcon className="size-4" />
              New
            </ControlPlaneLink>
          ) : null}
          {navGroups.map((group, index) => {
            const items = group.items.filter((item) => signedIn || item.public);
            if (items.length === 0) return null;
            return (
              <div key={group.title ?? index} className="flex flex-col gap-0.5">
                {group.title ? (
                  <div className={cn(sidebarGroupLabelClass, "pt-6")}>
                    {group.title}
                  </div>
                ) : null}
                {items.map((item) => {
                  const active = isActivePath(pathname, item.href);
                  const Icon = item.icon;
                  return (
                    <ControlPlaneLink
                      key={item.href}
                      href={item.href}
                      warmOnIntent={!active}
                      onClick={onNavigate}
                      data-active={active ? "" : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        sidebarRowClass,
                        "text-aomi-fg type-row flex items-center gap-2 px-3 font-normal data-active:font-medium max-md:py-2 md:h-8",
                      )}
                    >
                      {active ? <SidebarMarker /> : null}
                      <Icon className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>
                    </ControlPlaneLink>
                  );
                })}
              </div>
            );
          })}
        </MarkerGroup>
      </nav>
      <div className={sidebarFooterClass}>
        <AccountCard account={account} onSignedOut={onSignedOut} />
      </div>
    </>
  );
}

/** The top bar is the page's title: its name, or `Section / name` under a
 * section, whose page then has the full title. */
function TopBarTitle({ pathname }: { pathname: string }) {
  const item = activeItem(pathname);
  if (!item) return null;
  const rest = pathname.slice(item.href.length + 1);
  if (!item.detail || !rest)
    return <h1 className="type-title truncate">{item.label}</h1>;
  return (
    <span className="type-row flex min-w-0 items-center gap-2 font-normal">
      <Link href={item.href} className="text-aomi-muted hover:text-aomi-fg">
        {item.label}
      </Link>
      <span className="text-aomi-muted-soft">/</span>
      <span className="truncate font-medium">{decodeURIComponent(rest)}</span>
    </span>
  );
}

const TOP_BUTTON =
  "text-aomi-muted hover:bg-aomi-hover hover:text-aomi-fg rounded-control flex size-8 items-center justify-center transition-colors [&_svg]:size-4.5";

export function ControlPlaneShell({ children }: { children: React.ReactNode }) {
  return (
    <GitHubSessionProvider>
      <ControlPlaneShellContent>{children}</ControlPlaneShellContent>
    </GitHubSessionProvider>
  );
}

function ControlPlaneShellContent({ children }: { children: React.ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const main = usePageFade<HTMLElement>(pathname);
  const [expanded, setExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { account, setAccount } = useGitHubSession();
  const queryClient = useQueryClient();
  // A negative builder balance blocks deploys and activations, and pauses
  // paid chats on every live agent, so it is surfaced on every page.
  const inventory = usePublisher(account.signedIn);
  const builderDebt = useQuery({
    queryKey: ["builder-credits"],
    enabled: account.signedIn,
    staleTime: 60_000,
    retry: false,
    queryFn: () =>
      new Aomi({ baseUrl: "", guest: false }).builder.credits.get(),
    select: (balance) => balance.debt_microusd,
  }).data;

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Pages that need a session wait for its status, so a signed-out visitor
  // never sees the console before the sign-in screen.
  // Billing is the one settings page that reads the builder's account.
  if (
    !account.signedIn &&
    (!activeItem(pathname)?.public || pathname === "/settings/billing")
  )
    return account.loading ? (
      <div className="bg-aomi-bg h-screen" aria-busy="true" />
    ) : (
      <SignInScreen />
    );

  const onSignedOut = () => {
    queryClient.clear();
    setAccount(signedOutGitHubAccount());
  };

  return (
    <div className="bg-aomi-bg text-aomi-fg flex h-screen min-h-0">
      {expanded ? (
        <aside className="border-aomi-border bg-aomi-well hidden w-[252px] shrink-0 flex-col border-r lg:flex">
          <Sidebar
            pathname={pathname}
            account={account}
            onSignedOut={onSignedOut}
          />
        </aside>
      ) : null}

      <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="z-modal bg-aomi-backdrop backdrop-blur-aomi data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-slow fixed inset-0 lg:hidden" />
          <Dialog.Content
            aria-describedby={undefined}
            className="border-aomi-border bg-aomi-well text-aomi-fg z-modal data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left duration-slow ease-aomi fixed inset-y-0 left-0 flex w-[252px] flex-col border-r outline-none lg:hidden"
          >
            <Dialog.Title className="sr-only">Menu</Dialog.Title>
            <Sidebar
              pathname={pathname}
              account={account}
              onSignedOut={onSignedOut}
              onNavigate={() => setMobileOpen(false)}
              closeButton={
                <Dialog.Close aria-label="Close menu" className={TOP_BUTTON}>
                  <XIcon />
                </Dialog.Close>
              }
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="border-aomi-border flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-label={expanded ? "Hide sidebar" : "Show sidebar"}
            className={cn(TOP_BUTTON, "hidden size-7 lg:flex [&_svg]:size-4")}
          >
            <SidebarSimpleIcon />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className={cn(TOP_BUTTON, "size-7 lg:hidden [&_svg]:size-4")}
          >
            <SidebarSimpleIcon />
          </button>
          <TopBarTitle pathname={pathname} />
          <div className="ml-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => openCommandPalette()}
              aria-label="Search (⌘K)"
              title="Search (⌘K)"
              className={TOP_BUTTON}
            >
              <MagnifyingGlassIcon />
            </button>
            <a
              href="https://aomi.dev/docs"
              target="_blank"
              rel="noreferrer"
              aria-label="Docs"
              title="Docs"
              className={TOP_BUTTON}
            >
              <BookOpenIcon />
            </a>
            <ColorThemeToggle className={TOP_BUTTON} />
          </div>
        </header>
        {account.expired && (
          <div
            role="alert"
            className="border-aomi-warning-line bg-aomi-warning-tint type-row flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 font-normal"
          >
            <p>Session expired.</p>
            <a
              href={launch.githubSigninUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-aomi-warning shrink-0 font-medium underline underline-offset-4"
            >
              Sign in again
            </a>
          </div>
        )}
        {builderDebt ? (
          <div
            role="alert"
            className="border-aomi-danger-line bg-aomi-danger-tint type-row flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 font-normal"
          >
            <p>
              Your builder balance is {formatUsd(-builderDebt / 1_000_000)}.
              Agents can’t answer until you add funds.
            </p>
            {pathname !== "/settings/billing" ? (
              <Link
                href="/settings/billing"
                className="text-aomi-danger shrink-0 font-medium underline underline-offset-4"
              >
                Add funds
              </Link>
            ) : null}
          </div>
        ) : null}
        <main ref={main} className="min-h-0 flex-1 overflow-y-auto">
          {children}
        </main>
        <CommandPalette
          publisher={account.signedIn ? inventory.data : undefined}
          loading={account.signedIn && inventory.isPending}
          failed={account.signedIn && inventory.isError}
        />
      </div>
    </div>
  );
}
