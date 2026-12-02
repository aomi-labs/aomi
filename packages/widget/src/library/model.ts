import { tagIcon } from "@/icons/tag-icons";
import type {
  AomiPackage,
  AomiPackageChecks,
  AomiPackageFamily,
  AomiPackageSlot,
  AomiPublicPackage,
} from "@aomi-labs/client";
import {
  PACKAGE_EVM_CHAINS,
  matchesPackageChain,
  packageChainLabel,
  wildcardFamily,
  isPackageCapabilities,
  isAomiError,
} from "@aomi-labs/client";
import type { ComponentType } from "react";
import {
  CubeIcon,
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
  BaseIcon,
  EthereumIcon,
  MegaETHIcon,
  MonadIcon,
  OptimismIcon,
  PolygonIcon,
  RobinhoodIcon,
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
  { id: "on", label: "On", icon: ToggleRightIcon },
  { id: "verified", label: "Verified", icon: SealCheckIcon },
  { id: "not_verified", label: "Not verified", icon: CubeIcon },
  { id: "connect", label: "To connect", icon: KeyIcon },
];

export const GROUP_TITLES: Record<LibraryGroup, (agent: string) => string> = {
  agent: (agent) => `Used by ${agent}`,
  private: () => "Added with a code",
  verified: () => "Verified",
  other: () => "Not verified",
  connect: () => "To connect",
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
  return row.enabled ? "use" : "turn_on";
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

/** The chain names the backend resolves, in the order the Library lists them. */
const CHAINS: Record<string, { label: string; icon?: IconComponent }> = {
  ethereum: { label: "Ethereum", icon: EthereumIcon },
  base: { label: "Base", icon: BaseIcon },
  arbitrum: { label: "Arbitrum", icon: ArbitrumIcon },
  optimism: { label: "Optimism", icon: OptimismIcon },
  polygon: { label: "Polygon", icon: PolygonIcon },
  megaeth: { label: "MegaETH", icon: MegaETHIcon },
  robinhood: { label: "Robinhood Chain", icon: RobinhoodIcon },
  monad: { label: "Monad", icon: MonadIcon },
  arc: { label: "Arc", icon: ArcIcon },
  solana: { label: "Solana", icon: SolanaIcon },
  sepolia: { label: "Sepolia", icon: SepoliaIcon },
  "robinhood-testnet": { label: "Robinhood Testnet", icon: RobinhoodIcon },
  "monad-testnet": { label: "Monad Testnet", icon: MonadIcon },
  "arc-testnet": { label: "Arc Testnet", icon: ArcIcon },
  "unifi-testnet": { label: "Unifi Testnet" },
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

/** A chain name as the Library shows it; a name it does not know is shown as sent. */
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
  const chain = CHAINS[name];
  return { id: name, label: chain?.label ?? name, icon: chain?.icon };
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

/** The network filter: every chain some row works on. */
export function networkItems(rows: readonly AomiPublicPackage[]): FilterItem[] {
  return ordered(
    rows.flatMap((row) =>
      row.chains.flatMap((name) => {
        const family = wildcardFamily(name);
        if (family === "evm") return ["evm:*", ...PACKAGE_EVM_CHAINS.keys()];
        if (family === "svm") return ["svm:*", "solana"];
        return [name];
      }),
    ),
    CHAINS,
  ).map((name) => {
    const chain = chainItem(name);
    return { ...chain, icon: chain.icon ?? PackageIcon };
  });
}

/** The tag filter: every tag some row carries. */
export function tagItems(rows: readonly AomiPublicPackage[]): FilterItem[] {
  return ordered(
    rows.flatMap((row) => row.tags),
    TAGS,
  ).map((id) => ({ id, label: TAGS[id] ?? id, icon: tagIcon(id) ?? TagIcon }));
}

const FAMILY_WORDS: Record<AomiPackageFamily, string> = {
  evm: "EVM",
  svm: "Solana",
};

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

/** What the package says it asks of a wallet. Empty is no promise: its
 * instructions can still have the agent prepare something. */
export function walletLines(row: AomiPackage): WalletLine[] {
  const signs = new Set(
    row.envelope.signatures.map((signature) =>
      signature.kind.endsWith("-message") ? "a message" : "typed data",
    ),
  );
  return [
    ...(row.prepares.length
      ? [
          {
            kind: "transactions" as const,
            icon: PaperPlaneTiltIcon,
            title: `Prepares ${row.prepares.map((family) => FAMILY_WORDS[family]).join(" and ")} transactions`,
            detail: APPROVAL,
          },
        ]
      : []),
    ...[...signs].map((what) => ({
      kind: "signature" as const,
      icon: PencilSimpleLineIcon,
      title: `Asks you to sign ${what}`,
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

export function asksForMore(row: AomiPackage) {
  return (
    row.enabled &&
    row.needs_consent &&
    (row.consent != null || row.reason === "chosen_on")
  );
}

/** Another release may have gone live while the dialog was open. Review its scope before retrying. */
export function consentConflict(
  row: AomiPackage,
  cause: unknown,
): AomiPackage | null {
  if (
    !isAomiError(cause, "consent_required") &&
    !isAomiError(cause, "consent_stale")
  )
    return null;
  const body = cause.body as
    | Partial<{
        release: number;
        version: string;
        capabilities: unknown;
        new_capabilities: unknown;
      }>
    | undefined;
  if (
    !body ||
    typeof body.release !== "number" ||
    !isPackageCapabilities(body.capabilities)
  )
    return null;
  return {
    ...row,
    verified: false,
    needs_consent: true,
    live: { ...row.live, release: body.release, version: body.version },
    capabilities: body.capabilities,
    new_capabilities: isPackageCapabilities(body.new_capabilities)
      ? body.new_capabilities
      : null,
  };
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

/** A mutation error in words, with the agent's refusals named. */
export function explainMutationError(cause: unknown, agent: string): string {
  if (isAomiError(cause, ACCOUNT_CHANGED)) return ACCOUNT_CHANGED_COPY;
  if (isAomiError(cause, "not_listed_by_agent"))
    return `${agent} doesn’t include this package, so it can’t be turned on here.`;
  const status = statusOf(cause);
  if (isAomiError(cause, "package_delisted"))
    return "Aomi removed this package from the Library.";
  if (
    isAomiError(cause, "consent_stale") ||
    isAomiError(cause, "consent_required")
  )
    return "Reopen the Library to review the current release.";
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
