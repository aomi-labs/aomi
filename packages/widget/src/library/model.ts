import { tagIcon } from "@/icons/tag-icons";
import type {
  AomiPackage,
  AomiPackageChecks,
  AomiPackageFamily,
  AomiPackageSlot,
  AomiPublicPackage,
  PackageScope,
} from "@aomi-labs/client";
import {
  matchesPackageChain,
  packageChainFamily,
  packageChainKey,
  packageChainLabel,
  packageScope,
  preparesTitle,
  signatureLines,
  wildcardFamily,
  asksConsent,
  isAomiError,
} from "@aomi-labs/client";
import type { ComponentType } from "react";
import {
  CubeIcon,
  GlobeIcon,
  KeyIcon,
  PackageIcon,
  PaperPlaneTiltIcon,
  PencilSimpleLineIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  TagIcon,
  ToggleRightIcon,
} from "@/icons/ui-icons";
import {
  ArbitrumIcon,
  ArcIcon,
  AvalancheIcon,
  BaseIcon,
  BnbIcon,
  EthereumIcon,
  GnosisIcon,
  HyperEvmIcon,
  MegaETHIcon,
  MonadIcon,
  OptimismIcon,
  PolygonIcon,
  RobinhoodIcon,
  UnichainIcon,
  SepoliaIcon,
  SolanaIcon,
} from "@/icons/chain-icons";

type IconComponent = ComponentType<{ className?: string }>;

export type LibraryView =
  | "all"
  | "on"
  | "verified"
  | "not_verified"
  | "connect";
export type LibraryGroup =
  | "agent"
  | "private"
  | "verified"
  | "other"
  | "connect";

export const NAV_ITEMS: {
  id: LibraryView;
  label: string;
  icon: IconComponent;
}[] = [
  { id: "all", label: "All packages", icon: PackageIcon },
  { id: "on", label: "Enabled", icon: ToggleRightIcon },
  { id: "verified", label: "Verified", icon: SealCheckIcon },
  { id: "not_verified", label: "Not verified", icon: CubeIcon },
  { id: "connect", label: "Needs a key", icon: KeyIcon },
];

export const GROUP_TITLES: Record<LibraryGroup, (agent: string) => string> = {
  agent: (agent) => `Used by ${agent}`,
  private: () => "Added with a code",
  verified: () => "Verified",
  other: () => "Not verified",
  connect: () => "Needs a key",
};

/** The views a guest has: nothing that depends on an account. */
export const GUEST_VIEWS: readonly LibraryView[] = [
  "all",
  "verified",
  "not_verified",
];

/** A signed-in account's row, with its choices and keys; a guest's rows are public only. */
export function isAccountRow(row: AomiPublicPackage): row is AomiPackage {
  return "package_id" in row;
}

/** Agent-listed first, then private (added with a code), then verified, then the rest. */
export function packageGroup(row: AomiPublicPackage): LibraryGroup {
  if (isAccountRow(row) && row.agent_listed) return "agent";
  if (isAccountRow(row) && !row.listed) return "private";
  return row.verified ? "verified" : "other";
}

const GROUP_ORDER: readonly LibraryGroup[] = [
  "agent",
  "private",
  "verified",
  "other",
];

export function groupPackages<Row extends AomiPublicPackage>(
  rows: readonly Row[],
): { group: LibraryGroup; rows: Row[] }[] {
  const seen = new Set<string>();
  const groups = new Map<LibraryGroup, Row[]>(
    GROUP_ORDER.map((group) => [group, []]),
  );
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    groups.get(packageGroup(row))!.push(row);
  }
  return GROUP_ORDER.flatMap((group) => {
    const members = groups.get(group)!;
    return members.length ? [{ group, rows: members }] : [];
  });
}

export function personSlots(row: AomiPackage): AomiPackageSlot[] {
  return row.slots.filter((slot) => slot.owner === "person");
}

/** A required person key is missing: the row shows Connect before its switch. */
export function needsConnect(row: AomiPackage): boolean {
  return personSlots(row).some(
    (slot) => slot.required && slot.status === "missing",
  );
}

/** What a row and its footer offer first. */
export type PackageAction = "use" | "turn_on" | "connect" | "unavailable";

export function packageAction(row: AomiPackage): PackageAction {
  if (!row.available && !row.agent_listed) return "unavailable";
  if (needsConnect(row)) return "connect";
  // On but waiting for the person to accept the warning: it runs nothing yet,
  // so the row offers Turn on, which opens the warning.
  return row.enabled && row.running?.why !== "needs_consent"
    ? "use"
    : "turn_on";
}

export function inView(row: AomiPublicPackage, view: LibraryView): boolean {
  switch (view) {
    case "all":
      return true;
    case "on":
      return isAccountRow(row) && row.enabled;
    case "verified":
      return row.verified;
    case "not_verified":
      return !row.verified;
    case "connect":
      return isAccountRow(row) && needsConnect(row);
  }
}

export function matches(
  row: AomiPublicPackage,
  filter: {
    view: LibraryView;
    chain: string | null;
    tag: string | null;
    query: string;
  },
): boolean {
  const needle = filter.query.trim().toLowerCase();
  if (filter.chain && !matchesPackageChain(row.chains, filter.chain))
    return false;
  if (filter.tag && !row.tags.includes(filter.tag)) return false;
  if (needle)
    return [
      row.display_name,
      row.id,
      row.description,
      ...row.skills.map((skill) => skill.id),
    ].some((text) => text.toLowerCase().includes(needle));
  return inView(row, filter.view);
}

/** `publisher/name` → publisher. */
export function publisher(row: Pick<AomiPublicPackage, "id">): string {
  return row.id.split("/")[0] ?? row.id;
}

export interface FilterItem {
  id: string;
  label: string;
  icon: IconComponent;
}

/** Chain marks, in the order the Library lists chains. */
const CHAINS: Record<string, IconComponent> = {
  ethereum: EthereumIcon,
  base: BaseIcon,
  arbitrum: ArbitrumIcon,
  optimism: OptimismIcon,
  polygon: PolygonIcon,
  megaeth: MegaETHIcon,
  robinhood: RobinhoodIcon,
  monad: MonadIcon,
  arc: ArcIcon,
  avalanche: AvalancheIcon,
  bsc: BnbIcon,
  gnosis: GnosisIcon,
  unichain: UnichainIcon,
  hyperevm: HyperEvmIcon,
  "solana:mainnet": SolanaIcon,
  sepolia: SepoliaIcon,
  "robinhood-testnet": RobinhoodIcon,
  "monad-testnet": MonadIcon,
  "arc-testnet": ArcIcon,
};

const TAGS: Record<string, string> = {
  lending: "Lending",
  dex: "DEX",
  bridge: "Bridge",
  staking: "Staking",
  perps: "Perps",
  prediction: "Prediction",
  payments: "Payments",
  yield: "Yield",
  rwa: "RWA",
  nft: "NFT",
  data: "Data",
  social: "Social",
  wallet: "Wallet",
};

/** A chain name as the Library shows it, with its mark when it has one. */
export function chainItem(name: string): {
  id: string;
  label: string;
  icon?: IconComponent;
} {
  const family = wildcardFamily(name);
  if (family)
    return {
      id: family + ":*",
      label: packageChainLabel(name),
      icon: family === "evm" ? EthereumIcon : SolanaIcon,
    };
  // One item per network: `solana` and `solana:mainnet` are one; every
  // Solana cluster has the Solana mark.
  const id = packageChainKey(name);
  return {
    id,
    label: packageChainLabel(name),
    icon:
      CHAINS[id] ??
      (packageChainFamily(name) === "svm" ? SolanaIcon : undefined),
  };
}

/** `ids` known to `order` first, in its order, then the rest by name. */
function ordered(ids: Iterable<string>, order: Record<string, unknown>) {
  const known = Object.keys(order);
  const rank = (id: string) =>
    known.includes(id) ? known.indexOf(id) : known.length;
  return [...new Set(ids)].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b),
  );
}

/** The network filter: the chains this host serves, as the rows name them
 * (the host keeps only served ones). A wildcard row adds no row of its own:
 * it counts under each served chain of its family. */
export function networkItems(rows: readonly AomiPublicPackage[]): FilterItem[] {
  const named = rows.flatMap((row) =>
    row.chains.filter((name) => !wildcardFamily(name)).map(packageChainKey),
  );
  // A Solana wildcard alone still offers Solana (mainnet) to filter by.
  const solana =
    !named.some((name) => packageChainFamily(name) === "svm") &&
    rows.some((row) =>
      row.chains.some((name) => wildcardFamily(name) === "svm"),
    );
  return ordered(solana ? [...named, "solana:mainnet"] : named, CHAINS).map(
    (name) => {
      const chain = chainItem(name);
      // Keep the full network name in the details panel.
      const label =
        name === "avalanche"
          ? "Avalanche"
          : name === "bsc"
            ? "BNB Chain"
            : chain.label;
      return { ...chain, label, icon: chain.icon ?? GlobeIcon };
    },
  );
}

/** The tag filter: every tag some row carries. */
export function tagItems(rows: readonly AomiPublicPackage[]): FilterItem[] {
  return ordered(
    rows.flatMap((row) => row.tags),
    TAGS,
  ).map((id) => ({ id, label: TAGS[id] ?? id, icon: tagIcon(id) ?? TagIcon }));
}

/** The most calls one sentence names. */
const NAMED_CALLS = 6;

/** The checked calls arrive in lower case; tokens keep their own. */
const TOKENS: Record<string, string> = {
  "wst eth": "wstETH",
  wsteth: "wstETH",
  "st eth": "stETH",
  steth: "stETH",
  eth: "ETH",
  weth: "WETH",
  weth9: "WETH9",
  sol: "SOL",
  usdc: "USDC",
  usdt: "USDT",
  lp: "LP",
  nft: "NFT",
};
const TOKEN = new RegExp(`\\b(?:${Object.keys(TOKENS).join("|")})\\b`, "g");

/** What is checked, in total. "supply" also stands for "supply eth". */
function checkedCalls(
  { actions, contracts }: AomiPackageChecks,
  prepares: readonly AomiPackageFamily[],
): string {
  const rest = "Other calls may be checked only in part.";
  if (!actions.length)
    return `Aomi’s built-in check covers some of its calls. ${rest}`;
  const calls = [
    ...new Set(
      actions
        .filter((call) => !actions.some((own) => call.startsWith(`${own} `)))
        .map((call) =>
          call
            .replace(/^set .*collateral$/, "set collateral")
            .replace(TOKEN, (token) => TOKENS[token]!),
        ),
    ),
  ];
  const named =
    calls.length > NAMED_CALLS
      ? [
          ...calls.slice(0, NAMED_CALLS - 1),
          `${calls.length - NAMED_CALLS + 1} more calls`,
        ]
      : calls;
  const list = new Intl.ListFormat("en-GB").format(named);
  const on = prepares.includes("evm") ? "contract" : "program";
  const where = contracts === 1 ? `1 ${on}` : `${contracts} ${on}s in total`;
  return `${list[0]!.toUpperCase()}${list.slice(1)}, on ${where}. ${rest}`;
}

export interface WalletLine {
  kind: "transactions" | "signature" | "guard";
  icon: IconComponent;
  title: string;
  detail: string;
}

const APPROVAL =
  "You approve each one. Agent wallets on Instant follow their rules.";

/** What the package says it asks of a wallet, as `scope` shows it. Empty is
 * no promise: its instructions can still have the agent prepare something. */
export function walletLines(
  row: AomiPackage,
  scope: PackageScope = packageScope(row),
): WalletLine[] {
  return [
    ...(scope.prepares.length
      ? [
          {
            kind: "transactions" as const,
            icon: PaperPlaneTiltIcon,
            title: preparesTitle(scope.prepares),
            detail: APPROVAL,
          },
        ]
      : []),
    ...signatureLines(scope.signs).map((title) => ({
      kind: "signature" as const,
      icon: PencilSimpleLineIcon,
      title,
      detail: APPROVAL,
    })),
    // A package that is not verified checks nothing by its own declaration.
    ...(row.verified && row.checked
      ? [
          {
            kind: "guard" as const,
            icon: ShieldCheckIcon,
            title: "Checked before signing",
            detail: checkedCalls(row.checked, row.prepares),
          },
        ]
      : []),
  ];
}

/** `sha256:7c21…9a` → `7c21…9a`. */
export function shortDigest(digest: string): string {
  const hex = digest.slice(digest.indexOf(":") + 1);
  return hex.length > 8 ? `${hex.slice(0, 4)}…${hex.slice(-2)}` : hex;
}

/** The HTTP status an account call failed with; 0 when there is none. */
function statusOf(cause: unknown): number {
  return cause && typeof cause === "object" && "status" in cause
    ? Number(cause.status)
    : 0;
}

/** Why the Library did not load. Only `failed` is worth a retry. */
export type LoadFailure = "session_ended" | "failed";

/** A signed-in account's read refused with 401: the session ended. */
export function loadFailure(cause: unknown): LoadFailure {
  return statusOf(cause) === 401 ? "session_ended" : "failed";
}

/** This browser is no longer signed in as the account that started a write. */
export const ACCOUNT_CHANGED = "account_changed";
const ACCOUNT_CHANGED_COPY =
  "You’re signed in to another account now, so nothing more was changed. Reload the page.";

/**
 * The fresh row a `consent_required` refusal carries, when it asks for the
 * warning: the Library opens the warning from it rather than asking again.
 */
export function consentRequiredRow(cause: unknown): AomiPackage | null {
  if (!isAomiError(cause, "consent_required")) return null;
  const body = (cause as { body?: unknown }).body;
  const row =
    body && typeof body === "object"
      ? (body as { package?: unknown }).package
      : undefined;
  return isPackageRow(row) && asksConsent(row) ? row : null;
}

const isPackageRow = (value: unknown): value is AomiPackage =>
  !!value &&
  typeof value === "object" &&
  typeof (value as AomiPackage).package_id === "number" &&
  typeof (value as AomiPackage).id === "string" &&
  Array.isArray((value as AomiPackage).slots);

/** A mutation error in words, with the agent's refusals named. */
export function explainMutationError(cause: unknown, agent: string): string {
  if (isAomiError(cause, ACCOUNT_CHANGED)) return ACCOUNT_CHANGED_COPY;
  if (isAomiError(cause, "not_listed_by_agent"))
    return `${agent} doesn’t include this package, so it can’t be turned on here.`;
  const status = statusOf(cause);
  if (isAomiError(cause, "package_delisted"))
    return "Aomi removed this package from the Library.";
  if (isAomiError(cause, "consent_required"))
    return "Review what it may do, then turn it on again.";
  if (isAomiError(cause, "capabilities_unreadable"))
    return "Can't read everything this release may do, so it can't be turned on.";
  if (isAomiError(cause, "agent_listed"))
    return `${agent} uses this package, so it stays on.`;
  if (status === 401) return "Sign in to change your packages.";
  return "Couldn’t update the package. Please try again.";
}

export function explainActivateError(cause: unknown): string {
  if (isAomiError(cause, ACCOUNT_CHANGED)) return ACCOUNT_CHANGED_COPY;
  const status = statusOf(cause);
  if (status === 404) return "That code isn’t valid. Check it and try again.";
  if (status === 401) return "Sign in to add a private package.";
  return "Couldn’t add the package. Please try again.";
}
