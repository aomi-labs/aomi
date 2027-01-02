import { createContext, useContext, type FC, type SVGProps } from "react";
import { chainService } from "@aomi-labs/client";
import {
  ArchiveIcon,
  ArrowDownLeftIcon,
  ArrowsLeftRightIcon,
  ArrowUpRightIcon,
  BankIcon,
  BellIcon,
  BracketsCurlyIcon,
  ChartLineUpIcon,
  CheckCircleIcon,
  ClockIcon,
  CoinsIcon,
  CurrencyCircleDollarIcon,
  FileCodeIcon,
  FileMagnifyingGlassIcon,
  FlaskIcon,
  FlowArrowIcon,
  GasPumpIcon,
  GlobeIcon,
  KeyIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  NetworkIcon,
  PackageIcon,
  PaperPlaneTiltIcon,
  PercentIcon,
  PlugsIcon,
  ProhibitIcon,
  PulseIcon,
  PuzzlePieceIcon,
  QuestionIcon,
  ReceiptIcon,
  PlanetIcon,
  ScissorsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  SignatureIcon,
  StackIcon,
  StorefrontIcon,
  TagIcon,
  UserIcon,
  VaultIcon,
  WalletIcon,
  WarningIcon,
  WrenchIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { agentIcon } from "@/icons/agent-map";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { PackageMark, markUrl } from "@/icons/package-mark";
import { TokenIcon } from "@/icons/token-icon";
import { getSkillIcon } from "@/icons/skills/skill-icons";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { walletPickerIcon } from "@/composer/capability-composer/wallet-icon";
import { getWalletIcon } from "@/icons/wallet-map";

export type TraceIconComponent = FC<SVGProps<SVGSVGElement>>;

/** The host's glyph names, plus the trace's own context steps. */
const GLYPHS: Record<string, TraceIconComponent> = {
  address: FileMagnifyingGlassIcon,
  agent: PlanetIcon,
  approve: KeyIcon,
  archive: ArchiveIcon,
  "arrow-down-left": ArrowDownLeftIcon,
  "arrow-up-right": ArrowUpRightIcon,
  bridge: PlugsIcon,
  clock: ClockIcon,
  code: BracketsCurlyIcon,
  coins: CoinsIcon,
  contract: FileCodeIcon,
  "contract-read": FileMagnifyingGlassIcon,
  gas: GasPumpIcon,
  globe: GlobeIcon,
  network: NetworkIcon,
  package: PackageIcon,
  pending: ClockIcon,
  // Prepared or staged alike: one transaction ready to review.
  prepare: ListChecksIcon,
  prohibit: ProhibitIcon,
  question: QuestionIcon,
  quote: TagIcon,
  // A pile: the host's glyph on a count of transactions; counts only.
  receipt: StackIcon,
  search: MagnifyingGlassIcon,
  send: PaperPlaneTiltIcon,
  shield: ShieldIcon,
  "shield-check": ShieldCheckIcon,
  sign: SignatureIcon,
  simulate: FlaskIcon,
  stack: StackIcon,
  stage: ListChecksIcon,
  success: CheckCircleIcon,
  swap: ArrowsLeftRightIcon,
  tool: WrenchIcon,
  workflow: FlowArrowIcon,
  trim: ScissorsIcon,
  user: UserIcon,
  wallet: WalletIcon,
  warning: WarningIcon,
  x: XCircleIcon,
  // A package's own glyphs (its read's row and its tags), from the host's
  // allowlist; `search` above is one of them.
  chart: ChartLineUpIcon,
  market: StorefrontIcon,
  order: ReceiptIcon,
  price: CurrencyCircleDollarIcon,
  protocol: BankIcon,
  vault: VaultIcon,
  yield: PercentIcon,
  // With the generic ones above, what a workflow can carry as its icon.
  bell: BellIcon,
  pulse: PulseIcon,
};

const marks = new Map<string, TraceIconComponent>();

/** One icon component per key, kept for the page's life, so rows never
 * remount it. */
function cached(key: string, make: () => TraceIconComponent) {
  let Mark = marks.get(key);
  if (!Mark) {
    Mark = make();
    marks.set(key, Mark);
  }
  return Mark;
}

// Read at render time. A cached component can appear under different accounts.
// A null map is still loading. A null value means this row has no icon.
export const TracePackageUrls = createContext<ReadonlyMap<
  string,
  string | null
> | null>(new Map());

function useMarkUrl(key?: string) {
  const urls = useContext(TracePackageUrls);
  if (key?.startsWith("package:")) {
    if (!urls) return undefined;
    const url = urls.get(key.slice("package:".length));
    if (url !== undefined) return url;
  }
  // Old transcripts can reference packages outside the current catalog.
  return markUrl(key);
}

/** What a token mark draws besides its key: where a derivative comes from
 * (`badge`, an icon key) and, for the generic disc, the token's `symbol`. */
export type TokenMark = { badge?: string; symbol?: string };

/** A token's mark from the icon route (the generic disc for `generic`), with
 * the `badge` key's mark in its corner when it is a derivative. */
const tokenIcon = (id: string, { badge, symbol }: TokenMark) =>
  cached(`token:${id}|${badge ?? ""}|${symbol ?? ""}`, () => {
    const url = markUrl(`token:${id}`);
    return function TraceToken({ className }) {
      const badgeUrl = useMarkUrl(badge);
      return (
        <TokenIcon
          iconUrl={url}
          badgeUrl={badgeUrl}
          symbol={symbol}
          className={className}
        />
      );
    };
  });

/** A package's mark from the icon route, else the one drawn from its id. */
const packageIcon = (id: string) =>
  cached(`package:${id}`, () => {
    return function TracePackage({ className }) {
      const url = useMarkUrl(`package:${id}`);
      // Its catalog is on the way: hold the place, not a mark that changes.
      if (url === undefined)
        return (
          <span
            aria-hidden="true"
            data-mark-loading
            className={cn("inline-block size-4 shrink-0", className)}
          />
        );
      return <PackageMark id={id} iconUrl={url} className={className} />;
    };
  });

/** `eip155:8453` → Base's mark; a known Solana cluster → Solana's; a package's
 * own service → the package's; anything
 * else, `solana:unknown` included, → the generic chain mark. */
const chainIcon = (caip2: string): TraceIconComponent => {
  const service = chainService(caip2);
  if (service) return packageIcon(service.package);
  const [namespace, reference] = caip2.split(":");
  if (namespace === "solana" && reference !== "unknown") return SolanaIcon;
  return (
    (namespace === "eip155" && getChainIcon(Number(reference))) || NetworkIcon
  );
};

export type TracePackageIcon = {
  id: string;
  label: string;
  Icon: TraceIconComponent;
};

/**
 * The icon an icon key stands for: `glyph:<name>`, `chain:<caip2>`,
 * `wallet:<brand>`, `token:<id>` (its mark, drawn as a package's; the generic
 * disc with `mark.symbol` when the route has none or it fails to load;
 * `mark.badge`, an icon key, puts where a derivative comes from in its
 * corner), `package:<id>` (the Library's icon when the package is there),
 * `agent:<brand>` or `skill:<id>` (a built-in skill). Every one draws in
 * `currentColor`.
 */
export function traceIcon(
  key: string,
  packages?: readonly TracePackageIcon[],
  mark: TokenMark = {},
): TraceIconComponent {
  const split = key.indexOf(":");
  const id = key.slice(split + 1);
  switch (key.slice(0, split)) {
    case "glyph":
      return GLYPHS[id] ?? WrenchIcon;
    case "chain":
      return chainIcon(id);
    case "wallet":
      // The server's key for an agent wallet, and the name its picker uses.
      return id === "agent" || id === AGENT_WALLET
        ? walletPickerIcon(AGENT_WALLET)
        : (getWalletIcon(id) ?? WalletIcon);
    case "token":
      return tokenIcon(id, mark);
    case "package":
      return (
        packages?.find((item) => item.id === id)?.Icon ??
        getSkillIcon(id) ??
        packageIcon(id)
      );
    case "agent":
      return agentIcon(id);
    case "skill":
      return getSkillIcon(id) ?? PuzzlePieceIcon;
    default:
      return WrenchIcon;
  }
}
