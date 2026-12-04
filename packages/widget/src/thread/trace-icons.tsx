import type { FC, SVGProps } from "react";
import {
  AppWindowIcon,
  ArchiveIcon,
  ArrowDownLeftIcon,
  ArrowsLeftRightIcon,
  ArrowUpRightIcon,
  BracketsCurlyIcon,
  CheckCircleIcon,
  ClockIcon,
  CoinIcon,
  CoinsIcon,
  FileCodeIcon,
  FileMagnifyingGlassIcon,
  FlaskIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  NetworkIcon,
  PackageIcon,
  PaperPlaneTiltIcon,
  PencilSimpleLineIcon,
  PlugsIcon,
  ProhibitIcon,
  PuzzlePieceIcon,
  ReceiptIcon,
  RobotIcon,
  ScissorsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  StackIcon,
  UserIcon,
  WalletIcon,
  WarningIcon,
  WrenchIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { getAgentIcon } from "@/icons/agent-map";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { PackageMark } from "@/icons/package-mark";
import { getSkillIcon } from "@/icons/skills/skill-icons";
import { getWalletIcon } from "@/icons/wallet-map";

export type TraceIconComponent = FC<SVGProps<SVGSVGElement>>;

/** The host's glyph names, plus the trace's own context steps. */
const GLYPHS: Record<string, TraceIconComponent> = {
  agent: RobotIcon,
  approve: PencilSimpleLineIcon,
  archive: ArchiveIcon,
  "arrow-down-left": ArrowDownLeftIcon,
  "arrow-up-right": ArrowUpRightIcon,
  bridge: PlugsIcon,
  clock: ClockIcon,
  code: BracketsCurlyIcon,
  coins: CoinsIcon,
  contract: FileCodeIcon,
  "contract-read": FileMagnifyingGlassIcon,
  globe: GlobeIcon,
  network: NetworkIcon,
  pending: ClockIcon,
  prohibit: ProhibitIcon,
  receipt: ReceiptIcon,
  search: MagnifyingGlassIcon,
  send: PaperPlaneTiltIcon,
  shield: ShieldIcon,
  "shield-check": ShieldCheckIcon,
  simulate: FlaskIcon,
  stack: StackIcon,
  success: CheckCircleIcon,
  swap: ArrowsLeftRightIcon,
  tool: WrenchIcon,
  trim: ScissorsIcon,
  user: UserIcon,
  wallet: WalletIcon,
  warning: WarningIcon,
  x: XCircleIcon,
};

/** A token's monochrome logo, as the host serves it. */
const tokenIconUrl = (id: string) =>
  `/api/tokens/${encodeURIComponent(id)}/icon`;

/** A listed package's icon, as the host serves it. */
const packageIconUrl = (id: string) =>
  `/api/packages/${encodeURIComponent(id)}/icon`;

const marks = new Map<string, TraceIconComponent>();

/** One mask icon per url, kept for the page's life, so rows never remount it. */
function maskIcon(url: string, fallback: TraceIconComponent) {
  let Mark = marks.get(url);
  if (!Mark) {
    Mark = function TraceMark({ className }) {
      return (
        <PackageMark iconUrl={url} className={className} fallback={fallback} />
      );
    };
    marks.set(url, Mark);
  }
  return Mark;
}

/** `eip155:8453` → Base's mark; a known Solana cluster → Solana's; anything else, `solana:unknown` included, → the generic chain mark. */
const chainIcon = (caip2: string): TraceIconComponent => {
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
 * `wallet:<brand>`, `token:<id>` (its logo; the default coin when the route has
 * none or it fails to load), `package:<id>` (the Library's icon when the
 * package is there), `agent:<brand>` or `skill:<id>` (a built-in skill).
 * Every one draws in `currentColor`.
 */
export function traceIcon(
  key: string,
  packages?: readonly TracePackageIcon[],
): TraceIconComponent {
  const split = key.indexOf(":");
  const id = key.slice(split + 1);
  switch (key.slice(0, split)) {
    case "glyph":
      return GLYPHS[id] ?? WrenchIcon;
    case "chain":
      return chainIcon(id);
    case "wallet":
      return getWalletIcon(id) ?? WalletIcon;
    case "token":
      return id === "default" ? CoinIcon : maskIcon(tokenIconUrl(id), CoinIcon);
    case "package":
      return (
        packages?.find((item) => item.id === id)?.Icon ??
        maskIcon(packageIconUrl(id), PackageIcon)
      );
    case "agent":
      return getAgentIcon(id) ?? AppWindowIcon;
    case "skill":
      return getSkillIcon(id) ?? PuzzlePieceIcon;
    default:
      return WrenchIcon;
  }
}
